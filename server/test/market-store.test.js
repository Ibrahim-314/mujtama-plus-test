/* v2.198 «متجري العالمي»: migration 105, store design save + strict validation, public storefront payload + visits, AI designer / edit / content fallbacks (no provider), store score, visitor assistant fallback, coupons validated at order creation, vacation mode. */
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
  admin = await mk("ms_admin"); sara = await mk("ms_sara"); omar = await mk("ms_omar"); lina = await mk("ms_lina");
  for (const c of [omar, lina]) await linkPi(c);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());
const ok = (r, m) => { assert.equal(r.status, 200, (m || "") + " " + r.status + " " + r.error); return r; };

test("migration 105: down/up reversible and additive", async () => {
  const mig = require("../lib/migrations");
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '105_market_store' ORDER BY id")).map(r => r.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "105_market_store"]);
  await assert.rejects(() => db().get("SELECT 1 FROM market_store_design"));
  assert.deepEqual(await mig.up(db()), ["105_market_store", ...later]);
  const s = require("../scripts/verify-migrations").staticCheck();
  assert.equal(s.ok, true, s.problems.join("\n"));
});

test("design: save, strict validation, own listings / images only, accent + tagline", async () => {
  const img = await upload(sara), img2 = await upload(sara), other = await upload(omar);
  L.a = ok(await sara.req("POST", "/api/market/listings", base([img.id, img2.id], { description: "سماعة رأس لاسلكية بعزل ضوضاء فعّال وبطارية تدوم 30 ساعة مع العلبة والشاحن الأصلي وضمان" }))).listing.id;
  L.b = ok(await sara.req("POST", "/api/market/listings", base([img.id], { title: "عطر عود فاخر", category: "fashion", price: 20 }))).listing.id;
  L.o = ok(await omar.req("POST", "/api/market/listings", base([other.id], { title: "كتاب قديم", category: "books" }))).listing.id;
  const e0 = ok(await sara.req("GET", "/api/market/store/design"));
  assert.equal(e0.design.theme, "elegant"); assert.equal(e0.design.sections.length, 8); assert.equal(e0.listings.length, 2);
  const r = ok(await sara.req("PUT", "/api/market/store/design", { tagline: "إلكترونيات وعطور", accent: "teal", design: { theme: "tech", banner: img.id, bannerText: "أصلي بضمان", announce: "شحن مجاني",
    sections: [{ id: "offers", on: true }, { id: "products", on: true }, { id: "faq", on: false }], featured: [L.a, L.o, "nope"], collections: [{ title: "الأفضل", ids: [L.a, L.b, L.o] }, { title: "", ids: [L.a] }],
    faq: [{ q: "كم الشحن؟", a: "يومين" }, { q: "بدون جواب", a: "" }], policies: { shipping: "خلال يومين", returns: "3 أيام" }, hours: "10-11", coupons: [{ code: "welcome10", percent: 10 }], ignored: 1 } }));
  const d = r.design;
  assert.equal(d.theme, "tech"); assert.equal(d.sections[0].id, "offers"); assert.equal(d.sections.length, 8);
  assert.equal(d.sections.find((x) => x.id === "faq").on, false); assert.equal(d.sections.find((x) => x.id === "about").on, false);
  assert.deepEqual(d.featured, [L.a]); assert.deepEqual(d.collections, [{ title: "الأفضل", ids: [L.a, L.b] }]);
  assert.equal(d.faq.length, 1); assert.equal(d.coupons[0].code, "WELCOME10"); assert.ok(d.bannerUrl); assert.equal(d.ignored, undefined);
  assert.equal(r.store.accent, "teal"); assert.equal(r.store.tagline, "إلكترونيات وعطور");
  for (const bad of [{ theme: "neon" }, { sections: [{ id: "x" }] }, { banner: other.id }, { coupons: [{ code: "A", percent: 10 }] }, { coupons: [{ code: "ABC", percent: 90 }] },
    { coupons: [{ code: "ABC", percent: 10 }, { code: "abc", percent: 20 }] }, { featured: Array(9).fill(L.a) }, { faq: Array(11).fill({ q: "a", a: "b" }) }, { announce: "x".repeat(30000) }])
    assert.equal((await sara.req("PUT", "/api/market/store/design", { design: bad })).status, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await sara.req("PUT", "/api/market/store/design", { accent: "neon", design: {} })).status, 400);
  // partial update keeps the rest
  const r2 = ok(await sara.req("PUT", "/api/market/store/design", { design: { announce: "عرض جديد" } }));
  assert.equal(r2.design.theme, "tech"); assert.equal(r2.design.announce, "عرض جديد"); assert.equal(r2.design.coupons.length, 1);
  assert.equal((await new H.Client().req("GET", "/api/market/store/design")).status, 401);
});

test("public storefront payload + visits counted (not the owner's)", async () => {
  const anon = new H.Client();
  const f = ok(await anon.req("GET", "/api/market/store/front/ms_sara"));
  const s = f.store;
  assert.equal(s.theme, "tech"); assert.equal(s.accent, "teal"); assert.equal(s.seller.handle, "ms_sara"); assert.equal(s.mine, false);
  assert.equal(f.listings.length, 2); assert.deepEqual(s.featured, [L.a]); assert.equal(s.collections[0].ids.length, 2);
  assert.equal(s.coupons[0].code, "WELCOME10"); assert.equal(s.vacation.on, false); assert.ok(Array.isArray(s.badges)); assert.ok(s.rating);
  assert.ok(s.categories.length >= 2); assert.ok(s.link.includes("/#/market/seller/ms_sara"));
  ok(await omar.req("GET", "/api/market/store/front/ms_sara"));
  assert.equal(ok(await sara.req("GET", "/api/market/store/front/ms_sara")).store.mine, true);
  const st = ok(await sara.req("GET", "/api/market/store/stats"));
  assert.equal(st.views.today, 2); assert.equal(st.daily.length, 14); assert.ok(st.topViewed.length >= 1);
  assert.equal((await anon.req("GET", "/api/market/store/front/nobody_here")).status, 404);
});

test("AI designer without a provider: rule-based proposals, edit by command, content", async () => {
  const p = ok(await sara.req("POST", "/api/market/store/ai/design", { what: "عطور وعود فاخرة", audience: "الرجال" }));
  assert.equal(p.ai, false); assert.equal(p.proposals.length, 3);
  assert.equal(p.proposals[0].theme, "elegant");
  assert.equal(new Set(p.proposals.map((x) => x.theme)).size, 3);
  for (const x of p.proposals) { assert.ok(x.tagline && x.about && x.bannerText); assert.equal(x.sections.length, 8); }
  assert.equal(ok(await omar.req("POST", "/api/market/store/ai/design", { what: "جوالات وسماعات" })).proposals[0].theme, "tech");
  assert.equal((await lina.req("POST", "/api/market/store/ai/design", { what: "" })).status, 400);
  const e = ok(await sara.req("POST", "/api/market/store/ai/edit", { command: "خلّ المتجر أفخم وقدّم العروض" }));
  assert.equal(e.patch.theme, "elegant"); assert.equal(e.patch.sections[0].id, "offers"); assert.ok(e.summary.length >= 2);
  const h = ok(await sara.req("POST", "/api/market/store/ai/edit", { command: "أخفِ التقييمات" }));
  assert.equal(h.patch.sections.find((x) => x.id === "reviews").on, false);
  assert.ok(ok(await sara.req("POST", "/api/market/store/ai/edit", { command: "مرحبا" })).note);
  // applying the patch goes through the normal validated save
  ok(await sara.req("PUT", "/api/market/store/design", { accent: e.patch.accent, design: { theme: e.patch.theme, sections: e.patch.sections } }));
  assert.equal(ok(await sara.req("GET", "/api/market/store/design")).design.sections[0].id, "offers");
  assert.ok(ok(await sara.req("POST", "/api/market/store/ai/content", { kind: "faq" })).faq.length >= 3);
  assert.ok(ok(await sara.req("POST", "/api/market/store/ai/content", { kind: "policies" })).policies.returns);
  const c = ok(await sara.req("POST", "/api/market/store/ai/content", { kind: "collections" }));
  assert.ok(c.collections.length >= 1); assert.ok(c.collections.every((x) => x.ids.every((i) => [L.a, L.b].includes(i))));
  assert.ok(ok(await sara.req("POST", "/api/market/store/ai/content", { kind: "seasonal", occasion: "ramadan" })).seasonal.bannerText.includes("رمضان"));
  assert.equal((await sara.req("POST", "/api/market/store/ai/content", { kind: "poem" })).status, 400);
});

test("store score: rule-based with clear fixes", async () => {
  const s = ok(await lina.req("GET", "/api/market/store/score"));
  assert.ok(s.score < 30, String(s.score)); assert.ok(s.fixes.some((f) => f.key === "listings")); assert.ok(s.fixes.some((f) => f.key === "tagline"));
  const t = ok(await sara.req("GET", "/api/market/store/score"));
  assert.ok(t.score > s.score); assert.ok(t.score <= 100);
  assert.ok(t.fixes.some((f) => f.key === "photos" && f.text.includes("عطر"))); // one photo only
  assert.ok(t.fixes.some((f) => f.key === "descriptions"));
  assert.ok(!t.fixes.some((f) => f.key === "tagline"));
});

test("visitor assistant (no provider): FAQ / policy answer + matching listings", async () => {
  const anon = new H.Client();
  const a = ok(await anon.req("POST", "/api/market/store/ask/ms_sara", { q: "كم مدة الشحن؟" }));
  assert.equal(a.answer, "خلال يومين"); assert.equal(a.ai, false);
  const b = ok(await omar.req("POST", "/api/market/store/ask/ms_sara", { q: "عندك عطر عود؟" }));
  assert.equal(b.listings[0].id, L.b);
  assert.equal((await anon.req("POST", "/api/market/store/ask/ms_sara", { q: "" })).status, 400);
});

test("coupon validated at order creation; vacation mode blocks new orders", async () => {
  await linkPi(sara);
  const info = ok(await omar.req("GET", `/api/market/store/listing/${L.b}`));
  assert.equal(info.coupons, true); assert.equal(info.vacation.on, false);
  const c = ok(await omar.req("POST", "/api/market/store/coupon", { listingId: L.b, code: "welcome10" }));
  assert.equal(c.percent, 10); assert.equal(Number(c.price), 18);
  assert.equal((await omar.req("POST", "/api/market/store/coupon", { listingId: L.b, code: "NOPE1" })).status, 400);
  assert.equal((await sara.req("POST", "/api/market/store/coupon", { listingId: L.b, code: "WELCOME10" })).status, 400);
  H.app.ctx.rl.w.clear();
  assert.equal((await omar.req("POST", `/api/market/listings/${L.b}/order`, { qty: 1, coupon: "BADCODE" })).status, 400);
  H.app.ctx.rl.w.clear();
  const o = ok(await omar.req("POST", `/api/market/listings/${L.b}/order`, { qty: 1, coupon: "WELCOME10" }));
  assert.equal(Number(o.intent.amount), 18);
  const row = await db().get("SELECT unit_price, total FROM market_orders WHERE id=$1", [o.order.id]);
  assert.equal(Number(row.total), 18 * 1e7);
  // vacation
  ok(await sara.req("PUT", "/api/market/store/design", { design: { vacation: { on: true, note: "إجازة العيد", until: "2999-01-01" } } }));
  assert.equal(ok(await omar.req("GET", `/api/market/store/listing/${L.a}`)).vacation.on, true);
  assert.equal(ok(await anon().req("GET", "/api/market/store/front/ms_sara")).store.vacation.note, "إجازة العيد");
  H.app.ctx.rl.w.clear();
  const v = await omar.req("POST", `/api/market/listings/${L.a}/order`, { qty: 1 });
  assert.equal(v.status, 409); assert.equal(v.code || v.body.code, "store_away");
  // an old end date switches vacation off by itself
  ok(await sara.req("PUT", "/api/market/store/design", { design: { vacation: { on: true, until: "2000-01-01" } } }));
  H.app.ctx.rl.w.clear();
  ok(await lina.req("POST", `/api/market/listings/${L.a}/order`, { qty: 1 }));
});
const anon = () => new H.Client();
