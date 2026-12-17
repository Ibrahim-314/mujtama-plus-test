/* v2.210 «M5-3 · الرئيسية في لوحة البائع» — GET /api/market/v6/seller/home (read-only). Real orders through the stubbed Pi service,
 * escrow settlements (release / seller cancel = full refund / dispute split = partial refund) and their ledger journals, then the
 * endpoint's figures are checked against hand-computed values AND the ledger. MARKET_FEE_PCT=10 at order time; the endpoint never
 * reads the percentage. Also: > 50 orders, Riyadh day edges, a new store, seller isolation (incl. the seller's own purchases),
 * «يحتاج انتباهك» counts + priority, «النشاط الأخير» (own rows only, unique, newest first, five), and no write at all. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const KEY = "sk_test_m53";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map();
let seq = 0;
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pay = (o) => { const p = { identifier: "m53pay_" + (++seq), user_uid: o.uid, amount: o.amount, memo: "m", metadata: o.metadata || {}, direction: "user_to_app", network: "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
async function fakeFetch(url, o = {}) {
  if (new URL(url).pathname === "/pi/auth/v1/login") { const m = /^at-secret-([^-]+)-(.+)$/.exec(String(JSON.parse(o.body || "{}").accessToken || "")); return m ? res(200, { sessionToken: "st-" + m[1], user: { uid: "uid_" + m[1], username: m[2] } }) : res(401, {}); }
  const path = new URL(url).pathname;
  if ((o.headers?.Authorization || "") !== "Key " + KEY) return res(401, {});
  const mm = /^\/v2\/payments\/([^/]+)(?:\/(approve|complete|cancel))?$/.exec(path);
  const p = mm && payments.get(decodeURIComponent(mm[1]));
  if (!p) return res(404, {});
  const body = o.body ? JSON.parse(o.body) : {};
  if (mm[2] === "approve") p.status.developer_approved = true;
  if (mm[2] === "complete") { if (!p.transaction || p.transaction.txid !== body.txid) return res(400, {}); p.status.developer_completed = true; }
  if (mm[2] === "cancel") p.status.cancelled = true;
  return res(200, JSON.parse(JSON.stringify(p)));
}
const PI_ENV = { PI_ENABLED: "1", PI_API_KEY: KEY, PI_API_URL: "https://pi.stub", PI_MAX_AMOUNT: "100000" };
const DAY = 864e5, RIY = 3 * 3600e3;
const rDay = (ms) => new Date(ms + RIY).toISOString().slice(0, 10);
const rStart = (d) => new Date(Date.parse(d + "T00:00:00Z") - RIY).toISOString();
const offset = 0;
const now = () => new Date(Date.now() + offset);

let H, admin, S, S2, B1, B2;
const db = () => H.app.ctx.db;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.handle = handle; c.id ||= r.user?.id; assert.ok(c.id);
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const linkPi = async (c) => { const r = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(c.handle.replace(/_/g, ""), c.handle), link: true }); assert.equal(r.status, 200, r.error); c.uid = "uid_" + c.handle.replace(/_/g, ""); };
const settle = async () => { await H.app.ctx.services.paid.settle(); await H.app.ctx.services.market.settle(); };
async function payIntent(c, intent) {
  const p = pay({ uid: c.uid, amount: intent.amount, metadata: intent.metadata });
  const a = await c.req("POST", "/api/pi/payments/approve", { paymentId: p.identifier }); assert.equal(a.status, 200, a.error);
  p.transaction = { txid: "tx_" + p.identifier, verified: true }; p.status.transaction_verified = true;
  const d = await c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier }); assert.equal(d.status, 200, d.error);
  await settle();
}
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
async function upload(c) { H.app.ctx.rl.w.clear(); const r = await fetch(H.base + "/api/media", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "image/png", Cookie: c.cookie }, body: PNG }); const j = await r.json(); assert.equal(r.status, 200, j.error); return j.media; }
const listing = async (c, price, quantity = 500, title = "منتج اختبار لوحة البائع الرئيسية", status) => {
  const im = await upload(c); H.app.ctx.rl.w.clear();
  const r = await c.req("POST", "/api/market/listings", { kind: "product", title, description: "منتج لاختبار حسابات الرئيسية في لوحة البائع", price, category: "crafts", condition: "new", delivery: "shipping", quantity, images: [im.id], ...(status ? { status } : {}) });
  assert.equal(r.status, 200, r.error); return r.listing.id;
};
const order = async (c, lid) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", `/api/market/listings/${lid}/order`, { qty: 1 }); assert.equal(r.status, 200, r.error); return r; };
const act = async (c, oid, a, body = {}) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", `/api/market/orders/${oid}/${a}`, body); assert.equal(r.status, 200, a + ": " + r.error); return r; };
const home = async (c, range = "week") => { H.app.ctx.rl.w.clear(); const r = await c.req("GET", "/api/market/v6/seller/home?range=" + range); assert.equal(r.status, 200, r.error); return r; };
const bal = async (account) => { const r = await db().get("SELECT COALESCE(SUM(credit),0) AS c, COALESCE(SUM(debit),0) AS d FROM ledger_entries WHERE account=$1", [account]); return (Number(r.c) - Number(r.d)) / 1e7; };
const r7 = (x) => Math.round(x * 1e7) / 1e7;

test.before(async () => {
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, marketOpts: { env: { MARKET_FEE_PCT: "10", MARKET_AUTO_RELEASE_DAYS: "7" }, now, jobs: false } });
  H.Client.prototype.req = async function (method, path, body, headers = {}) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "User-Agent": this.ua, Cookie: this.cookie, Origin: H.base, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    return { ...j, body: j, status: r.status };
  };
  admin = await mk("m53_admin"); S = await mk("m53_seller"); S2 = await mk("m53_other"); B1 = await mk("m53_b1"); B2 = await mk("m53_b2");
  for (const c of [S, B1, B2]) await linkPi(c);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("auth + shape: anonymous 401, unknown range → week, Riyadh period", async () => {
  const anon = await new H.Client().req("GET", "/api/market/v6/seller/home");
  assert.equal(anon.status, 401);
  const r = await home(S, "nope");
  assert.equal(r.range, "week"); assert.equal(r.days, 7); assert.equal(r.tz, "Asia/Riyadh");
  assert.equal(r.period.last, rDay(Date.now())); assert.equal(r.period.from, rStart(r.period.first)); assert.ok(r.period.from.endsWith("T21:00:00.000Z"), "Riyadh midnight = 21:00Z");
});

test("new store: isNew, start checklist, no series / trend, zero attention and activity", async () => {
  const r = await home(S);
  assert.equal(r.isNew, true);
  assert.deepEqual(r.start.steps.map((s) => s.key), ["store", "product", "policies"]);
  assert.equal(r.start.steps.find((s) => s.key === "product").done, false);
  assert.equal(r.finance.orders, 0); assert.equal(r.finance.net, 0); assert.equal(r.finance.series, null); assert.equal(r.finance.trend, null);
  assert.deepEqual(r.attention, []); assert.deepEqual(r.activity, []);
});

const ID = {};
test("finance: the audit example (53 · 15 · 3 · 0.8 · 34.2 · 27 · 7.2), equal to the ledger; unpaid + cancelled-before-payment excluded", async () => {
  const lA = await listing(S, 10), lB = await listing(S, 20), lC = await listing(S, 15), lD = await listing(S, 8), lE = await listing(S, 5), lF = await listing(S, 7);
  const A = await order(B1, lA); await payIntent(B1, A.intent); await act(S, A.order.id, "cancel", { reason: "نفدت الكمية" }); // paid → seller cancels: full refund
  const B = await order(B1, lB); await payIntent(B1, B.intent); await act(S, B.order.id, "ship", { tracking: "SA1" }); await act(S, B.order.id, "deliver"); await act(B1, B.order.id, "confirm"); // released
  const C = await order(B2, lC); await payIntent(B2, C.intent); await act(S, C.order.id, "ship"); await act(S, C.order.id, "deliver"); /* v2.212 (H3): shipped first */
  H.app.ctx.rl.w.clear(); const d = await B2.req("POST", `/api/market/orders/${C.order.id}/dispute`, { reason: "damaged", text: "وصل المنتج متضرراً من جهة" }); assert.equal(d.status, 200, d.error);
  const rs = await admin.req("POST", `/api/admin/market/disputes/${d.dispute.id}/resolve`, { resolution: "split", buyerAmount: 5 }); assert.equal(rs.status, 200, rs.error); // partial refund 5
  const D = await order(B2, lD); await payIntent(B2, D.intent); // held
  await order(B1, lE); // never paid
  const F = await order(B1, lF); await act(B1, F.order.id, "cancel", { reason: "غيرت رأيي" }); // cancelled before payment
  await settle();
  Object.assign(ID, { A: A.order.id, B: B.order.id, C: C.order.id, D: D.order.id });
  const writes = await db().get("SELECT (SELECT COUNT(*) FROM ledger_entries) + (SELECT COUNT(*) FROM market_orders) + (SELECT COUNT(*) FROM market_escrow) AS n");
  const r = await home(S), f = r.finance;
  assert.equal(r.isNew, false); assert.equal(r.start, null);
  assert.equal(f.orders, 4, "6 orders, 4 paid");
  assert.equal(f.gross, 53); assert.equal(f.refunds, 15); assert.equal(f.refundsFull, 1); assert.equal(f.refundsPartial, 1);
  assert.equal(f.fees, 3); assert.equal(f.feesPending, 0.8); assert.equal(f.net, 34.2);
  assert.equal(f.released, 27); assert.equal(f.held, 8); assert.equal(f.heldNet, 7.2);
  assert.equal(r7(f.released + f.heldNet), f.net, "net = released + held after its pending fee");
  assert.equal(r7(f.gross - f.refunds - f.fees - f.feesPending), f.net);
  assert.equal(await bal("seller:" + S.id + ":earnings"), f.released, "released = ledger credit to seller earnings");
  assert.equal(await bal("platform:fees"), f.fees, "charged fees = platform:fees ledger account");
  assert.deepEqual(r.escrow, { orders: 1, amount: 8, net: 7.2 });
  assert.equal(r.finance.trend, null, "no previous period → no growth figure");
  const after = await db().get("SELECT (SELECT COUNT(*) FROM ledger_entries) + (SELECT COUNT(*) FROM market_orders) + (SELECT COUNT(*) FROM market_escrow) AS n");
  assert.equal(Number(after.n), Number(writes.n), "the endpoint writes nothing");
  const chk = await admin.req("GET", "/api/admin/ledger/check"); assert.equal(chk.balanced, true);
});

test("fees come from the settlement journal, not from today's percentage", async () => {
  await db().run("UPDATE market_escrow SET fee = 0 WHERE order_id=$1", [ID.B]); // a wrong stored figure must not win over the ledger line
  const r = await home(S); assert.equal(r.finance.fees, 3);
  await db().run("UPDATE market_escrow SET fee = 20000000 WHERE order_id=$1", [ID.B]);
});

test("ranges: today / week / month carry the same orders (all paid today); attention lists the held order", async () => {
  for (const k of ["today", "week", "month"]) { const r = await home(S, k); assert.equal(r.finance.net, 34.2, k); assert.equal(r.days, { today: 1, week: 7, month: 30 }[k]); }
  const r = await home(S); assert.deepEqual(r.attention.map((a) => a.key), ["ship"]); assert.equal(r.attention[0].n, 1);
});

test("more than 50 orders: every paid order counted (the orders list stops at 50)", async () => {
  const l = await listing(S, 1, 1000, "منتج بسعر واحد لاختبار أكثر من خمسين طلباً");
  for (let i = 0; i < 55; i++) { const o = await order(B1, l); await payIntent(B1, o.intent); }
  const r = await home(S);
  assert.equal(r.finance.orders, 59); assert.equal(r.finance.gross, 108); assert.equal(r.finance.net, r7(34.2 + 55 - 5.5));
  assert.equal(r.escrow.orders, 56);
  const page = await S.req("GET", "/api/me/market/orders?role=seller"); assert.equal(page.items.length, 50);
});

test("Riyadh day edges: 00:00 and 02:59 Riyadh are today (UTC would say yesterday); 23:59:59 yesterday and tomorrow are not", async () => {
  const l = await listing(S2, 2, 50, "منتج البائع الثاني لاختبار حدود الأيام");
  const today = rDay(Date.now()), t0 = Date.parse(rStart(today));
  const at = async (ms) => { const o = await order(B2, l); await payIntent(B2, o.intent); await db().run("UPDATE market_orders SET paid_at=$1 WHERE id=$2", [new Date(ms).toISOString(), o.order.id]); };
  await at(t0); await at(t0 + 2 * 3600e3 + 59 * 60e3); await at(t0 + DAY - 1000); // today ×3
  await at(t0 - 1000); // 23:59:59 yesterday
  await at(t0 + DAY); // 00:00 tomorrow
  const t = await home(S2, "today"), w = await home(S2, "week");
  assert.equal(t.finance.orders, 3); assert.equal(w.finance.orders, 4);
  assert.equal(t.period.from, new Date(t0).toISOString());
});

test("isolation: S2 never sees S's figures; S buying from S2 stays out of S's store", async () => {
  const l2 = await listing(S2, 4, 50, "منتج يشتريه البائع الأول من الثاني");
  const o = await order(S, l2); await payIntent(S, o.intent); await act(S2, o.order.id, "ship", { tracking: "SA2" }); // S is the buyer here
  const s = await home(S), s2 = await home(S2, "month");
  assert.equal(s.finance.orders, 59, "S's own purchase is not S's sale");
  assert.ok(!s.activity.some((e) => e.ref === o.order.id), "no buyer-side event in S's activity");
  assert.ok(s2.finance.orders >= 4 && s2.finance.gross < 20, "S2's figures are S2's own");
  assert.ok(!s2.activity.some((e) => Object.values(ID).includes(e.ref)), "no S order in S2's activity");
  const notes = await db().all("SELECT kind FROM notifications WHERE user_id=$1", [S.id]);
  assert.ok(notes.some((n) => n.kind === "market_order_shipped"), "S's notification feed does carry buyer-side events (why activity reads the store's rows)");
});

test("attention: approved priority order, real counts, no zero rows", async () => {
  // dispute that needs the seller's reply
  const ld = await listing(S, 3, 10, "منتج لنزاع ينتظر رد البائع");
  const od = await order(B2, ld); await payIntent(B2, od.intent);
  H.app.ctx.rl.w.clear(); const dsp = await B2.req("POST", `/api/market/orders/${od.order.id}/dispute`, { reason: "not_received", text: "لم يصلني الطلب حتى الآن" }); assert.equal(dsp.status, 200, dsp.error);
  // return request on a delivered order
  const lr = await listing(S, 3, 10, "منتج عليه طلب استرجاع");
  const or = await order(B1, lr); await payIntent(B1, or.intent); await act(S, or.order.id, "ship"); await act(S, or.order.id, "deliver"); /* v2.212 (H3) */
  H.app.ctx.rl.w.clear(); const rq = await B1.req("POST", `/api/market/v6/orders/${or.order.id}/return`, { reason: "damaged", details: "وصل المنتج مكسوراً من الطرف" }); assert.equal(rq.status, 200, rq.error);
  // pending price offer
  const lo = await listing(S, 6, 10, "منتج عليه عرض سعر");
  H.app.ctx.rl.w.clear(); const of = await B2.req("POST", "/api/market/plus/offers", { listingId: lo, price: 5 }); assert.equal(of.status, 200, of.error);
  // sold out + low stock
  const lso = await listing(S, 3, 1, "منتج ينفد بطلب واحد"); const oso = await order(B1, lso); await payIntent(B1, oso.intent);
  await listing(S, 3, 2, "منتج بقي منه اثنان");
  // scheduled today (a draft)
  const ls = await listing(S, 3, 10, "منتج مجدول للنشر اليوم", "draft");
  H.app.ctx.rl.w.clear(); const sc = await S.req("POST", `/api/market/v6/listings/${ls}/schedule`, { at: new Date(Date.now() + 10 * 60e3).toISOString() }); assert.equal(sc.status, 200, sc.error);
  await db().run("UPDATE market_schedule SET publish_at=$1 WHERE listing_id=$2", [new Date(Date.parse(rStart(rDay(Date.now()))) + DAY - 60e3).toISOString(), ls]);
  const r = await home(S), a = Object.fromEntries(r.attention.map((x) => [x.key, x]));
  assert.deepEqual(r.attention.map((x) => x.key), ["dispute", "ship", "return", "offer", "soldout", "low", "scheduled"]);
  assert.equal(a.dispute.n, 1); assert.equal(a.return.n, 1); assert.equal(a.return.title, "منتج عليه طلب استرجاع"); assert.equal(a.offer.n, 1);
  assert.equal(a.soldout.n, 1); assert.equal(a.soldout.items[0].title, "منتج ينفد بطلب واحد");
  assert.equal(a.low.n, 1); assert.equal(a.low.items[0].qty, 2); assert.equal(a.scheduled.n, 1);
  assert.equal(a.ship.n, 56 + 1, "paid_held only (the disputed one moved to disputed)");
  assert.ok(r.attention.every((x) => x.n > 0));
  // the seller's own open dispute (opened by the seller) needs no reply from them
  const r2 = await home(S2); assert.ok(!r2.attention.some((x) => x.key === "dispute"));
});

test("activity: the store's own events, unique keys, newest first, five, ISO times", async () => {
  const r = await home(S);
  assert.equal(r.activity.length, 5);
  const keys = r.activity.map((e) => e.key); assert.equal(new Set(keys).size, 5);
  for (let i = 1; i < 5; i++) assert.ok(r.activity[i - 1].at >= r.activity[i].at);
  assert.ok(r.activity.every((e) => /Z$/.test(e.at) && e.href && e.href.startsWith("#/market/")));
  assert.ok(r.activity.every((e) => ["order_paid", "order_completed", "order_refunded", "dispute_opened", "review", "return_requested", "offer_new"].includes(e.type)));
});

test("health: the existing store score and its top tip, unchanged", async () => {
  const r = await home(S); H.app.ctx.rl.w.clear(); const sc = await S.req("GET", "/api/market/store/score");
  assert.equal(r.health.score, sc.score); assert.equal(r.health.tip?.key, sc.fixes[0]?.key); assert.equal(r.health.tips, sc.fixes.length);
});
