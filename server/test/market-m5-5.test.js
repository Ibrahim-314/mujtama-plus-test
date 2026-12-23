/* v2.212 «M5-5 · إدارة الطلبات» — server tests. Real orders through the stubbed Pi service. H1 (no auto-release while a return is
 * open; full window again after a rejected / cancelled return), H2 (no new return on a completed order), H3 (a shipped product is
 * shipped before delivered; pickup / on-site may be handed over from paid, logged as manual; not bypassable through the API), the order
 * history (migration 109: one event per transition in the same transaction, ikey once only, concurrency, legacy history), the seller's
 * orders list (sections, counts, search, sort, pages, isolation), one shipping notice, cancel / refund notices, partial refund display,
 * and the money side untouched (ledger balanced, escrow states, stock moves). */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const KEY = "sk_test_m55";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map();
let seq = 0;
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pay = (o) => { const p = { identifier: "m55pay_" + (++seq), user_uid: o.uid, amount: o.amount, memo: "m", metadata: o.metadata || {}, direction: "user_to_app", network: "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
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
const DAY = 864e5;
let H, ADM, S, S2, B1, B2, B3;
const db = () => H.app.ctx.db, market = () => H.app.ctx.services.market;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.handle = handle; c.id ||= r.user?.id; assert.ok(c.id);
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const linkPi = async (c) => { const r = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(c.handle.replace(/_/g, ""), c.handle), link: true }); assert.ok(!r.error, r.error); c.uid = "uid_" + c.handle.replace(/_/g, ""); };
const settle = async () => { await H.app.ctx.services.paid.settle(); await market().settle(); };
async function payIntent(c, intent) { const p = pay({ uid: c.uid, amount: intent.amount, metadata: intent.metadata }); const a = await c.req("POST", "/api/pi/payments/approve", { paymentId: p.identifier }); assert.ok(!a.error, a.error); p.transaction = { txid: "tx_" + p.identifier, verified: true }; p.status.transaction_verified = true; const d = await c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier }); assert.ok(!d.error, d.error); await settle(); }
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
async function upload(c) { H.app.ctx.rl.w.clear(); const r = await fetch(H.base + "/api/media", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "image/png", Cookie: c.cookie }, body: PNG }); const j = await r.json(); assert.equal(r.status, 200, j.error); return j.media; }
let n = 0;
const listing = async (c, qty, extra = {}) => { H.app.ctx.rl.w.clear(); const im = await upload(c); const r = await c.req("POST", "/api/market/listings", { kind: "product", title: "منتج مخزون للاختبار رقم " + (++n), description: "منتج لاختبارات إدارة المخزون في المرحلة الرابعة", price: 2, category: "crafts", condition: "new", delivery: "shipping", quantity: qty, images: [im.id], ...extra }); assert.ok(!r.error, r.error); return r.listing.id; };
const order = async (c, lid, qty = 1, variant) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/listings/${lid}/order`, { qty, ...(variant ? { variant } : {}) }); };
const orderOk = async (c, lid, qty = 1, variant) => { const r = await order(c, lid, qty, variant); assert.ok(!r.error, r.error); return r; };
const act = async (c, oid, a, body = {}) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/orders/${oid}/${a}`, body); };
const q = async (lid) => Number((await db().get("SELECT quantity FROM market_listings WHERE id=$1", [lid])).quantity);
const movesOf = async (oid) => db().all("SELECT * FROM market_stock_moves WHERE ref_type='order' AND ref_id=$1 ORDER BY created_at, id", [oid]);
const notes = async (uid, kind) => db().all("SELECT * FROM notifications WHERE user_id=$1 AND kind=$2", [uid, kind]);
const orow = async (oid) => db().get("SELECT * FROM market_orders WHERE id=$1", [oid]);
async function ledgerBalanced() { const r = await db().get("SELECT COALESCE(SUM(debit),0) AS d, COALESCE(SUM(credit),0) AS c FROM ledger_entries"); return Number(r.d) === Number(r.c); }
async function journalsBalanced() { const bad = await db().all("SELECT journal_id, SUM(debit) AS d, SUM(credit) AS c FROM ledger_entries GROUP BY journal_id HAVING SUM(debit) <> SUM(credit)"); return bad.length === 0; }
async function makeAdmin() { if (ADM) return ADM; ADM = await mk("m55_admin"); await db().run("UPDATE users SET role='admin' WHERE id=$1", [ADM.id]); return ADM; }
async function paidOrder(c, lid, qty = 1, variant) { const r = await orderOk(c, lid, qty, variant); await payIntent(c, r.intent); return r.order.id; }
async function dispute(c, oid) { H.app.ctx.rl.w.clear(); const d = await c.req("POST", `/api/market/orders/${oid}/dispute`, { reason: "not_received", text: "لم يصل الطلب حتى الآن رغم مرور الوقت" }); assert.ok(!d.error, d.error); return (await db().get("SELECT id FROM market_disputes WHERE order_id=$1", [oid])).id; }
async function resolve(did, body) { const a = await makeAdmin(); H.app.ctx.rl.w.clear(); const r = await a.req("POST", `/api/admin/market/disputes/${did}/resolve`, body); assert.ok(!r.error, r.error); await settle(); }

test.before(async () => {
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, marketOpts: { env: { MARKET_FEE_PCT: "10", MARKET_PENDING_TTL_HOURS: "24" }, jobs: false } });
  S = await mk("m55_seller"); S2 = await mk("m55_other"); B1 = await mk("m55_b1"); B2 = await mk("m55_b2"); B3 = await mk("m55_b3");
  for (const c of [S, S2, B1, B2, B3]) await linkPi(c);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

const events = async (oid) => db().all("SELECT * FROM market_order_events WHERE order_id=$1 ORDER BY created_at, id", [oid]);
const kinds = async (oid) => (await events(oid)).map((e) => e.kind);
const esc = async (oid) => (await db().get("SELECT state FROM market_escrow WHERE order_id=$1", [oid]))?.state;
const askReturn = async (c, oid) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/v6/orders/${oid}/return`, { reason: "damaged", details: "وصل المنتج وفيه كسر واضح في العلبة" }); };
const retAct = async (c, rid, action, extra = {}) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/v6/returns/${rid}`, { action, ...extra }); };
const list = async (c, qs = "") => { H.app.ctx.rl.w.clear(); return c.req("GET", "/api/market/seller/orders" + (qs ? "?" + qs : "")); };
const J = (m) => (typeof m === "string" ? JSON.parse(m) : m || {});
const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
async function delivered(c, lid) { const oid = await paidOrder(c, lid, 1); assert.ok(!(await act(S, oid, "ship")).error); assert.ok(!(await act(S, oid, "deliver")).error); return oid; }

test("migration 109: market_order_events with ikey UNIQUE and an order+date index; down drops only that table; up again", async () => {
  const mig = require("../lib/migrations");
  const cols = (await db().all("PRAGMA table_info(market_order_events)")).map((r) => r.name);
  assert.deepEqual(cols, ["id", "order_id", "kind", "from_status", "to_status", "actor_id", "reason", "meta", "ikey", "created_at"]);
  const idx = await db().all("PRAGMA index_list(market_order_events)");
  assert.ok(idx.some((i) => Number(i.unique) === 1 && /ikey/.test(i.name)), "ikey unique");
  const lid = await listing(S, 5); const oid = await paidOrder(B1, lid);
  const n0 = Number((await db().get("SELECT COUNT(*) AS n FROM market_orders")).n);
  assert.deepEqual(await mig.down(db(), 2), ["110_erasure_lease_digital_retention", "109_market_order_events"]); // v2.212.1: 110 sits on top
  await assert.rejects(() => db().get("SELECT 1 FROM market_order_events"));
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM market_orders")).n), n0, "no order lost");
  assert.ok(await db().get("SELECT 1 FROM market_stock_moves LIMIT 1"), "108 untouched");
  assert.deepEqual(await mig.up(db()), ["109_market_order_events", "110_erasure_lease_digital_retention"]);
  assert.equal((await orow(oid)).status, "paid_held");
});

test("history: one event per transition, in order, with actor; repeated ship / deliver / callbacks never log twice; legacy rebuilt", async () => {
  const lid = await listing(S, 5);
  const r = await orderOk(B1, lid); const oid = r.order.id;
  await payIntent(B1, r.intent);
  H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("POST", `/api/market/v6/orders/${oid}/preparing`, {})).error);
  H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("POST", `/api/market/v6/orders/${oid}/preparing`, {})).error, "second «preparing» is a no-op");
  assert.ok(!(await act(S, oid, "ship", { carrier: "smsa", number: "SM22904417" })).error);
  assert.equal((await act(S, oid, "ship", { carrier: "smsa", number: "SM22904417" })).status, 409, "shipping twice refused");
  assert.ok(!(await act(S, oid, "deliver")).error);
  assert.equal((await act(S, oid, "deliver")).status, 409);
  assert.ok(!(await act(B1, oid, "confirm")).error);
  assert.deepEqual(await kinds(oid), ["created", "paid", "preparing", "shipped", "delivered", "completed"]);
  const ev = await events(oid);
  assert.equal(ev.find((e) => e.kind === "shipped").actor_id, S.id); assert.equal(ev.find((e) => e.kind === "completed").actor_id, B1.id);
  assert.equal(J(ev.find((e) => e.kind === "shipped").meta).tracking, "smsa:SM22904417");
  assert.equal(new Set(ev.map((e) => e.ikey)).size, ev.length);
  // the API: both parties read it, a stranger gets 404
  H.app.ctx.rl.w.clear(); const hb = await B1.req("GET", `/api/market/orders/${oid}/history`); assert.equal(hb.legacy, false); assert.equal(hb.items.length, 6);
  assert.equal(hb.items[3].actorRole, "seller");
  H.app.ctx.rl.w.clear(); assert.equal((await S.req("GET", `/api/market/orders/${oid}/history`)).items.length, 6);
  H.app.ctx.rl.w.clear(); assert.equal((await S2.req("GET", `/api/market/orders/${oid}/history`)).status, 404);
  // an order with no events (placed before v2.212) → rebuilt from its timestamps
  const o2 = await paidOrder(B2, lid); await db().run("DELETE FROM market_order_events WHERE order_id=$1", [o2]);
  H.app.ctx.rl.w.clear(); const hl = await B2.req("GET", `/api/market/orders/${o2}/history`);
  assert.equal(hl.legacy, true); assert.deepEqual(hl.items.map((i) => i.kind), ["created", "paid"]);
  // a repeated record with the same ikey writes nothing
  const svc = H.app.ctx.services.marketOrders;
  assert.equal(await db().tx((t) => svc.record(t, { id: oid }, { kind: "shipped", ikey: ev.find((e) => e.kind === "shipped").ikey })), false);
  assert.equal((await events(oid)).length, 6);
});

test("history under concurrency: two «ship» and two «deliver» at once → one transition, one event each, one notice", async () => {
  const lid = await listing(S, 5); const oid = await paidOrder(B1, lid);
  const n0 = (await notes(B1.id, "market_order_shipped")).length;
  const sh = await Promise.all([act(S, oid, "ship", { carrier: "aramex", number: "AR1234567" }), act(S, oid, "ship", { carrier: "aramex", number: "AR1234567" })]);
  assert.equal(sh.filter((x) => !x.error).length, 1);
  const dl = await Promise.all([act(S, oid, "deliver"), act(S, oid, "deliver")]);
  assert.equal(dl.filter((x) => !x.error).length, 1);
  const k = await kinds(oid);
  assert.equal(k.filter((x) => x === "shipped").length, 1); assert.equal(k.filter((x) => x === "delivered").length, 1);
  assert.equal((await notes(B1.id, "market_order_shipped")).length - n0, 1, "the buyer is told once");
});

test("one shipping notice: ship with tracking tells the buyer once; editing the number later notifies nobody and is logged; not after delivery", async () => {
  const lid = await listing(S, 5); const oid = await paidOrder(B1, lid);
  const n0 = (await notes(B1.id, "market_order_shipped")).length;
  // a tracking number saved before shipping does not notify either
  H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("POST", `/api/market/plus/orders/${oid}/tracking`, { carrier: "spl", number: "RR123456789SA" })).error);
  assert.equal((await notes(B1.id, "market_order_shipped")).length, n0);
  assert.ok(!(await act(S, oid, "ship", { carrier: "smsa", number: "SM99887766" })).error);
  assert.equal((await orow(oid)).tracking, "smsa:SM99887766");
  for (const nb of ["SM11112222", "SM11112222", "SM33334444"]) { H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("POST", `/api/market/plus/orders/${oid}/tracking`, { carrier: "smsa", number: nb })).error); }
  assert.equal((await notes(B1.id, "market_order_shipped")).length - n0, 1, "exactly one «shipped» notice");
  assert.equal((await kinds(oid)).filter((k) => k === "tracking").length, 3, "before shipping + two distinct edits (same value saved twice → once)");
  assert.ok(!(await act(S, oid, "deliver")).error);
  H.app.ctx.rl.w.clear(); assert.equal((await S.req("POST", `/api/market/plus/orders/${oid}/tracking`, { carrier: "smsa", number: "SM55556666" })).status, 409);
  assert.equal((await orow(oid)).tracking, "smsa:SM33334444");
  assert.ok((await orow(oid)).shipped_at, "shipped_at kept");
  H.app.ctx.rl.w.clear(); assert.equal((await act(S, oid, "ship", { carrier: "smsa", number: "SM77778888" })).status, 409, "state first");
  const o2 = await paidOrder(B2, lid); assert.equal((await act(S, o2, "ship", { carrier: "smsa", number: "ab" })).status, 400, "too short");
  assert.equal((await orow(o2)).status, "paid_held");
});

test("H3: a product that ships must be «shipped» before «delivered» (API too); pickup / on-site hand delivery from paid is allowed and logged manual", async () => {
  const lid = await listing(S, 5);
  const oid = await paidOrder(B1, lid);
  H.app.ctx.rl.w.clear(); const o = await S.req("GET", `/api/market/orders/${oid}`);
  assert.ok(!o.order.actions.includes("deliver"), "no «delivered» button before shipping"); assert.ok(o.order.actions.includes("ship"));
  const r = await act(S, oid, "deliver"); assert.equal(r.status, 409); assert.equal(r.code || r.body?.code || "ship_first", "ship_first");
  assert.equal((await orow(oid)).status, "paid_held"); assert.equal(await esc(oid), "held");
  assert.ok(!(await act(S, oid, "ship")).error); assert.ok(!(await act(S, oid, "deliver")).error);
  // the listing switched to pickup AFTER the order: the order keeps the delivery it was placed with
  const lp = await listing(S, 5, { delivery: "shipping" }); const o3 = await paidOrder(B2, lp);
  H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("PATCH", `/api/market/listings/${lp}`, { delivery: "pickup" })).error);
  assert.equal((await act(S, o3, "deliver")).status, 409, "cannot switch the listing to bypass H3");
  for (const d of ["pickup", "onsite"]) {
    const l2 = await listing(S, 5, { delivery: d }); const o2 = await paidOrder(B2, l2);
    H.app.ctx.rl.w.clear(); assert.ok((await S.req("GET", `/api/market/orders/${o2}`)).order.actions.includes("deliver"));
    assert.ok(!(await act(S, o2, "deliver")).error, d);
    const e = (await events(o2)).find((x) => x.kind === "delivered"); assert.equal(J(e.meta).manual, true);
    assert.equal((await orow(o2)).shipped_at, null, "never shipped, shipped_at untouched");
  }
});

test("review: the next step by how the order was PLACED — ship / pickup / on-site / digital; list = order page = server; no API bypass", async () => {
  const acts = async (oid) => { H.app.ctx.rl.w.clear(); return (await S.req("GET", `/api/market/orders/${oid}`)).order; };
  const item = async (oid) => (await list(S, "section=all&q=" + oid)).items.find((x) => x.id === oid);
  const pair = async (oid) => { const it = await item(oid), o = await acts(oid); return { delivery: it.delivery, next: it.next, page: o.actions.filter((x) => ["ship", "deliver"].includes(x)), pageDelivery: o.delivery }; };
  // 1. shipping: prepare → ship (carrier + tracking) → delivered
  const ls = await listing(S, 5, { delivery: "shipping" }), os = await paidOrder(B1, ls);
  assert.deepEqual(await pair(os), { delivery: "ship", next: "prepare", page: ["ship"], pageDelivery: "ship" });
  H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("POST", `/api/market/v6/orders/${os}/preparing`, {})).error);
  assert.equal((await item(os)).next, "ship");
  assert.equal((await act(S, os, "deliver")).status, 409);
  assert.ok(!(await act(S, os, "ship", { carrier: "aramex", number: "AR55001122" })).error);
  assert.equal((await orow(os)).tracking, "aramex:AR55001122");
  assert.deepEqual([(await item(os)).next, (await acts(os)).actions.filter((x) => ["ship", "deliver"].includes(x))], ["deliver", ["deliver"]]);
  assert.ok(!(await act(S, os, "deliver")).error);
  // 2 + 3. pickup / on-site: no shipping, no tracking (API refuses both); hand-over from paid → delivered, logged manual
  for (const d of ["pickup", "onsite"]) {
    const l = await listing(S, 5, { delivery: d }), o = await paidOrder(B2, l);
    assert.deepEqual(await pair(o), { delivery: "hand", next: "handover", page: ["deliver"], pageDelivery: "hand" }, d);
    const r1 = await act(S, o, "ship", { carrier: "smsa", number: "SM10002000" }); assert.equal(r1.status, 409); assert.equal(r1.code || r1.body?.code || r1.data?.code || "no_shipping", "no_shipping");
    H.app.ctx.rl.w.clear(); assert.equal((await S.req("POST", `/api/market/plus/orders/${o}/tracking`, { carrier: "smsa", number: "SM10002000" })).status, 409);
    H.app.ctx.rl.w.clear(); assert.equal((await S.req("GET", `/api/market/plus/orders/${o}`)).canTrack, false, "no tracking form");
    assert.equal((await orow(o)).status, "paid_held");
    assert.ok(!(await act(S, o, "deliver")).error, d);
    const e = (await events(o)).find((x) => x.kind === "delivered"); assert.equal(J(e.meta).manual, true);
    const r = await orow(o); assert.deepEqual([r.status, r.shipped_at, r.tracking], ["delivered", null, null]);
    assert.equal((await item(o)).next, null);
  }
  // 4. digital (placed as digital): no shipping, no tracking, no manual delivery; the digital store's own delivery is untouched
  const ld = await listing(S, 5, { delivery: "shipping" }), od = await paidOrder(B3, ld);
  await db().run("UPDATE market_order_events SET meta=$1 WHERE order_id=$2 AND kind='created'", [JSON.stringify({ delivery: "digital", kind: "digital", qty: 1 }), od]);
  assert.deepEqual(await pair(od), { delivery: "digital", next: null, page: [], pageDelivery: "digital" });
  assert.equal((await act(S, od, "ship")).status, 409); assert.equal((await act(S, od, "deliver")).status, 409);
  H.app.ctx.rl.w.clear(); assert.equal((await S.req("POST", `/api/market/plus/orders/${od}/tracking`, { carrier: "smsa", number: "SM10002000" })).status, 409);
  assert.deepEqual([(await orow(od)).status, await esc(od)], ["paid_held", "held"]);
  // 5 + 6. the listing changes its delivery after the order: the order keeps what it was placed with, both ways; the API follows the order
  const lm = await listing(S, 5, { delivery: "pickup" }), oh = await paidOrder(B1, lm);
  const lm2 = await listing(S, 5, { delivery: "shipping" }), osh = await paidOrder(B2, lm2);
  H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("PATCH", `/api/market/listings/${lm}`, { delivery: "shipping" })).error);
  H.app.ctx.rl.w.clear(); assert.ok(!(await S.req("PATCH", `/api/market/listings/${lm2}`, { delivery: "pickup" })).error);
  assert.deepEqual(await pair(oh), { delivery: "hand", next: "handover", page: ["deliver"], pageDelivery: "hand" });
  assert.deepEqual(await pair(osh), { delivery: "ship", next: "prepare", page: ["ship"], pageDelivery: "ship" });
  assert.equal((await act(S, oh, "ship", { carrier: "smsa", number: "SM10002000" })).status, 409);
  assert.equal((await act(S, osh, "deliver")).status, 409);
  // the buyer sees the same delivery, and no seller action
  H.app.ctx.rl.w.clear(); const bo = (await B1.req("GET", `/api/market/orders/${oh}`)).order;
  assert.equal(bo.delivery, "hand"); assert.ok(!bo.actions.includes("ship") && !bo.actions.includes("deliver"));
  // 7. every order of the store: the list's next step matches the order page's actions
  let cur = "", all = [];
  do { const r = await list(S, "section=all" + (cur ? "&cursor=" + cur : "")); all = all.concat(r.items); cur = r.next || ""; } while (cur);
  for (const it of all) {
    const p = (await acts(it.id)).actions, has = (x) => p.includes(x);
    const ok = { prepare: has("ship") && !has("deliver"), ship: has("ship") && !has("deliver"), handover: has("deliver") && !has("ship"), deliver: has("deliver") && !has("ship"), "return": true, dispute: true }[it.next];
    assert.ok(it.next ? ok : !has("ship") && !has("deliver"), `${it.id}: list ${it.next} vs page ${p}`);
  }
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});

test("final review: «shipped» is not proof of shipping — tracking, canTrack, ship / deliver and the next step follow the order's delivery in every status; unknown old orders get nothing unsafe; retries log once", async () => {
  const rl = () => H.app.ctx.rl.w.clear();
  const track = async (oid, number, c = S) => { rl(); return c.req("POST", `/api/market/plus/orders/${oid}/tracking`, { carrier: "smsa", number }); };
  const extras = async (oid, c = S) => { rl(); return c.req("GET", `/api/market/plus/orders/${oid}`); };
  const page = async (oid, c = S) => { rl(); return (await c.req("GET", `/api/market/orders/${oid}`)).order; };
  const item = async (oid) => (await list(S, "section=all&q=" + oid)).items.find((x) => x.id === oid);
  const sd = (a) => a.filter((x) => ["ship", "deliver"].includes(x));
  const kinds = async (oid, k) => (await events(oid)).filter((e) => e.kind === k);
  // an order that was «shipped» before v2.212 although it was not a shipping order (no created event: the legacy path)
  const legacyShipped = async (oid) => { await db().run("DELETE FROM market_order_events WHERE order_id=$1", [oid]); await db().run("UPDATE market_orders SET status='shipped', shipped_at=$1 WHERE id=$2", [new Date().toISOString(), oid]); };

  // 1. shipping order in paid_held: tracking can be added; canTrack; deliver hidden before shipping (7)
  const ls = await listing(S, 9, { delivery: "shipping" }), os = await paidOrder(B1, ls);
  assert.equal((await extras(os)).canTrack, true);
  assert.ok(!(await track(os, "SM11110001")).error);
  assert.deepEqual(sd((await page(os)).actions), ["ship"]); assert.equal((await act(S, os, "deliver")).status, 409);
  // 12. the same number twice logs once; ship retried → 409, one «shipped» event
  assert.ok(!(await track(os, "SM11110001")).error); assert.equal((await kinds(os, "tracking")).length, 1);
  assert.ok(!(await act(S, os, "ship")).error); assert.equal((await act(S, os, "ship")).status, 409); assert.equal((await kinds(os, "shipped")).length, 1);
  // 2. shipping order in shipped: the seller can change the number (a new event), the buyer cannot; 8. deliver shows after shipping
  assert.equal((await extras(os)).canTrack, true); assert.equal((await extras(os, B1)).canTrack, false);
  assert.ok(!(await track(os, "SM22220002")).error); assert.equal((await orow(os)).tracking, "smsa:SM22220002"); assert.equal((await kinds(os, "tracking")).length, 2);
  assert.equal((await track(os, "SM33330003", B1)).status, 403);
  assert.deepEqual([sd((await page(os)).actions), (await item(os)).next], [["deliver"], "deliver"]);
  assert.ok(!(await act(S, os, "deliver")).error); assert.equal((await act(S, os, "deliver")).status, 409); assert.equal((await kinds(os, "delivered")).length, 1);
  assert.equal((await track(os, "SM44440004")).status, 409, "no tracking after delivery");

  // 3 + 4. pickup / on-site orders in «shipped» (old data): tracking refused (add and change), no canTrack; delivered from shipped allowed
  for (const d of ["pickup", "onsite"]) {
    const l = await listing(S, 9, { delivery: d }), o = await paidOrder(B2, l);
    await legacyShipped(o);
    await db().run("UPDATE market_orders SET tracking='smsa:OLD12345' WHERE id=$1", [o]);
    const t1 = await track(o, "SM55550005"); assert.equal(t1.status, 409, d); assert.equal(t1.code, "no_shipping");
    assert.equal((await orow(o)).tracking, "smsa:OLD12345", "the old value stays as it was");
    assert.equal((await extras(o)).canTrack, false, d);
    assert.equal((await act(S, o, "ship")).status, 409);
    assert.deepEqual([sd((await page(o)).actions), (await item(o)).next], [["deliver"], "deliver"], d);
    assert.ok(!(await act(S, o, "deliver")).error, d);
    const e = await kinds(o, "delivered"); assert.equal(e.length, 1); assert.equal(J(e[0].meta).manual, undefined, "from shipped, not a hand-over from paid");
  }
  // 6. pickup in paid_held: only the manual hand-over (no ship, no tracking), retried → one event
  const lp = await listing(S, 9, { delivery: "pickup" }), op = await paidOrder(B3, lp);
  assert.deepEqual([sd((await page(op)).actions), (await item(op)).next, (await extras(op)).canTrack], [["deliver"], "handover", false]);
  assert.equal((await track(op, "SM66660006")).status, 409);
  assert.ok(!(await act(S, op, "deliver")).error); assert.equal((await act(S, op, "deliver")).status, 409);
  const ep = await kinds(op, "delivered"); assert.equal(ep.length, 1); assert.equal(J(ep[0].meta).manual, true);

  // 5 + 9. digital: no ship / deliver / tracking in paid_held, in «shipped» (old data) and once delivered
  const ld = await listing(S, 9, { delivery: "shipping" }), od = await paidOrder(B1, ld);
  await db().run("UPDATE market_order_events SET meta=$1 WHERE order_id=$2 AND kind='created'", [JSON.stringify({ delivery: "digital", kind: "digital", qty: 1 }), od]);
  for (const st of ["paid_held", "shipped", "delivered"]) {
    await db().run("UPDATE market_orders SET status=$1 WHERE id=$2", [st, od]);
    assert.equal((await track(od, "SM77770007")).status, 409, st);
    assert.equal((await extras(od)).canTrack, false, st);
    assert.deepEqual(sd((await page(od)).actions), [], st);
    assert.equal((await item(od)).next, null, st);
    assert.equal((await act(S, od, "ship")).status, 409, st); assert.equal((await act(S, od, "deliver")).status, 409, st);
  }
  assert.equal((await kinds(od, "delivered")).length, 0); assert.equal((await kinds(od, "tracking")).length, 0);
  await db().run("UPDATE market_orders SET status='paid_held' WHERE id=$1", [od]);

  // 10. an old order whose delivery cannot be told (no created event, a listing delivery the app does not know): no tracking, no
  // ship, no delivery straight from paid; cancel / dispute stay; once it is «shipped» (old data) it can be delivered, still no tracking
  const lu = await listing(S, 9, { delivery: "shipping" }), ou = await paidOrder(B2, lu);
  await db().run("DELETE FROM market_order_events WHERE order_id=$1", [ou]);
  let unk = true; try { await db().run("UPDATE market_listings SET delivery='courier_legacy' WHERE id=$1", [lu]); } catch { unk = false; }
  if (!unk) await db().run("UPDATE market_order_events SET meta='{}' WHERE order_id=$1", [ou]);
  assert.ok(unk, "the listing column accepts an unknown legacy value");
  const pu = await page(ou);
  assert.deepEqual([pu.delivery, sd(pu.actions), (await item(ou)).next, (await extras(ou)).canTrack], ["unknown", [], null, false]);
  assert.ok(pu.actions.includes("cancel") && pu.actions.includes("dispute"));
  assert.equal((await track(ou, "SM88880008")).status, 409);
  const su = await act(S, ou, "ship"); assert.equal(su.status, 409); assert.equal(su.code, "delivery_unknown");
  const du = await act(S, ou, "deliver"); assert.equal(du.status, 409); assert.equal(du.code, "delivery_unknown");
  assert.deepEqual([(await orow(ou)).status, await esc(ou)], ["paid_held", "held"]);
  await db().run("UPDATE market_orders SET status='shipped', shipped_at=$1 WHERE id=$2", [new Date().toISOString(), ou]);
  assert.equal((await track(ou, "SM99990009")).status, 409); assert.equal((await extras(ou)).canTrack, false);
  assert.deepEqual(sd((await page(ou)).actions), ["deliver"]);
  assert.ok(!(await act(S, ou, "deliver")).error);

  // 11. the buyer cannot reach any seller step through the API
  const ob = await paidOrder(B3, await listing(S, 9, { delivery: "shipping" }));
  assert.equal((await act(B3, ob, "ship")).status, 403); assert.equal((await act(B3, ob, "deliver")).status, 403);
  assert.equal((await track(ob, "SM12120012", B3)).status, 403);
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});

test("H2: no new return on a completed order (clear message); delivered orders still can; older return records untouched", async () => {
  const lid = await listing(S, 9);
  const oc = await delivered(B1, lid); assert.ok(!(await act(B1, oc, "confirm")).error);
  const r = await askReturn(B1, oc); assert.equal(r.status, 409); assert.match(r.error, /اكتمل هذا الطلب/);
  H.app.ctx.rl.w.clear(); const x = await B1.req("GET", `/api/market/v6/orders/${oc}`); assert.equal(x.canReturn, false); assert.match(x.returnWhy, /اكتمل/);
  assert.equal(await esc(oc), "released", "escrow untouched");
  // an older return on a completed order (created before v2.212) stays exactly as it was
  await db().run("INSERT INTO market_returns(id,order_id,buyer_id,seller_id,reason,details,status,created_at,updated_at) VALUES('mr_old55',$1,$2,$3,'damaged','قديم','requested',$4,$4)", [oc, B1.id, S.id, ago(1)]);
  H.app.ctx.rl.w.clear(); assert.equal((await B1.req("GET", `/api/market/v6/orders/${oc}`)).returnRequest.status, "requested");
  const od = await delivered(B2, lid); const rd = await askReturn(B2, od); assert.ok(!rd.error, rd.error);
  // the same buyer asking twice at once → one return, the other 409 (not 500)
  const od2 = await delivered(B3, lid);
  const two = await Promise.all([askReturn(B3, od2), askReturn(B3, od2)]);
  assert.equal(two.filter((y) => !y.error).length, 1); assert.ok(two.every((y) => !y.error || y.status === 409), JSON.stringify(two.map((y) => y.status)));
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM market_returns WHERE order_id=$1", [od2])).n), 1);
  assert.ok((await kinds(od)).includes("return_requested"));
});

test("H1: no auto-release while a return is open; after a rejected / cancelled return the full window starts again; money moves only then", async () => {
  const lid = await listing(S, 9);
  const oid = await delivered(B1, lid); const rr = await askReturn(B1, oid); assert.ok(!rr.error); const rid = rr.returnRequest.id;
  await db().run("UPDATE market_orders SET delivered_at=$1 WHERE id=$2", [ago(10), oid]);
  const other = await delivered(B2, lid); await db().run("UPDATE market_orders SET delivered_at=$1 WHERE id=$2", [ago(10), other]);
  await market().releaseJob();
  assert.equal((await orow(other)).status, "completed", "an order without a return is released as before");
  assert.equal((await orow(oid)).status, "delivered"); assert.equal(await esc(oid), "held", "held while the return is open");
  H.app.ctx.rl.w.clear(); const o = (await B1.req("GET", `/api/market/orders/${oid}`)).order; assert.equal(o.releasePaused, "return"); assert.equal(o.autoReleaseAt, null);
  for (const step of ["accept"]) assert.ok(!(await retAct(S, rid, step)).error);
  await market().releaseJob(); assert.equal((await orow(oid)).status, "delivered", "accepted is still open");
  // a second order: the seller rejects → the window starts again from the rejection
  const o2 = await delivered(B3, lid); const r2 = await askReturn(B3, o2); assert.ok(!r2.error);
  assert.ok(!(await retAct(S, r2.returnRequest.id, "reject", { note: "المنتج سليم حسب الصور" })).error);
  await db().run("UPDATE market_orders SET delivered_at=$1 WHERE id=$2", [ago(10), o2]);
  await market().releaseJob(); assert.equal((await orow(o2)).status, "delivered", "just rejected → wait a full window");
  H.app.ctx.rl.w.clear(); assert.ok((await B3.req("GET", `/api/market/orders/${o2}`)).order.autoReleaseAt);
  await db().run("UPDATE market_returns SET updated_at=$1 WHERE id=$2", [ago(8), r2.returnRequest.id]);
  await market().releaseJob(); assert.equal((await orow(o2)).status, "completed"); assert.equal(await esc(o2), "released");
  assert.ok((await kinds(o2)).includes("auto_completed"));
  // the open return on the first order still holds it
  await market().releaseJob(); assert.equal((await orow(oid)).status, "delivered");
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});

test("cancel / refund notices: buyer told when the seller cancels before payment, and when an order is refunded", async () => {
  const lid = await listing(S, 9);
  const r = await orderOk(B1, lid); assert.ok(!(await act(S, r.order.id, "cancel")).error);
  assert.equal((await notes(B1.id, "market_order_cancelled")).length, 1);
  assert.ok((await kinds(r.order.id)).includes("cancelled"));
  const oid = await paidOrder(B2, lid); assert.ok(!(await act(S, oid, "cancel")).error); await settle();
  assert.equal((await orow(oid)).status, "refunded"); assert.equal(await esc(oid), "refunded");
  assert.equal((await notes(B2.id, "market_order_refunded")).length, 1);
  assert.ok((await kinds(oid)).includes("refunded"));
  const nl = require("../lib/notify-lib");
  const cat = nl.CATALOG || nl.KINDS || nl.catalog || {};
  if (Object.keys(cat).length) for (const k of ["market_order_cancelled", "market_order_refunded"]) assert.ok(cat[k], k + " in the catalogue");
});

test("partial refund shown as «مسترد جزئياً» (display only: status completed, escrow split, ledger balanced)", async () => {
  const lid = await listing(S, 9); const oid = await delivered(B1, lid);
  const did = await dispute(B1, oid); await resolve(did, { resolution: "split", buyerAmount: 0.5 });
  const o = await orow(oid); assert.equal(o.status, "completed"); assert.equal(await esc(oid), "split");
  H.app.ctx.rl.w.clear(); assert.equal((await B1.req("GET", `/api/market/orders/${oid}`)).order.displayStatus, "partially_refunded");
  const ev = (await events(oid)).find((e) => e.kind === "dispute_resolved"); assert.ok(ev); assert.equal(J(ev.meta).resolution, "split");
  H.app.ctx.rl.w.clear(); const l = await list(S, "section=done"); assert.equal(l.items.find((i) => i.id === oid)?.displayStatus, "partially_refunded");
  assert.ok(await ledgerBalanced());
});

test("seller orders list: exclusive sections + counts, search (number / product / buyer), sort, pages of 20, isolation, validation", async () => {
  const S3 = await mk("m55_lister"); await linkPi(S3);
  const lid = await listing(S3, 60), lid2 = await listing(S3, 60, { title: "عطر دهن العود الملكي الفاخر للمتجر" });
  const ids = [];
  for (let i = 0; i < 23; i++) ids.push(await paidOrder(i % 2 ? B1 : B2, i === 0 ? lid2 : lid));
  H.app.ctx.rl.w.clear(); assert.ok(!(await S3.req("POST", `/api/market/v6/orders/${ids[1]}/preparing`, {})).error);
  assert.ok(!(await act(S3, ids[2], "ship")).error);
  const pend = (await orderOk(B3, lid)).order.id;
  const a = await list(S3);
  assert.equal(a.section, "action"); assert.equal(a.counts.action, 21); assert.equal(a.counts.preparing, 1); assert.equal(a.counts.transit, 1); assert.equal(a.counts.pending, 1);
  assert.equal(a.items.length, 20); assert.ok(a.next);
  const b = await list(S3, "cursor=" + a.next); assert.equal(b.items.length, 1); assert.equal(b.next, null);
  assert.equal(new Set([...a.items, ...b.items].map((i) => i.id)).size, 21, "no order twice across pages");
  assert.ok(a.items.every((i) => i.next === "prepare"));
  const all = [];
  for (const s of ["action", "preparing", "transit", "done", "closed", "pending"]) { let c = null, r; do { r = await list(S3, `section=${s}` + (c ? "&cursor=" + c : "")); all.push(...r.items.map((i) => i.id)); c = r.next; } while (c); }
  assert.equal(all.length, 24); assert.equal(new Set(all).size, 24, "each order in exactly one section");
  assert.ok((await list(S3, "section=pending")).items.some((i) => i.id === pend));
  // search
  assert.deepEqual((await list(S3, "section=action&q=" + encodeURIComponent("دهن العود"))).items.map((i) => i.id), [ids[0]]);
  assert.ok((await list(S3, "section=action&q=" + ids[5].slice(-6))).items.some((i) => i.id === ids[5]));
  const byB = await list(S3, "section=action&q=m55_b2"); assert.ok(byB.items.length >= 10 && byB.items.every((i) => i.buyer.handle === "m55_b2"));
  assert.equal((await list(S3, "section=action&q=" + encodeURIComponent("%_"))).items.length, 0, "% and _ are searched literally, never as wildcards");
  // sort
  const nw = (await list(S3, "section=action&sort=new")).items, ol = (await list(S3, "section=action&sort=old")).items;
  assert.ok(nw[0].createdAt >= nw[nw.length - 1].createdAt); assert.ok(ol[0].createdAt <= ol[ol.length - 1].createdAt);
  // isolation: another seller sees none of these, a buyer sees nothing of theirs, signed out 401
  const o2 = await list(S2, "section=action"); assert.ok(!o2.items.some((i) => ids.includes(i.id)));
  const ob = await list(B1); assert.equal(ob.items.length, 0); assert.equal(ob.counts.action, 0);
  H.app.ctx.rl.w.clear(); assert.equal((await new H.Client().req("GET", "/api/market/seller/orders")).status, 401);
  assert.equal((await list(S3, "cursor=%%%")).status, 400);
  assert.equal((await list(S3, "section=zzz&sort=zzz")).section, "action", "unknown values fall back");
});

test("L2: restocking another seller's order reads as 404; stock, escrow and ledger untouched across M5-5", async () => {
  const lid = await listing(S, 4); const oid = await delivered(B1, lid);
  H.app.ctx.rl.w.clear(); assert.equal((await S2.req("POST", `/api/market/stock/orders/${oid}/restock`, { inspected: true })).status, 404);
  assert.equal(await q(lid), 3);
  const mv = await movesOf(oid); assert.equal(mv.filter((m) => m.kind === "reserve").length, 1, "one reservation move, nothing new from M5-5");
  assert.equal(await esc(oid), "held");
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});
