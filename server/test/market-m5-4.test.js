/* v2.211 «M5-4 · المخزون» — server tests. Real orders through the stubbed Pi service (approve → complete → escrow hold), cancels, Pi
 * cancel / refund callbacks, the expiry job, disputes (full refund / split) and late payments, against the stock service: one move per
 * change in the same transaction, ikey = once only, the approved refund policy (restock only before shipping; returns restocked by the
 * seller after inspection), oversold instead of a negative quantity, conditional «set to» (409 stock_changed), options stocked one by
 * one, thresholds (default 3, per product and per option) with ONE alert per crossing, bulk all-or-nothing, held from one grouped query,
 * seller isolation — and the money side untouched: ledger balanced, escrow states as before, digital products unaffected. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const KEY = "sk_test_m54";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map();
let seq = 0;
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pay = (o) => { const p = { identifier: "m54pay_" + (++seq), user_uid: o.uid, amount: o.amount, memo: "m", metadata: o.metadata || {}, direction: "user_to_app", network: "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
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
const variants = async (c, lid, arr) => { H.app.ctx.rl.w.clear(); const r = await c.req("PUT", `/api/market/v5/listing/${lid}/variants`, { variants: arr }); return r; };
const order = async (c, lid, qty = 1, variant) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/listings/${lid}/order`, { qty, ...(variant ? { variant } : {}) }); };
const orderOk = async (c, lid, qty = 1, variant) => { const r = await order(c, lid, qty, variant); assert.ok(!r.error, r.error); return r; };
const act = async (c, oid, a, body = {}) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/orders/${oid}/${a}`, body); };
const q = async (lid) => Number((await db().get("SELECT quantity FROM market_listings WHERE id=$1", [lid])).quantity);
const st = async (lid) => (await db().get("SELECT status FROM market_listings WHERE id=$1", [lid])).status;
const vs = async (lid) => (await db().all("SELECT * FROM market_variants WHERE listing_id=$1 ORDER BY position", [lid])).map((v) => ({ ...v, stock: Number(v.stock) }));
const moves = async (lid) => db().all("SELECT * FROM market_stock_moves WHERE listing_id=$1 ORDER BY created_at, id", [lid]);
const movesOf = async (oid) => db().all("SELECT * FROM market_stock_moves WHERE ref_type='order' AND ref_id=$1 ORDER BY created_at, id", [oid]);
const notes = async (uid, kind) => db().all("SELECT * FROM notifications WHERE user_id=$1 AND kind=$2", [uid, kind]);
const orow = async (oid) => db().get("SELECT * FROM market_orders WHERE id=$1", [oid]);
const key = () => "k" + Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
const adjust = (c, lid, b) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/stock/listings/${lid}/adjust`, { key: key(), reason: "new_stock", ...b }); };
async function ledgerBalanced() { const r = await db().get("SELECT COALESCE(SUM(debit),0) AS d, COALESCE(SUM(credit),0) AS c FROM ledger_entries"); return Number(r.d) === Number(r.c); }
async function journalsBalanced() { const bad = await db().all("SELECT journal_id, SUM(debit) AS d, SUM(credit) AS c FROM ledger_entries GROUP BY journal_id HAVING SUM(debit) <> SUM(credit)"); return bad.length === 0; }
async function makeAdmin() { if (ADM) return ADM; ADM = await mk("m54_admin"); await db().run("UPDATE users SET role='admin' WHERE id=$1", [ADM.id]); return ADM; }
async function paidOrder(c, lid, qty = 1, variant) { const r = await orderOk(c, lid, qty, variant); await payIntent(c, r.intent); return r.order.id; }
async function dispute(c, oid) { H.app.ctx.rl.w.clear(); const d = await c.req("POST", `/api/market/orders/${oid}/dispute`, { reason: "not_received", text: "لم يصل الطلب حتى الآن رغم مرور الوقت" }); assert.ok(!d.error, d.error); return (await db().get("SELECT id FROM market_disputes WHERE order_id=$1", [oid])).id; }
async function resolve(did, body) { const a = await makeAdmin(); H.app.ctx.rl.w.clear(); const r = await a.req("POST", `/api/admin/market/disputes/${did}/resolve`, body); assert.ok(!r.error, r.error); await settle(); }

test.before(async () => {
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, marketOpts: { env: { MARKET_FEE_PCT: "10", MARKET_PENDING_TTL_HOURS: "24" }, jobs: false } });
  S = await mk("m54_seller"); S2 = await mk("m54_other"); B1 = await mk("m54_b1"); B2 = await mk("m54_b2"); B3 = await mk("m54_b3");
  for (const c of [S, S2, B1, B2, B3]) await linkPi(c);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("migration 108: market_stock_moves + low_stock_at columns; ikey UNIQUE; down/up reversible and additive", async () => {
  const mig = require("../lib/migrations");
  const cols = (await db().all("PRAGMA table_info(market_stock_moves)")).map((r) => r.name);
  assert.deepEqual(cols, ["id", "listing_id", "variant_id", "seller_id", "kind", "delta", "qty_before", "qty_after", "reason", "ref_type", "ref_id", "actor_id", "ikey", "created_at"]);
  assert.ok((await db().all("PRAGMA table_info(market_listings)")).some((r) => r.name === "low_stock_at"));
  assert.ok((await db().all("PRAGMA table_info(market_variants)")).some((r) => r.name === "low_stock_at"));
  const idx = await db().all("PRAGMA index_list(market_stock_moves)");
  assert.ok(idx.some((i) => i.name === "market_stock_moves_ikey" && Number(i.unique) === 1));
  const lid = await listing(S, 3);
  const before = Number((await db().get("SELECT COUNT(*) AS n FROM market_listings")).n);
  assert.deepEqual(await mig.down(db(), 3), ["110_erasure_lease_digital_retention", "109_market_order_events", "108_market_stock"]); // 109 (M5-5) and 110 (v2.212.1) sit on top of 108
  await assert.rejects(() => db().get("SELECT 1 FROM market_stock_moves"));
  assert.ok(!(await db().all("PRAGMA table_info(market_listings)")).some((r) => r.name === "low_stock_at"));
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM market_listings")).n), before, "no listing row lost");
  assert.deepEqual(await mig.up(db()), ["108_market_stock", "109_market_order_events", "110_erasure_lease_digital_retention"]);
  assert.equal(await q(lid), 3, "quantities untouched by the migration");
});

test("adjust: add / remove / set with reason + one move each (before → after, actor); 422 / 409 / 401 / 403 / 404", async () => {
  const lid = await listing(S, 5);
  const init = await moves(lid);
  assert.equal(init.length, 1); assert.equal(init[0].kind, "init"); assert.equal(Number(init[0].qty_after), 5); assert.equal(init[0].actor_id, S.id);
  let r = await adjust(S, lid, { mode: "add", qty: 3 });
  assert.equal(r.status, 200, r.error); assert.equal(r.before, 5); assert.equal(r.after, 8); assert.equal(r.item.available, 8);
  r = await adjust(S, lid, { mode: "remove", qty: 2, reason: "damaged", note: "علبة مكسورة" });
  assert.equal(r.after, 6);
  r = await adjust(S, lid, { mode: "set", qty: 10, expected: 6, reason: "count" });
  assert.equal(r.after, 10);
  const m = await moves(lid);
  assert.deepEqual(m.map((x) => [x.kind, Number(x.delta), Number(x.qty_before), Number(x.qty_after)]), [["init", 5, 0, 5], ["adjust_add", 3, 5, 8], ["adjust_remove", -2, 8, 6], ["adjust_set", 4, 6, 10]]);
  assert.equal(m[2].reason, "damaged: علبة مكسورة"); assert.ok(m.every((x) => x.seller_id === S.id));
  // invalid values → 422, nothing changes
  for (const b of [{ mode: "add", qty: -1 }, { mode: "add", qty: 1.5 }, { mode: "add", qty: 0 }, { mode: "set", qty: -2, expected: 10 }, { mode: "add", qty: "3" }, { mode: "jump", qty: 1 }, { mode: "add", qty: 1, reason: "" }, { mode: "set", qty: 4 }])
    assert.equal((await adjust(S, lid, b)).status, 422, JSON.stringify(b));
  assert.equal((await S.req("POST", `/api/market/stock/listings/${lid}/adjust`, { mode: "add", qty: 1, reason: "new_stock" })).status, 422, "operation key required");
  assert.equal(await q(lid), 10);
  // remove more than available → 409, never negative
  r = await adjust(S, lid, { mode: "remove", qty: 11 });
  assert.equal(r.status, 409); assert.equal(r.code, "insufficient_stock"); assert.equal(await q(lid), 10);
  // stale expected on «set to» → 409 stock_changed with the current value
  r = await adjust(S, lid, { mode: "set", qty: 3, expected: 7 });
  assert.equal(r.status, 409); assert.equal(r.code, "stock_changed"); assert.equal(r.current, 10); assert.equal(await q(lid), 10);
  // auth / ownership / existence
  const anon = new H.Client();
  assert.equal((await anon.req("POST", `/api/market/stock/listings/${lid}/adjust`, { key: key(), mode: "add", qty: 1, reason: "new_stock" })).status, 401);
  assert.equal((await adjust(S2, lid, { mode: "add", qty: 1 })).status, 403);
  assert.equal((await adjust(S, "ml_nope", { mode: "add", qty: 1 })).status, 404);
  assert.equal(await q(lid), 10);
  assert.equal((await moves(lid)).length, 4, "no move for any refused request");
});

test("ikey: the same operation key twice changes the stock once (retry / double tap)", async () => {
  const lid = await listing(S, 2);
  const k = key();
  const b = { key: k, mode: "add", qty: 4, reason: "new_stock" };
  const [a, c] = await Promise.all([S.req("POST", `/api/market/stock/listings/${lid}/adjust`, b), S.req("POST", `/api/market/stock/listings/${lid}/adjust`, b)]);
  assert.ok(!a.error && !c.error, a.error || c.error);
  assert.deepEqual([a.duplicate, c.duplicate].sort(), [false, true]);
  assert.equal(await q(lid), 6);
  const again = await S.req("POST", `/api/market/stock/listings/${lid}/adjust`, b);
  assert.equal(again.duplicate, true); assert.equal(again.after, 6); assert.equal(await q(lid), 6);
  assert.equal((await moves(lid)).filter((m) => m.kind === "adjust_add").length, 1);
  // a raw duplicate insert is refused by the UNIQUE index
  await assert.rejects(() => db().run("INSERT INTO market_stock_moves(id,listing_id,seller_id,kind,ikey,created_at) VALUES('x1',$1,$2,'adjust_add',$3,'2026-01-01')", [lid, S.id, `adjust:${S.id}:${k}`]));
});

test("last item: concurrent buyers (product and option) → exactly one reserves, never negative, one reserve move", async () => {
  const lid = await listing(S, 1);
  const rs = await Promise.all([B1, B2, B3].map((c) => order(c, lid)));
  assert.equal(rs.filter((r) => !r.error).length, 1); assert.ok(rs.filter((r) => r.error).every((r) => r.status === 409));
  assert.equal(await q(lid), 0); assert.equal(await st(lid), "sold_out");
  assert.equal((await moves(lid)).filter((m) => m.kind === "reserve").length, 1);
  // option
  const l2 = await listing(S, 1);
  assert.ok(!(await variants(S, l2, [{ attrs: { size: "S" }, stock: 1 }, { attrs: { size: "M" }, stock: 3 }])).error);
  const [vS] = await vs(l2);
  const r2 = await Promise.all([B1, B2, B3].map((c) => order(c, l2, 1, vS.id)));
  assert.equal(r2.filter((r) => !r.error).length, 1);
  const after = await vs(l2);
  assert.equal(after[0].stock, 0); assert.equal(after[1].stock, 3); assert.equal(await q(l2), 3, "product = Σ options");
  // more than available → 409 with nothing taken
  const r3 = await order(B1, l2, 4, after[1].id);
  assert.equal(r3.status, 409); assert.equal((await vs(l2))[1].stock, 3);
});

test("reserve / release: cancel before payment, Pi cancelled, expiry job → put back once each; second cancel changes nothing", async () => {
  const lid = await listing(S, 5);
  const a = await orderOk(B1, lid, 2); assert.equal(await q(lid), 3);
  assert.ok(!(await act(B1, a.order.id, "cancel")).error);
  assert.equal(await q(lid), 5);
  assert.equal((await act(B1, a.order.id, "cancel")).status, 409);
  assert.equal(await q(lid), 5);
  assert.deepEqual((await movesOf(a.order.id)).map((m) => [m.kind, Number(m.delta)]), [["reserve", -2], ["release", 2]]);
  // Pi cancelled callback (twice)
  const b = await orderOk(B2, lid, 1); assert.equal(await q(lid), 4);
  const ob = await orow(b.order.id);
  H.app.ctx.bus.emit("PI_PAYMENT_CANCELLED", { purpose: "market", tx: ob.intent_id }); H.app.ctx.bus.emit("PI_PAYMENT_CANCELLED", { purpose: "market", tx: ob.intent_id });
  await settle();
  assert.equal(await q(lid), 5); assert.equal((await movesOf(b.order.id)).filter((m) => m.kind === "release").length, 1);
  // expiry
  const c = await orderOk(B3, lid, 3); assert.equal(await q(lid), 2);
  await db().run("UPDATE market_orders SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 2 * DAY).toISOString(), c.order.id]);
  const j = await market().releaseJob(); assert.ok(j.expired >= 1);
  assert.equal(await q(lid), 5); assert.equal((await orow(c.order.id)).status, "cancelled");
  await market().releaseJob(); assert.equal(await q(lid), 5, "the job never puts it back twice");
});

test("refund BEFORE shipping restocks once (seller cancel, dispute refund, staff Pi refund); escrow + ledger as before", async () => {
  const lid = await listing(S, 6);
  const o1 = await paidOrder(B1, lid, 2); assert.equal(await q(lid), 4);
  assert.ok(!(await act(S, o1, "cancel")).error);
  assert.equal(await q(lid), 6); assert.equal((await db().get("SELECT state FROM market_escrow WHERE order_id=$1", [o1])).state, "refunded");
  const o2 = await paidOrder(B2, lid, 1);
  await resolve(await dispute(B2, o2), { resolution: "refund_buyer" });
  assert.equal(await q(lid), 6);
  const o3 = await paidOrder(B3, lid, 1); assert.equal(await q(lid), 5);
  const r3 = await orow(o3);
  H.app.ctx.bus.emit("PI_PAYMENT_REFUNDED", { purpose: "market", tx: r3.intent_id }); H.app.ctx.bus.emit("PI_PAYMENT_REFUNDED", { purpose: "market", tx: r3.intent_id });
  await settle();
  assert.equal((await orow(o3)).status, "refunded"); assert.equal(await q(lid), 6, "G2: staff refund before shipping puts the unit back, once");
  for (const o of [o1, o2, o3]) assert.equal((await movesOf(o)).filter((m) => m.kind === "restock_refund").length, 1);
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});

test("refund AFTER shipping and partial refunds never restock; «أعد للمخزون» after inspection, once; eligibility + ownership", async () => {
  const lid = await listing(S, 5);
  const o1 = await paidOrder(B1, lid, 2); assert.ok(!(await act(S, o1, "ship")).error); assert.equal(await q(lid), 3);
  await resolve(await dispute(B1, o1), { resolution: "refund_buyer" });
  assert.equal(await q(lid), 3, "G6: no automatic restock after shipping");
  assert.deepEqual((await movesOf(o1)).map((m) => [m.kind, Number(m.delta)]), [["reserve", -2], ["refund_no_restock", 0]]);
  const o2 = await paidOrder(B2, lid, 1);
  await resolve(await dispute(B2, o2), { resolution: "split", buyerAmount: 1 });
  assert.equal(await q(lid), 2, "partial refund keeps the stock");
  assert.equal((await movesOf(o2)).at(-1).reason, "partial_refund");
  const o3 = await paidOrder(B3, lid, 1); assert.ok(!(await act(S, o3, "ship")).error);
  H.app.ctx.bus.emit("PI_PAYMENT_REFUNDED", { purpose: "market", tx: (await orow(o3)).intent_id }); await settle();
  assert.equal(await q(lid), 1, "staff refund after shipping: recorded, not restocked");
  // inventory lists what waits for the seller's decision
  const inv = await S.req("GET", "/api/market/stock/inventory");
  assert.deepEqual(inv.restock.map((x) => x.order).sort(), [o1, o3].sort());
  // restock: inspection confirmation required, the other seller cannot, ineligible order refused
  const rs = (c, oid, b) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/stock/orders/${oid}/restock`, b); };
  assert.equal((await rs(S, o1, {})).status, 422);
  assert.equal((await rs(S2, o1, { inspected: true })).status, 404); // v2.212 (L2): another seller's order reads as missing
  assert.equal((await rs(S, o2, { inspected: true })).status, 409, "split order: no return received → not eligible");
  const r = await rs(S, o1, { inspected: true });
  assert.ok(!r.error, r.error); assert.equal(r.before, 1); assert.equal(r.after, 3);
  assert.equal((await rs(S, o1, { inspected: true })).status, 409, "once");
  assert.equal(await q(lid), 3);
  assert.equal((await movesOf(o1)).at(-1).kind, "restock_return"); assert.equal((await movesOf(o1)).at(-1).actor_id, S.id);
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});

test("late payment: stock still there → re-taken (product + option); gone → oversold, never negative, seller alerted; money untouched; repeated callback once", async () => {
  const lid = await listing(S, 1);
  assert.ok(!(await variants(S, lid, [{ attrs: { size: "M" }, stock: 2 }])).error);
  const [v] = await vs(lid);
  // 1) cancelled, stock available → late_reserve takes the option again
  const a = await orderOk(B1, lid, 1, v.id); assert.ok(!(await act(B1, a.order.id, "cancel")).error);
  assert.equal((await vs(lid))[0].stock, 2);
  const oa = await orow(a.order.id);
  H.app.ctx.bus.emit("PI_PAYMENT_COMPLETED", { purpose: "market", tx: oa.intent_id, amount: Number(oa.total) / 1e7, paymentId: "late_a" }); await settle();
  assert.equal((await orow(a.order.id)).status, "paid_held");
  assert.equal((await vs(lid))[0].stock, 1); assert.equal(await q(lid), 1);
  assert.equal((await movesOf(a.order.id)).at(-1).kind, "late_reserve");
  // 2) cancelled, another buyer takes the last unit, then the first payment completes → oversold
  const b = await orderOk(B2, lid, 1, v.id); assert.ok(!(await act(B2, b.order.id, "cancel")).error);
  await orderOk(B3, lid, 1, v.id);
  assert.equal((await vs(lid))[0].stock, 0);
  const ob = await orow(b.order.id);
  const ev = { purpose: "market", tx: ob.intent_id, amount: Number(ob.total) / 1e7, paymentId: "late_b" };
  H.app.ctx.bus.emit("PI_PAYMENT_COMPLETED", ev); H.app.ctx.bus.emit("PI_PAYMENT_COMPLETED", ev); await settle();
  assert.equal((await orow(b.order.id)).status, "paid_held", "the payment is not cancelled");
  assert.equal((await vs(lid))[0].stock, 0); assert.equal(await q(lid), 0, "never negative"); assert.equal(await st(lid), "sold_out");
  const mb = await movesOf(b.order.id);
  assert.equal(mb.filter((m) => m.kind === "oversold").length, 1); assert.equal(mb.at(-1).variant_id, v.id); assert.match(mb.at(-1).reason, /short 1 of 1/);
  assert.equal((await db().get("SELECT state FROM market_escrow WHERE order_id=$1", [b.order.id])).state, "held", "escrow held as for any paid order");
  assert.equal((await db().all("SELECT id FROM ledger_journals WHERE ref_id=$1", [b.order.id])).length, 1, "one hold journal, nothing extra");
  assert.equal((await notes(S.id, "mkt_oversold")).length, 1);
  const home = await S.req("GET", "/api/market/v6/seller/home");
  assert.equal(home.attention[0].key, "oversold"); assert.equal(home.attention[0].order, b.order.id);
  assert.equal((await S.req("GET", "/api/market/stock/inventory")).oversold[0].order, b.order.id);
  // seller cancels the oversold order → full refund through the existing path; nothing was taken, so nothing goes back
  assert.ok(!(await act(S, b.order.id, "cancel")).error);
  assert.equal((await vs(lid))[0].stock, 0); assert.equal((await db().get("SELECT state FROM market_escrow WHERE order_id=$1", [b.order.id])).state, "refunded");
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});

test("options: PATCH total on a product with options → 409; stale expectedStock → 409 nothing saved; untouched stock keeps the order's take; busy option cannot be deleted", async () => {
  const lid = await listing(S, 1);
  assert.ok(!(await variants(S, lid, [{ attrs: { size: "S" }, stock: 2 }, { attrs: { size: "L" }, stock: 3 }])).error);
  const [s, l] = await vs(lid);
  assert.equal(await q(lid), 5);
  assert.equal((await S.req("PATCH", `/api/market/listings/${lid}`, { quantity: 50 })).status, 409, "G3");
  assert.ok(!(await S.req("PATCH", `/api/market/listings/${lid}`, { quantity: 5, price: 3 })).error, "the same total is accepted (form round trip)");
  assert.equal(await q(lid), 5);
  const o = await orderOk(B1, lid, 1, s.id); // S: 2 → 1
  // the seller's form was opened before the order (S showed 2): saving it unchanged keeps the order's take (G4)
  assert.ok(!(await variants(S, lid, [{ id: s.id, attrs: { size: "S" }, stock: 2, expectedStock: 2 }, { id: l.id, attrs: { size: "L" }, stock: 3, expectedStock: 3 }])).error);
  assert.equal((await vs(lid))[0].stock, 1);
  // changing S from the stale value → 409, nothing saved
  const r = await variants(S, lid, [{ id: s.id, attrs: { size: "S" }, stock: 6, expectedStock: 2 }, { id: l.id, attrs: { size: "L" }, stock: 9, expectedStock: 3 }]);
  assert.equal(r.status, 409); assert.equal(r.code, "stock_changed");
  assert.deepEqual((await vs(lid)).map((x) => x.stock), [1, 3]);
  // from the fresh value → saved, recorded
  assert.ok(!(await variants(S, lid, [{ id: s.id, attrs: { size: "S" }, stock: 6, expectedStock: 1 }, { id: l.id, attrs: { size: "L" }, stock: 3, expectedStock: 3 }])).error);
  assert.equal(await q(lid), 9);
  assert.equal((await moves(lid)).filter((m) => m.kind === "adjust_set" && m.variant_id === s.id).length, 1);
  // G5: S has an unfinished order → cannot be deleted
  const d = await variants(S, lid, [{ id: l.id, attrs: { size: "L" }, stock: 3, expectedStock: 3 }]);
  assert.equal(d.status, 409); assert.equal(d.code, "variant_in_use"); assert.equal((await vs(lid)).length, 2);
  // adjust by option: required variantId, per-option stock
  assert.equal((await adjust(S, lid, { mode: "add", qty: 1 })).status, 409);
  const ad = await adjust(S, lid, { mode: "add", qty: 2, variantId: l.id });
  assert.equal(ad.after, 5); assert.equal(await q(lid), 11);
  // after the order is cancelled (put back to S once), S can be deleted
  assert.ok(!(await act(B1, o.order.id, "cancel")).error);
  assert.equal((await vs(lid))[0].stock, 7);
  assert.ok(!(await variants(S, lid, [{ id: l.id, attrs: { size: "L" }, stock: 5, expectedStock: 5 }])).error);
  assert.equal(await q(lid), 5, "product = Σ remaining options");
});

test("PATCH quantity without options: conditional on expectedQuantity (409 stock_changed), recorded; untouched form keeps the order's take", async () => {
  const lid = await listing(S, 4);
  await orderOk(B1, lid, 1); assert.equal(await q(lid), 3);
  assert.ok(!(await S.req("PATCH", `/api/market/listings/${lid}`, { quantity: 4, expectedQuantity: 4, title: "منتج مخزون بعنوان جديد للاختبار" })).error);
  assert.equal(await q(lid), 3, "unchanged field → the reservation is not overwritten");
  const r = await S.req("PATCH", `/api/market/listings/${lid}`, { quantity: 10, expectedQuantity: 4 });
  assert.equal(r.status, 409); assert.equal(r.code, "stock_changed"); assert.equal(r.current, 3); assert.equal(await q(lid), 3);
  assert.ok(!(await S.req("PATCH", `/api/market/listings/${lid}`, { quantity: 10, expectedQuantity: 3 })).error);
  assert.equal(await q(lid), 10);
  assert.equal((await moves(lid)).at(-1).kind, "adjust_set");
  assert.equal((await S2.req("PATCH", `/api/market/listings/${lid}`, { quantity: 99 })).status, 403);
});

test("bulk: «add» default, options skipped, per-item results; any blocking error or stale expected rolls everything back", async () => {
  const a = await listing(S, 2), b = await listing(S, 0), c = await listing(S, 1), o = await listing(S2, 5);
  assert.ok(!(await variants(S, c, [{ attrs: { size: "S" }, stock: 1 }])).error);
  const bk = (who, body) => { H.app.ctx.rl.w.clear(); return who.req("POST", "/api/market/stock/bulk", { key: key(), ...body }); };
  let r = await bk(S, { mode: "add", qty: 5, items: [{ id: a }, { id: b }, { id: c }] });
  assert.ok(!r.error, r.error);
  assert.deepEqual(r.results.map((x) => [x.id, x.ok, x.before ?? null, x.after ?? null, !!x.skipped]), [[a, true, 2, 7, false], [b, true, 0, 5, false], [c, false, null, null, true]]);
  assert.equal(await st(b), "active", "sold out → active when restocked");
  // another seller's product in the batch → nothing applied
  r = await bk(S, { mode: "add", qty: 1, items: [{ id: a }, { id: o }] });
  assert.equal(r.status, 409); assert.equal(r.code, "bulk_blocked"); assert.equal(await q(a), 7); assert.equal(await q(o), 5);
  // stale expected on one item → whole batch rolled back
  r = await bk(S, { mode: "set", qty: 20, items: [{ id: a, expected: 7 }, { id: b, expected: 4 }] });
  assert.equal(r.status, 409); assert.equal(await q(a), 7); assert.equal(await q(b), 5);
  assert.equal(r.results.find((x) => x.id === b).code, "stock_changed"); assert.equal(r.results.find((x) => x.id === a).code, "rolled_back");
  r = await bk(S, { mode: "set", qty: 20, items: [{ id: a, expected: 7 }, { id: b, expected: 5 }] });
  assert.ok(!r.error, r.error); assert.equal(await q(a), 20); assert.equal(await q(b), 20);
  assert.equal((await bk(S, { mode: "add", qty: -1, items: [{ id: a }] })).status, 422);
  assert.equal((await bk(S, { mode: "add", qty: 1, items: [] })).status, 422);
  // the same key → once
  const k = key();
  await S.req("POST", "/api/market/stock/bulk", { key: k, mode: "add", qty: 1, items: [{ id: a }] });
  const again = await S.req("POST", "/api/market/stock/bulk", { key: k, mode: "add", qty: 1, items: [{ id: a }] });
  assert.equal(again.results[0].duplicate, true); assert.equal(await q(a), 21);
});

test("thresholds: default 3, per product and per option; ONE alert per crossing; home, product list and inventory agree", async () => {
  const lid = await listing(S, 5);
  const alerts = async () => (await notes(S.id, "mkt_low_stock")).filter((x) => x.ref === lid || x.ref_id === lid || JSON.stringify(x).includes(lid)).length;
  await orderOk(B1, lid, 1); assert.equal(await alerts(), 0, "4 > 3");
  await orderOk(B2, lid, 1); assert.equal(await alerts(), 1, "crossed into low at 3");
  await orderOk(B3, lid, 1); assert.equal(await alerts(), 1, "still low → no repeat");
  let inv = await S.req("GET", "/api/market/stock/inventory?filter=low");
  const it = inv.items.find((x) => x.id === lid);
  assert.equal(it.state, "low"); assert.equal(it.lowAt, 3); assert.equal(it.lowAtCustom, false); assert.equal(it.available, 2); assert.equal(it.held, 3);
  let home = await S.req("GET", "/api/market/v6/seller/home");
  assert.ok(home.attention.find((x) => x.key === "low").items.some((x) => x.id === lid) || home.attention.find((x) => x.key === "low").n >= 1);
  const card = (await S.req("GET", "/api/me/market/listings")).items.find((x) => x.id === lid);
  assert.deepEqual(card.stock, { state: "low", lowAt: 3 });
  // back above → state clears; dropping again alerts again (a new crossing)
  await adjust(S, lid, { mode: "add", qty: 4 }); // 6
  assert.equal((await S.req("GET", "/api/market/stock/inventory")).items.find((x) => x.id === lid).state, "in");
  await adjust(S, lid, { mode: "remove", qty: 3, reason: "count" }); // 3
  assert.equal(await alerts(), 2);
  // custom threshold for the product: 1 → no longer low at 3
  const th = (b) => { H.app.ctx.rl.w.clear(); return S.req("PUT", `/api/market/stock/listings/${lid}/threshold`, b); };
  assert.equal((await th({ lowStockAt: -1 })).status, 422); assert.equal((await th({ lowStockAt: 1.5 })).status, 422);
  assert.equal((await S2.req("PUT", `/api/market/stock/listings/${lid}/threshold`, { lowStockAt: 1 })).status, 403);
  let t = await th({ lowStockAt: 1 }); assert.equal(t.item.lowAt, 1); assert.equal(t.item.state, "in");
  home = await S.req("GET", "/api/market/v6/seller/home");
  assert.ok(!(home.attention.find((x) => x.key === "low")?.items || []).some((x) => x.id === lid));
  t = await th({ lowStockAt: null }); assert.equal(t.item.lowAt, 3); assert.equal(t.item.lowAtCustom, false);
  // options: own threshold, falls back to the product's, then 3
  const l2 = await listing(S, 1);
  assert.ok(!(await variants(S, l2, [{ attrs: { size: "S" }, stock: 2 }, { attrs: { size: "M" }, stock: 9 }])).error);
  const [s, m] = await vs(l2);
  inv = await S.req("GET", "/api/market/stock/inventory");
  let i2 = inv.items.find((x) => x.id === l2);
  assert.equal(i2.state, "low"); assert.deepEqual(i2.variants.map((v) => [v.state, v.lowAt]), [["low", 3], ["in", 3]]);
  assert.ok(!(await S.req("PUT", `/api/market/stock/listings/${l2}/threshold`, { lowStockAt: 1, variantId: s.id })).error);
  assert.ok(!(await S.req("PUT", `/api/market/stock/listings/${l2}/threshold`, { lowStockAt: 10 })).error);
  i2 = (await S.req("GET", "/api/market/stock/inventory")).items.find((x) => x.id === l2);
  assert.deepEqual(i2.variants.map((v) => [v.state, v.lowAt, v.lowAtCustom]), [["in", 1, true], ["low", 10, false]], "S uses its own 1, M inherits the product's 10");
  assert.equal(i2.state, "low");
  void m;
});

test("inventory + history: held from pending orders, filters, counts, actor/system, Riyadh note; isolation; new store", async () => {
  const lid = await listing(S, 8);
  const o = await orderOk(B1, lid, 2);
  const inv = await S.req("GET", "/api/market/stock/inventory?filter=in");
  const it = inv.items.find((x) => x.id === lid);
  assert.equal(it.available, 6); assert.equal(it.held, 2); assert.equal(inv.filter, "in"); assert.equal(inv.tz, "Asia/Riyadh"); assert.equal(inv.historyNote, "ephemeral_db");
  assert.ok(inv.items.every((x) => x.state === "in")); assert.ok(inv.counts.all >= inv.counts.low + inv.counts.out + inv.counts.in - 0);
  assert.ok(!(await S2.req("GET", "/api/market/stock/inventory")).items.some((x) => x.id === lid), "another seller never sees it");
  await act(B1, o.order.id, "cancel");
  const h = await S.req("GET", `/api/market/stock/listings/${lid}/moves`);
  assert.deepEqual(h.moves.map((m) => m.kind), ["release", "reserve", "init"]);
  assert.deepEqual(h.moves[0].ref, { type: "order", id: o.order.id }); assert.deepEqual(h.moves[1].actor, { handle: "m54_b1" }); assert.deepEqual(h.moves[2].actor, { self: true });
  assert.equal(h.moves[0].before, 6); assert.equal(h.moves[0].after, 8);
  assert.equal((await S2.req("GET", `/api/market/stock/listings/${lid}/moves`)).status, 403);
  assert.equal((await new H.Client().req("GET", "/api/market/stock/inventory")).status, 401);
  const fresh = await mk("m54_new");
  const nw = await fresh.req("GET", "/api/market/stock/inventory");
  assert.equal(nw.isNew, true); assert.deepEqual(nw.items, []); assert.equal(nw.units, 0);
});

test("one grouped query for held and a constant number of batched queries (no N+1), whatever the number of products", async () => {
  const count = async () => {
    const seen = [], all = db().all.bind(db()), get = db().get.bind(db());
    db().all = (sql, p) => { seen.push(sql); return all(sql, p); };
    db().get = (sql, p) => { seen.push(sql); return get(sql, p); };
    try { assert.ok(!(await S.req("GET", "/api/market/stock/inventory")).error); } finally { db().all = all; db().get = get; }
    return seen;
  };
  const a = await count();
  for (let i = 0; i < 6; i++) await listing(S, 3);
  const b = await count();
  assert.equal(b.filter((s) => /market_order_meta/.test(s) && /SUM\(o\.qty\)/.test(s)).length, 1, "held: one grouped query");
  assert.equal(b.length, a.length, "6 more products, the same number of queries");
});

test("services and digital products have no stock moves and are unaffected; ledger balanced overall", async () => {
  H.app.ctx.rl.w.clear();
  const im = await upload(S);
  const sv = await S.req("POST", "/api/market/listings", { kind: "service", title: "خدمة تصميم شعار للمتجر", description: "خدمة تصميم شعار احترافي خلال أيام", price: 3, category: "services", condition: "na", delivery: "onsite", images: [im.id] });
  assert.ok(!sv.error, sv.error);
  const o = await paidOrder(B1, sv.listing.id, 1);
  assert.equal((await orow(o)).status, "paid_held");
  assert.equal((await moves(sv.listing.id)).length, 0);
  assert.equal((await adjust(S, sv.listing.id, { mode: "add", qty: 1 })).status, 409);
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
  // every move has its quantities filled (no half-written row)
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM market_stock_moves WHERE qty_after IS NULL")).n), 0);
});

test("review: «أعد للمخزون» needs the seller's «received» — a return closed by staff before that is not enough; once only", async () => {
  const a = await makeAdmin();
  const lid = await listing(S, 10);
  const delivered = async (c) => { const oid = await paidOrder(c, lid, 1); assert.ok(!(await act(S, oid, "ship")).error); const k = await act(S, oid, "deliver"); assert.ok(!k.error, k.error); return oid; }; // v2.212 (H2): returns are asked on a delivered order (a completed one takes none)
  const ask = async (c, oid) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", `/api/market/v6/orders/${oid}/return`, { reason: "damaged", details: "وصل المنتج وفيه كسر واضح في العلبة" }); assert.ok(!r.error, r.error); return r.returnRequest.id; };
  const step = async (c, rid, action, extra = {}) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", `/api/market/v6/returns/${rid}`, { action, ...extra }); assert.ok(!r.error, `${action}: ${r.error}`); return r.returnRequest; };
  const close = async (rid) => { H.app.ctx.rl.w.clear(); const r = await a.req("POST", `/api/admin/market/returns/${rid}`, { action: "close", note: "أُغلق من الإدارة" }); assert.ok(!r.error, r.error); assert.equal(r.returnRequest.status, "closed"); };
  const rs = (oid) => { H.app.ctx.rl.w.clear(); return S.req("POST", `/api/market/stock/orders/${oid}/restock`, { inspected: true }); };
  const [o1, o2, o3, o4] = [await delivered(B1), await delivered(B2), await delivered(B3), await delivered(B1)];
  assert.equal(await q(lid), 6);
  // 1) requested → closed by staff: the seller never received anything
  const r1 = await ask(B1, o1); await close(r1);
  assert.equal((await rs(o1)).status, 409, "requested → closed: not eligible");
  // 2) accepted → sent_back → closed by staff: on its way, not received
  const r2 = await ask(B2, o2); await step(S, r2, "accept"); await step(B2, r2, "sent_back", { tracking: "TRK1" }); await close(r2);
  assert.equal((await rs(o2)).status, 409, "sent_back → closed: not eligible");
  // 3) … → received → closed by staff: the seller's «received» is kept as a move, so it stays eligible after the close
  const r3 = await ask(B3, o3); await step(S, r3, "accept"); await step(B3, r3, "sent_back", { tracking: "TRK2" }); await step(S, r3, "received"); await close(r3);
  assert.deepEqual((await movesOf(o3)).map((m) => [m.kind, Number(m.delta), Number(m.qty_before), Number(m.qty_after)]), [["reserve", -1, 8, 7], ["return_received", 0, 6, 6]]);
  // 4) received, not closed yet
  const r4 = await ask(B1, o4); await step(S, r4, "accept"); await step(B1, r4, "sent_back", { tracking: "TRK3" }); await step(S, r4, "received");
  const inv = await S.req("GET", "/api/market/stock/inventory");
  const queued = inv.restock.map((x) => x.order);
  assert.ok(queued.includes(o3) && queued.includes(o4), "received (closed or not) waits for the seller");
  assert.ok(!queued.includes(o1) && !queued.includes(o2), "never received → not offered");
  const x3 = await rs(o3); assert.ok(!x3.error, x3.error); assert.equal(x3.before, 6); assert.equal(x3.after, 7);
  assert.equal((await rs(o3)).status, 409, "twice → refused");
  const x4 = await rs(o4); assert.ok(!x4.error, x4.error); assert.equal(x4.after, 8);
  assert.equal((await rs(o4)).status, 409);
  assert.equal(await q(lid), 8);
  for (const o of [o3, o4]) assert.equal((await movesOf(o)).filter((m) => m.kind === "restock_return").length, 1);
  for (const o of [o1, o2]) assert.equal((await movesOf(o)).filter((m) => m.kind === "restock_return").length, 0);
  // a repeated «received» (the same seller, again) adds no second proof row
  await H.app.ctx.services.marketStock.returnReceived(await orow(o4), S.id);
  assert.equal((await movesOf(o4)).filter((m) => m.kind === "return_received").length, 1);
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
});

test("review: late payment under concurrency — the move records the real quantities before / after, never a stale or default value", async () => {
  const stock = H.app.ctx.services.marketStock;
  const lid = await listing(S, 1);
  assert.ok(!(await variants(S, lid, [{ attrs: { size: "L" }, stock: 3 }])).error);
  const [v] = await vs(lid);
  const cancelled = async (c, qty) => { const r = await orderOk(c, lid, qty, v.id); assert.ok(!(await act(c, r.order.id, "cancel")).error); return orow(r.order.id); };
  const money = async () => db().get("SELECT (SELECT COUNT(*) FROM ledger_entries) AS l, (SELECT COUNT(*) FROM market_escrow) AS e");
  // run lateReserve inside a transaction whose conditional update is preceded by another writer changing the option's stock
  const race = (o, change) => stock.tx(async (t) => {
    let n = 0; const w = Object.create(t);
    w.get = async (sql, p) => { if (/UPDATE market_variants SET stock=stock-/.test(sql)) { const to = change(n++); if (to != null) await t.run("UPDATE market_variants SET stock=$1 WHERE id=$2", [to, v.id]); } return t.get(sql, p); };
    return stock.lateReserve(w, o);
  });
  const m0 = await money();
  // A) wants 2, reads 3, another order leaves 1 before the update → re-reads, takes the 1 left, 1 short
  const oa = await cancelled(B1, 2); assert.equal((await vs(lid))[0].stock, 3);
  const ra = await race(oa, (i) => (i === 0 ? 1 : null));
  assert.deepEqual(ra, { oversold: 1, before: 1, after: 0 });
  let mv = (await movesOf(oa.id)).at(-1);
  assert.deepEqual([mv.kind, Number(mv.delta), Number(mv.qty_before), Number(mv.qty_after), mv.variant_id], ["oversold", -1, 1, 0, v.id]);
  assert.match(mv.reason, /short 1 of 2/);
  assert.equal((await vs(lid))[0].stock, 0); assert.equal(await q(lid), 0, "listing total follows its option");
  // B) wants 1, reads 2, the stock drops to 0 first → takes nothing; before = after = 0 (the real value, not the 2 it first read)
  await H.app.ctx.services.marketStock.apply(db(), { listing: await db().get("SELECT * FROM market_listings WHERE id=$1", [lid]), variant: (await vs(lid))[0], kind: "adjust_add", delta: 2, reason: "new_stock", ikey: "m54-review-add-" + Date.now() });
  const ob = await cancelled(B2, 1); assert.equal((await vs(lid))[0].stock, 2);
  const rb = await race(ob, (i) => (i === 0 ? 0 : null));
  assert.deepEqual(rb, { oversold: 1, before: 0, after: 0 });
  mv = (await movesOf(ob.id)).at(-1);
  assert.deepEqual([mv.kind, Number(mv.delta), Number(mv.qty_before), Number(mv.qty_after)], ["oversold", 0, 0, 0]);
  // C) the stock keeps changing on every try → after 5 tries nothing is taken; the move records what is there now
  await H.app.ctx.services.marketStock.apply(db(), { listing: await db().get("SELECT * FROM market_listings WHERE id=$1", [lid]), variant: (await vs(lid))[0], kind: "adjust_add", delta: 4, reason: "new_stock", ikey: "m54-review-add2-" + Date.now() });
  const oc = await cancelled(B3, 1); assert.equal((await vs(lid))[0].stock, 4);
  const rc = await race(oc, (i) => 9 - i); // 9, 8, 7, 6, 5 — always different from what was just read
  assert.equal(rc.oversold, 1); assert.equal(rc.before, rc.after);
  mv = (await movesOf(oc.id)).at(-1);
  assert.equal(Number(mv.qty_before), (await vs(lid))[0].stock, "the recorded value is the real stock");
  assert.equal(Number(mv.delta), 0);
  // repeated callback: nothing changes, no second move
  assert.deepEqual(await race(oa, () => null), { dup: true });
  assert.equal((await movesOf(oa.id)).filter((m) => ["late_reserve", "oversold"].includes(m.kind)).length, 1);
  // money: lateReserve itself never writes the ledger or the escrow
  assert.deepEqual(await money(), m0);
  assert.ok(Number((await vs(lid))[0].stock) >= 0);
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM market_stock_moves WHERE qty_after IS NULL")).n), 0);
});

test("review: «received» and its proof move are one transaction — a failed move rolls the status back; retry; once; race with a staff close", async () => {
  const a = await makeAdmin();
  const lid = await listing(S, 20);
  const delivered = async (c) => { const oid = await paidOrder(c, lid, 1); assert.ok(!(await act(S, oid, "ship")).error); assert.ok(!(await act(S, oid, "deliver")).error); return oid; }; // v2.212 (H2): delivered, not completed
  const ask = async (c, oid) => { H.app.ctx.rl.w.clear(); const r = await c.req("POST", `/api/market/v6/orders/${oid}/return`, { reason: "damaged", details: "وصل المنتج وفيه كسر واضح في العلبة" }); assert.ok(!r.error, r.error); return r.returnRequest.id; };
  const step = async (c, rid, action, extra = {}) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/v6/returns/${rid}`, { action, ...extra }); };
  const ok = async (c, rid, action, extra) => { const r = await step(c, rid, action, extra); assert.ok(!r.error, `${action}: ${r.error}`); return r; };
  const close = (rid) => { H.app.ctx.rl.w.clear(); return a.req("POST", `/api/admin/market/returns/${rid}`, { action: "close", note: "أُغلق من الإدارة" }); };
  const rs = (oid) => { H.app.ctx.rl.w.clear(); return S.req("POST", `/api/market/stock/orders/${oid}/restock`, { inspected: true }); };
  const status = async (rid) => (await db().get("SELECT status FROM market_returns WHERE id=$1", [rid])).status;
  const proofs = async (oid) => (await movesOf(oid)).filter((m) => m.kind === "return_received").length;
  const sentBack = async (c) => { const oid = await delivered(c); const rid = await ask(c, oid); await ok(S, rid, "accept"); await ok(c, rid, "sent_back", { tracking: "TRK" }); return { oid, rid }; };

  // 1) the proof move cannot be written (a real database refusal) → the request fails and «received» is rolled back
  const x = await sentBack(B1);
  await db().run("CREATE TRIGGER m54_no_proof BEFORE INSERT ON market_stock_moves WHEN NEW.kind = 'return_received' BEGIN SELECT RAISE(ABORT, 'proof refused'); END");
  const bad = await step(S, x.rid, "received");
  await db().run("DROP TRIGGER m54_no_proof");
  assert.ok(bad.error && bad.status >= 400, "the confirmation fails");
  assert.equal(await status(x.rid), "sent_back", "status rolled back: no «received» without its proof");
  assert.equal(await proofs(x.oid), 0);
  assert.equal((await rs(x.oid)).status, 409, "nothing to restock from");
  // 2) retry after the failure → saved with its proof
  await ok(S, x.rid, "received");
  assert.equal(await status(x.rid), "received"); assert.equal(await proofs(x.oid), 1);
  const pm = (await movesOf(x.oid)).find((m) => m.kind === "return_received");
  assert.deepEqual([Number(pm.delta), Number(pm.qty_before), Number(pm.qty_after), pm.actor_id], [0, Number(pm.qty_after), await q(lid), S.id]);
  // 3) confirming again: refused by state, and the proof itself is idempotent (same ikey) → still one move
  assert.equal((await step(S, x.rid, "received")).status, 409);
  assert.deepEqual(await H.app.ctx.services.marketStock.returnReceived(await orow(x.oid), S.id), { dup: true }, "a repeated proof request adds nothing");
  assert.equal(await proofs(x.oid), 1);
  // received → closed stays eligible, once
  assert.ok(!(await close(x.rid)).error);
  const r1 = await rs(x.oid); assert.ok(!r1.error, r1.error); assert.equal((await rs(x.oid)).status, 409);

  // 4) early close: staff closes while the item is on its way → the seller's later «received» is refused, no proof, no restock
  const y = await sentBack(B2);
  assert.ok(!(await close(y.rid)).error);
  assert.equal((await step(S, y.rid, "received")).status, 409);
  assert.equal(await proofs(y.oid), 0); assert.equal((await rs(y.oid)).status, 409, "early close: not eligible");

  // 5) forced interleaving A: the staff close lands AFTER the seller's request read «sent_back» and BEFORE its write
  //    → the seller's conditional update finds nothing, its transaction rolls back: closed, no proof, no restock
  const stock = H.app.ctx.services.marketStock, realTx = stock.tx;
  const za = await sentBack(B3);
  let fired = false;
  stock.tx = async (fn) => { if (!fired) { fired = true; const c = await close(za.rid); assert.ok(!c.error, c.error); } return realTx(fn); };
  try { assert.equal((await step(S, za.rid, "received")).status, 409); } finally { stock.tx = realTx; }
  assert.ok(fired);
  assert.equal(await status(za.rid), "closed"); assert.equal(await proofs(za.oid), 0); assert.equal((await rs(za.oid)).status, 409);
  // forced interleaving B: the seller's «received» (with its proof) lands after the staff request read «sent_back» and before its write
  //    → the staff conditional update finds nothing: 409; the return stays received with its proof, then a fresh close keeps it eligible
  const zb = await sentBack(B1);
  //    (v2.212: the staff write and its order-history event are one transaction, so the seller's step is injected just before that
  //    transaction opens — still after the staff request read «sent_back» and before its conditional write; a single sqlite connection
  //    cannot interleave inside an open transaction)
  const D = db(), realDbTx = D.tx; let armed = true;
  D.tx = async function (fn) { if (armed) { armed = false; const sv = await step(S, zb.rid, "received"); assert.ok(!sv.error, sv.error); } return realDbTx.call(this, fn); };
  let staffLate;
  try { staffLate = await close(zb.rid); } finally { D.tx = realDbTx; }
  assert.equal(armed, false); assert.equal(staffLate.status, 409);
  assert.equal(await status(zb.rid), "received"); assert.equal(await proofs(zb.oid), 1);
  assert.ok(!(await close(zb.rid)).error);
  const rb = await rs(zb.oid); assert.ok(!rb.error, rb.error); assert.equal((await rs(zb.oid)).status, 409);
  // 6) real concurrency, repeated: whatever the order, the result is consistent — proof ⇔ «received» was saved ⇔ restock allowed
  let sellerWon = 0, staffWon = 0;
  for (const c of [B1, B2, B3, B1, B2, B3]) {
    const z = await sentBack(c);
    H.app.ctx.rl.w.clear();
    const [sv, ad] = await Promise.all([S.req("POST", `/api/market/v6/returns/${z.rid}`, { action: "received" }), a.req("POST", `/api/admin/market/returns/${z.rid}`, { action: "close", note: "x" })]);
    for (const r of [sv, ad]) if (r.error) assert.equal(r.status, 409);
    const st = await status(z.rid), pr = await proofs(z.oid);
    if (!sv.error) {
      sellerWon++;
      assert.equal(pr, 1, "«received» saved ⇒ its proof exists");
      assert.ok(st === "received" || st === "closed");
      if (st === "received") assert.ok(!(await close(z.rid)).error);
      const rr = await rs(z.oid); assert.ok(!rr.error, "received (then closed): eligible"); assert.equal((await rs(z.oid)).status, 409);
    } else {
      staffWon++;
      assert.equal(st, "closed"); assert.equal(pr, 0, "closed before «received»: no proof");
      assert.equal((await rs(z.oid)).status, 409, "closed before «received»: not eligible");
    }
  }
  assert.equal(sellerWon + staffWon, 6);
  assert.ok(await ledgerBalanced()); assert.ok(await journalsBalanced());
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM market_stock_moves WHERE qty_after IS NULL")).n), 0);
});
