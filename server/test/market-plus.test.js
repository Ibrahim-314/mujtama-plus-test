/* v2.197 «السوق بلس»: saves + price-drop alerts, store follow + new-listing alerts, saved searches, offers (counter, accept → the order is created at the agreed price), public questions, store profile + quick replies, timed sale (struck price, restore), trusted badge, weekly report, shopping assistant without AI, tracking, seller rates buyer, city filter, admin demo seed/clear, migration 104 down/up. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const KEY = "sk_test_market_456";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map();
let seq = 0;
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
const pay = (o) => { const p = { identifier: "mpay_" + (++seq), user_uid: o.uid, amount: o.amount, memo: o.memo || "m", metadata: o.metadata || {}, direction: "user_to_app", network: "Pi Testnet", created_at: new Date().toISOString(), status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null }; payments.set(p.identifier, p); return p; };
async function fakeFetch(url, o = {}) {
  if (new URL(url).pathname === "/pi/auth/v1/login") {
    const m = /^at-secret-([^-]+)-(.+)$/.exec(String(JSON.parse(o.body || "{}").accessToken || ""));
    return m ? res(200, { sessionToken: "st-" + m[1], user: { uid: "uid_" + m[1], username: m[2] } }) : res(401, {});
  }
  const path = new URL(url).pathname, auth = o.headers?.Authorization || "";
  if (auth !== "Key " + KEY) return res(401, {});
  const mm = /^\/v2\/payments\/([^/]+)(?:\/(approve|complete|cancel))?$/.exec(path);
  const p = mm && payments.get(decodeURIComponent(mm[1]));
  if (!p) return res(404, {});
  const body = o.body ? JSON.parse(o.body) : {};
  if (mm[2] === "approve") p.status.developer_approved = true;
  if (mm[2] === "complete") { if (!p.transaction || p.transaction.txid !== body.txid) return res(400, {}); p.status.developer_completed = true; }
  if (mm[2] === "cancel") p.status.cancelled = true;
  return res(200, JSON.parse(JSON.stringify(p)));
}
const PI_ENV = { PI_ENABLED: "1", PI_API_KEY: KEY, PI_API_URL: "https://pi.stub", PI_MAX_AMOUNT: "1000" };
const DAY = 864e5;
const offset = 0;
const now = () => new Date(Date.now() + offset);

let H, admin, sara, omar, lina;
const db = () => H.app.ctx.db;
const market = () => H.app.ctx.services.market;
const L = {}; // listing ids
const O = {}; // order ids
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const linkPi = async (c) => { const r = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(c.handle.replace(/_/g, ""), c.handle), link: true }); assert.equal(r.status, 200, r.error); c.uid = "uid_" + c.handle.replace(/_/g, ""); };
const settle = async () => { await H.app.ctx.services.paid.settle(); await market().settle(); };
async function payIntent(c, intent) {
  const p = pay({ uid: c.uid, amount: intent.amount, metadata: intent.metadata });
  const a = await c.req("POST", "/api/pi/payments/approve", { paymentId: p.identifier }); assert.equal(a.status, 200, a.error);
  p.transaction = { txid: "tx_" + p.identifier, verified: true }; p.status.transaction_verified = true;
  const d = await c.req("POST", "/api/pi/payments/complete", { paymentId: p.identifier, txid: "tx_" + p.identifier }); assert.equal(d.status, 200, d.error);
  await settle();
  return p;
}
const check = async () => { const r = await admin.req("GET", "/api/admin/ledger/check"); assert.equal(r.status, 200); assert.equal(r.balanced, true, JSON.stringify(r.imbalances)); return r; };
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
async function upload(c) {
  H.app.ctx.rl.w.clear();
  const r = await fetch(H.base + "/api/media", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "image/png", Cookie: c.cookie }, body: PNG });
  const j = await r.json(); assert.equal(r.status, 200, j.error); return j.media;
}
const base = (imgs, extra = {}) => ({ kind: "product", title: "هاتف ذكي مستعمل بحالة ممتازة", description: "هاتف نظيف مع الشاحن الأصلي والعلبة", price: 12.5, category: "electronics", condition: "used", quantity: 2, images: imgs, location: "جدة", delivery: "shipping", ...extra });
const order = async (c, lid, qty = 1) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/listings/${lid}/order`, { qty }); };
const notes = async (uid, kind) => db().all("SELECT * FROM notifications WHERE user_id=$1 AND kind=$2", [uid, kind]);


test.before(async () => {
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, marketOpts: { env: { MARKET_FEE_PCT: "10", MARKET_AUTO_RELEASE_DAYS: "7" }, now, jobs: false } });
  H.Client.prototype.req = async function (method, path, body, headers = {}) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", "User-Agent": this.ua, Cookie: this.cookie, Origin: H.base, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    return { ...j, body: j, text, status: r.status, headers: r.headers };
  };
  admin = await mk("mp_admin"); sara = await mk("mp_sara"); omar = await mk("mp_omar"); lina = await mk("mp_lina");
  for (const c of [omar, lina]) await linkPi(c);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());
const tick = () => new Promise((r) => setTimeout(r, 60));
const ok = (r, m) => { assert.equal(r.status, 200, (m || "") + " " + r.status + " " + r.error); return r; };

test("migration 104: down/up reversible and additive", async () => {
  const mig = require("../lib/migrations");
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '104_market_plus' ORDER BY id")).map(r => r.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "104_market_plus"]);
  await assert.rejects(() => db().get("SELECT 1 FROM market_offers"));
  assert.deepEqual(await mig.up(db()), ["104_market_plus", ...later]);
  const s = require("../scripts/verify-migrations").staticCheck();
  assert.equal(s.ok, true, s.problems.join("\n"));
});

test("saves, follow, saved search, price drop, back in stock, city filter", async () => {
  const img = await upload(sara);
  L.phone = ok(await sara.req("POST", "/api/market/listings", base([img.id]))).listing.id;
  assert.equal(ok(await omar.req("POST", `/api/market/plus/saves/${L.phone}`)).saved, true);
  assert.equal(ok(await omar.req("GET", "/api/market/plus/saves")).items.length, 1);
  assert.equal(ok(await omar.req("POST", `/api/market/plus/follow/${sara.id}`)).following, true);
  assert.equal((await sara.req("POST", `/api/market/plus/follow/${sara.id}`)).status, 400);
  ok(await lina.req("POST", "/api/market/plus/searches", { q: "ساعة", max: 50, city: "جدة" }));
  assert.equal((await lina.req("POST", "/api/market/plus/searches", {})).status, 400);
  // new listing → follower + saved search alerts
  const img2 = await upload(sara);
  L.watch = ok(await sara.req("POST", "/api/market/listings", base([img2.id], { title: "ساعة يد كلاسيكية أصلية", description: "ساعة نظيفة جداً مع العلبة", price: 20, category: "fashion" }))).listing.id;
  await tick();
  assert.equal((await notes(omar.id, "mkt_store_new")).length, 1);
  assert.equal((await notes(lina.id, "mkt_search_hit")).length, 1);
  // price drop → saver alerted once
  ok(await sara.req("PATCH", `/api/market/listings/${L.phone}`, { price: 10 }));
  await tick();
  assert.equal((await notes(omar.id, "mkt_price_drop")).length, 1);
  assert.equal(ok(await omar.req("GET", "/api/market/plus/saves")).items[0].savedPrice, 10);
  // sold out → back in stock
  ok(await sara.req("PATCH", `/api/market/listings/${L.phone}`, { quantity: 0 }));
  ok(await sara.req("PATCH", `/api/market/listings/${L.phone}`, { quantity: 3 }));
  await tick();
  assert.equal((await notes(omar.id, "mkt_back_in_stock")).length, 1);
  // city filter
  assert.ok(ok(await omar.req("GET", "/api/market/listings?city=" + encodeURIComponent("جدة"))).items.length >= 2);
  assert.equal(ok(await omar.req("GET", "/api/market/listings?city=" + encodeURIComponent("أبها"))).items.length, 0);
  // extras
  const x = ok(await omar.req("GET", `/api/market/plus/listing/${L.phone}`));
  assert.equal(x.saved, true); assert.equal(x.following, true); assert.ok(Array.isArray(x.similar)); assert.equal(x.mine, false);
  const notifL = require("../lib/notify-lib");
  if (notifL.hrefFor) assert.equal(notifL.hrefFor({ kind: "mkt_price_drop", ref: "ml_x" }), "/#/market/item/ml_x");
});

test("offers: counter → accept → the order uses the agreed price; questions", async () => {
  assert.equal((await omar.req("POST", "/api/market/plus/offers", { listingId: L.phone, price: 11 })).code, "offer_high");
  assert.equal((await omar.req("POST", "/api/market/plus/offers", { listingId: L.phone, price: 1 })).code, "offer_low");
  assert.equal((await sara.req("POST", "/api/market/plus/offers", { listingId: L.phone, price: 8 })).code, "own_listing");
  const of = ok(await omar.req("POST", "/api/market/plus/offers", { listingId: L.phone, price: 7 })).offer;
  assert.equal((await omar.req("POST", "/api/market/plus/offers", { listingId: L.phone, price: 7.5 })).code, "offer_open");
  assert.equal((await notes(sara.id, "mkt_offer_new")).length, 1);
  assert.equal(ok(await sara.req("GET", "/api/market/plus/offers?role=seller")).items.length, 1);
  assert.equal((await omar.req("POST", `/api/market/plus/offers/${of.id}`, { action: "accept" })).status, 409, "buyer cannot accept own pending offer");
  assert.equal(ok(await sara.req("POST", `/api/market/plus/offers/${of.id}`, { action: "counter", price: 8.5 })).offer.status, "countered");
  const acc = ok(await omar.req("POST", `/api/market/plus/offers/${of.id}`, { action: "accept" })).offer;
  assert.equal(acc.status, "accepted"); assert.equal(acc.price, 8.5); assert.ok(acc.expiresAt);
  const r = await order(omar, L.phone, 1); ok(r);
  assert.equal(r.order.total, 8.5, "agreed price");
  await tick();
  assert.equal((await db().get("SELECT status FROM market_offers WHERE id=$1", [of.id])).status, "used");
  const r2 = await order(omar, L.phone, 1); ok(r2); assert.equal(r2.order.total, 10, "offer used once");
  // questions
  assert.equal((await omar.req("POST", "/api/market/plus/questions", { listingId: L.phone, text: "كلمني واتساب 0555555555" })).code, "no_contact");
  const q = ok(await omar.req("POST", "/api/market/plus/questions", { listingId: L.phone, text: "هل فيه ضمان؟" })).question;
  ok(await sara.req("POST", `/api/market/plus/questions/${q.id}/answer`, { text: "ضمان شهر" }));
  assert.equal((await lina.req("POST", `/api/market/plus/questions/${q.id}/answer`, { text: "x" })).status, 404);
  const x = ok(await lina.req("GET", `/api/market/plus/listing/${L.phone}`));
  assert.equal(x.questions[0].answer, "ضمان شهر");
  assert.equal((await notes(omar.id, "mkt_question_answer")).length, 1);
  O.a = r.order.id;
});

test("store, sale (struck price, restore), weekly, assistant, tracking, rate buyer", async () => {
  ok(await sara.req("PUT", "/api/market/plus/store", { tagline: "أفضل الأجهزة", about: "متجر سارة", accent: "teal", replies: ["أهلاً، المنتج متوفر", "الشحن خلال يومين"] }));
  const st = ok(await omar.req("GET", "/api/market/plus/store/mp_sara")).store;
  assert.equal(st.tagline, "أفضل الأجهزة"); assert.equal(st.following, true); assert.equal(st.followers, 1);
  assert.equal(ok(await sara.req("GET", "/api/market/plus/store/me")).store.replies.length, 2);
  // sale
  assert.equal((await sara.req("POST", "/api/market/plus/sale", { listingId: L.watch, percent: 90, hours: 24 })).status, 400);
  const s = ok(await sara.req("POST", "/api/market/plus/sale", { listingId: L.watch, percent: 25, hours: 24, notifyFollowers: true })).sale;
  assert.equal(s.price, 15); assert.equal(s.wasPrice, 20); assert.equal(s.told, 1);
  const card = ok(await lina.req("GET", "/api/market/listings")).items.find((c) => c.id === L.watch);
  assert.equal(card.wasPrice, 20); assert.equal(card.price, 15);
  await db().run("UPDATE market_sales SET ends_at=$1 WHERE listing_id=$2", [new Date(Date.now() - 1000).toISOString(), L.watch]);
  await H.app.ctx.services.marketPlus.sweepSales(true);
  assert.equal(Number((await db().get("SELECT price FROM market_listings WHERE id=$1", [L.watch])).price), 20 * 1e7, "restored");
  // assistant without AI → keyword match
  const as = ok(await lina.req("POST", "/api/market/plus/assist", { need: "ساعة يد", budget: 30 }));
  assert.equal(as.ai, false); assert.ok(as.picks.some((p) => p.listing.id === L.watch));
  // pay, ship with tracking, confirm, rate buyer
  const ord = ok(await omar.req("GET", "/api/market/orders/" + O.a)).order;
  await payIntent(omar, ord.intent);
  const tr = ok(await sara.req("POST", `/api/market/plus/orders/${O.a}/tracking`, { carrier: "aramex", number: "1234567890" })).tracking;
  assert.match(tr.url, /aramex\.com/);
  assert.equal((await omar.req("POST", `/api/market/plus/orders/${O.a}/tracking`, { carrier: "aramex", number: "1234567890" })).status, 403);
  ok(await sara.req("POST", `/api/market/orders/${O.a}/ship`, {}));
  assert.equal(ok(await omar.req("GET", `/api/market/plus/orders/${O.a}`)).tracking.number, "1234567890");
  assert.equal((await sara.req("POST", `/api/market/plus/orders/${O.a}/rate-buyer`, { rating: 5 })).status, 409, "only after completion");
  ok(await omar.req("POST", `/api/market/orders/${O.a}/confirm`, {}));
  const rb = ok(await sara.req("POST", `/api/market/plus/orders/${O.a}/rate-buyer`, { rating: 5, text: "مشتري محترم" }));
  assert.equal(rb.buyerRating.count, 1); assert.equal(rb.buyerRating.avg, 5);
  assert.equal((await sara.req("POST", `/api/market/plus/orders/${O.a}/rate-buyer`, { rating: 4 })).status, 409);
  const w = ok(await sara.req("GET", "/api/market/plus/weekly"));
  assert.ok(w.week.orders >= 1); assert.ok(Array.isArray(w.tips) && w.tips.length >= 1); assert.equal(w.followers, 1);
  await check();
});

test("admin demo seed and clear", async () => {
  assert.equal((await sara.req("POST", "/api/admin/market/demo", { action: "seed" })).status, 403);
  const s = ok(await admin.req("POST", "/api/admin/market/demo", { action: "seed" }));
  assert.equal(s.listings, 10); assert.equal(s.orders, 13);
  const grid = ok(await admin.req("GET", "/api/market/listings")).items;
  const y = grid.find((c) => c.seller?.handle === "demo_yousef");
  assert.ok(y && y.seller.trusted, "trusted demo seller"); assert.ok(y.cover?.url?.startsWith("/demo/market/"));
  assert.ok(grid.some((c) => c.wasPrice), "a demo sale");
  assert.equal(ok(await admin.req("GET", "/api/me/market/orders?role=buyer")).orders?.length ?? ok(await admin.req("GET", "/api/me/market/orders?role=buyer")).items.length, 3);
  assert.equal(ok(await admin.req("GET", "/api/market/plus/offers?role=seller")).items.length, 1);
  assert.ok(ok(await admin.req("GET", "/api/market/plus/weekly")).unanswered >= 1);
  ok(await admin.req("POST", "/api/admin/market/demo", { action: "seed" }), "re-seed is idempotent");
  const c = ok(await admin.req("POST", "/api/admin/market/demo", { action: "clear" }));
  assert.equal(c.removed.listings, 10);
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM users WHERE id LIKE 'dm_%'")).n), 0);
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM market_orders WHERE id LIKE 'mo_dm_%'")).n), 0);
});

test("assistant keyword match ignores bare «ال» and short fragments", async () => {
  const img = await upload(sara);
  ok(await sara.req("POST", "/api/market/listings", base([img.id], { title: "عطر عود فاخر أصلي", description: "عطر بثبات عالٍ", price: 9, category: "fashion" })));
  const r = ok(await lina.req("POST", "/api/market/plus/assist", { need: "عطر عود" }));
  assert.ok(r.picks.length >= 1);
  assert.ok(r.picks.every((p) => /عطر|عود/.test(p.listing.title)), r.picks.map((p) => p.listing.title).join(" | "));
});
