/* v2.201 «السوق v5 · المرحلة ١»: migration 106; admin banners (validation, window, order); home rails (deals, best this week, new, for you,
 * stores from my communities); variants (stock, price delta through the unchanged order flow, stock back on cancel, order metadata, coupon on
 * the variant price); product reviews with photos + verified + filters; «نبّهني» price / stock alerts; viewers now; co-purchase rail; cart
 * grouped by store + abandoned-cart reminder once; saved addresses → shipping snapshot on the order (seller sees it). */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const KEY = "sk_test_market_v5";
const TOKEN = (uid, name) => `at-secret-${uid}-${name}`;
const payments = new Map();
const res = (status, body) => ({ ok: status < 400, status, json: async () => body });
async function fakeFetch(url, o = {}) {
  if (new URL(url).pathname === "/pi/auth/v1/login") {
    const m = /^at-secret-([^-]+)-(.+)$/.exec(String(JSON.parse(o.body || "{}").accessToken || ""));
    return m ? res(200, { sessionToken: "st-" + m[1], user: { uid: "uid_" + m[1], username: m[2] } }) : res(401, {});
  }
  const p = payments.get(decodeURIComponent((/^\/v2\/payments\/([^/]+)/.exec(new URL(url).pathname) || [])[1] || ""));
  return p ? res(200, p) : res(404, {});
}
const PI_ENV = { PI_ENABLED: "1", PI_API_KEY: KEY, PI_API_URL: "https://pi.stub", PI_MAX_AMOUNT: "1000" };
const DAY = 864e5;
let H, sara, omar, lina, adm;
const db = () => H.app.ctx.db;
const L = {};
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const linkPi = async (c) => { const r = await c.req("POST", "/api/pi/auth", { accessToken: TOKEN(c.handle.replace(/_/g, ""), c.handle), link: true }); assert.equal(r.status, 200, r.error); };
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
async function upload(c) {
  H.app.ctx.rl.w.clear();
  const r = await fetch(H.base + "/api/media", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "image/png", Cookie: c.cookie }, body: PNG });
  const j = await r.json(); assert.equal(r.status, 200, j.error); return j.media;
}
const base = (imgs, extra = {}) => ({ kind: "product", title: "عباية سوداء مطرزة بتطريز ذهبي", description: "قماش كريب فاخر وتطريز يدوي", price: 30, category: "fashion", condition: "new", quantity: 5, images: imgs, location: "الرياض", delivery: "shipping", ...extra });
const ok = (r, m) => { assert.equal(r.status, 200, (m || "") + " " + r.status + " " + (r.error || r.body?.error)); return r; };
const code = (r) => r.code || r.body?.code;
const notes = async (uid, kind) => db().all("SELECT * FROM notifications WHERE user_id=$1 AND kind=$2", [uid, kind]);
const order = async (c, lid, b) => { H.app.ctx.rl.w.clear(); return c.req("POST", `/api/market/listings/${lid}/order`, b); };

test.before(async () => {
  H = await boot({ piOpts: { env: PI_ENV, fetch: fakeFetch, jobs: false }, marketOpts: { env: { MARKET_FEE_PCT: "0" }, jobs: false } });
  H.Client.prototype.req = async function (method, path, body) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Cookie: this.cookie, Origin: H.base }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    return { ...j, body: j, status: r.status };
  };
  sara = await mk("v5_sara"); omar = await mk("v5_omar"); lina = await mk("v5_lina"); adm = await mk("v5_admin");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [adm.id]);
  for (const c of [sara, omar, lina]) await linkPi(c);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("migration 106: down/up reversible and additive", async () => {
  const mig = require("../lib/migrations");
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '106_market_v5' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "106_market_v5"]);
  await assert.rejects(() => db().get("SELECT 1 FROM market_variants"));
  assert.ok(await db().get("SELECT COUNT(*) AS n FROM market_listings"), "existing tables untouched");
  assert.deepEqual(await mig.up(db()), ["106_market_v5", ...later]);
  assert.ok(await db().get("SELECT COUNT(*) AS n FROM market_cart"));
});

test("banners: admin only, validated, shown only inside their window, in order", async () => {
  assert.equal((await omar.req("POST", "/api/admin/market/banners", { title: "عروض" })).status, 403);
  assert.equal((await adm.req("POST", "/api/admin/market/banners", { title: "ع" })).status, 400);
  assert.equal((await adm.req("POST", "/api/admin/market/banners", { title: "عروض رمضان", link: "javascript:alert(1)" })).status, 400);
  assert.equal((await adm.req("POST", "/api/admin/market/banners", { title: "عروض رمضان", startsAt: "2030-02-10", endsAt: "2030-02-01" })).status, 400);
  assert.equal((await adm.req("POST", "/api/admin/market/banners", { title: "عروض رمضان", image: "md_not_mine" })).status, 400);
  const img = await upload(adm);
  const a = ok(await adm.req("POST", "/api/admin/market/banners", { title: "عروض رمضان", subtitle: "هدايا وضيافة", season: "ramadan", image: img.id, link: "#/market?cat=home" })).banner;
  assert.equal(a.seasonLabel, "رمضان"); assert.ok(a.image.url);
  const b = ok(await adm.req("POST", "/api/admin/market/banners", { title: "اليوم الوطني", season: "national", link: "https://example.com/x" })).banner;
  ok(await adm.req("POST", "/api/admin/market/banners", { title: "لاحقاً", startsAt: new Date(Date.now() + 5 * DAY).toISOString() }));
  ok(await adm.req("POST", "/api/admin/market/banners", { title: "انتهى", endsAt: new Date(Date.now() - DAY).toISOString() }));
  const off = ok(await adm.req("POST", "/api/admin/market/banners", { title: "موقوف", active: false })).banner;
  let h = ok(await omar.req("GET", "/api/market/v5/home"));
  assert.deepEqual(h.banners.map((x) => x.title), ["عروض رمضان", "اليوم الوطني"]);
  ok(await adm.req("POST", "/api/admin/market/banners/order", { ids: [b.id, a.id] }));
  ok(await adm.req("PATCH", `/api/admin/market/banners/${off.id}`, { active: true }));
  h = ok(await new H.Client().req("GET", "/api/market/v5/home")); // guests see banners too
  assert.deepEqual(h.banners.map((x) => x.title).slice(0, 2), ["اليوم الوطني", "عروض رمضان"]);
  assert.ok(h.banners.some((x) => x.title === "موقوف"));
  ok(await adm.req("DELETE", `/api/admin/market/banners/${off.id}`));
  assert.equal(ok(await adm.req("GET", "/api/admin/market/banners")).items.length, 4);
});

test("variants: stock + price delta through the unchanged order flow, stock back on cancel, order metadata", async () => {
  L.a = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id]))).listing.id;
  assert.equal((await omar.req("PUT", `/api/market/v5/listing/${L.a}/variants`, { variants: [] })).status, 403);
  assert.equal((await sara.req("PUT", `/api/market/v5/listing/${L.a}/variants`, { variants: [{ attrs: { size: "52" }, stock: 1 }, { attrs: { size: "52" }, stock: 2 }] })).status, 400, "duplicate");
  assert.equal((await sara.req("PUT", `/api/market/v5/listing/${L.a}/variants`, { variants: [{ attrs: { size: "52" }, stock: 1, priceDelta: -40 }] })).status, 400, "price below the minimum");
  const v = ok(await sara.req("PUT", `/api/market/v5/listing/${L.a}/variants`, { variants: [{ attrs: { size: "52" }, stock: 2 }, { attrs: { size: "54", color: "أسود" }, stock: 1, priceDelta: 2.5 }, { attrs: { size: "56" }, stock: 0 }] }));
  assert.equal(v.quantity, 3); assert.equal(v.variants[1].label, "54 · أسود"); assert.equal(Number(v.variants[1].price), 32.5);
  const [v52, v54, v56] = v.variants.map((x) => x.id);
  // the order flow still owns the price: no variant → refused; the variant's delta is the base before discounts
  let r = await order(omar, L.a, { qty: 1 }); assert.equal(r.status, 400); assert.equal(code(r), "variant_required");
  r = await order(omar, L.a, { qty: 1, variant: v56 }); assert.equal(r.status, 409);
  r = await order(omar, L.a, { qty: 2, variant: v54 }); assert.equal(r.status, 409); assert.equal(code(r), "insufficient_quantity");
  const o = ok(await order(omar, L.a, { qty: 1, variant: v54 }));
  assert.equal(Number(o.intent.amount), 32.5);
  assert.equal(Number((await db().get("SELECT stock FROM market_variants WHERE id=$1", [v54])).stock), 0);
  assert.equal(Number((await db().get("SELECT quantity FROM market_listings WHERE id=$1", [L.a])).quantity), 2);
  assert.equal(ok(await omar.req("GET", `/api/market/orders/${o.order.id}`)).order.variant.label, "54 · أسود");
  assert.equal(ok(await sara.req("GET", `/api/market/orders/${o.order.id}`)).order.variant.id, v54);
  ok(await omar.req("POST", `/api/market/orders/${o.order.id}/cancel`, {}));
  assert.equal(Number((await db().get("SELECT stock FROM market_variants WHERE id=$1", [v54])).stock), 1, "stock restored with the listing quantity");
  // a store coupon applies to the variant's price
  ok(await sara.req("PUT", "/api/market/store/design", { design: { coupons: [{ code: "WELCOME10", percent: 10, until: "", note: "" }] } }));
  const c = ok(await lina.req("POST", `/api/market/listings/${L.a}/order`, { qty: 1, variant: v54, coupon: "WELCOME10" }));
  assert.equal(Number(c.intent.amount), 29.25);
  // a listing without variants is exactly as before (and a stray variant id is ignored)
  L.b = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "مبخرة نحاسية مشغولة يدوياً", category: "crafts", price: 9, quantity: 3 }))).listing.id;
  assert.equal(Number(ok(await order(omar, L.b, { qty: 1, variant: v52 })).intent.amount), 9);
  // product extras carry the variants
  const x = ok(await omar.req("GET", `/api/market/v5/listing/${L.a}`));
  assert.equal(x.variants.length, 3); assert.equal(x.variants.find((y) => y.id === v56).stock, 0);
});

test("watch («نبّهني»): price drop and back-in-stock alerts; viewers now counts others in the last 15 min (≥2)", async () => {
  L.c = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "طقم دلة قهوة عربية نحاس", category: "home", price: 18, quantity: 1 }))).listing.id;
  assert.equal((await sara.req("POST", `/api/market/v5/watch/${L.c}`, {})).status, 400, "own listing");
  assert.deepEqual(ok(await omar.req("POST", `/api/market/v5/watch/${L.c}`, { price: true, stock: true })).watch, { price: true, stock: true });
  ok(await sara.req("PATCH", `/api/market/listings/${L.c}`, { price: 15 }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await notes(omar.id, "mkt_watch_price")).length, 1);
  ok(await sara.req("PATCH", `/api/market/listings/${L.c}`, { quantity: 0 }));
  ok(await sara.req("PATCH", `/api/market/listings/${L.c}`, { quantity: 4, status: "active" }));
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await notes(omar.id, "mkt_watch_stock")).length, 1);
  assert.equal(ok(await omar.req("GET", "/api/market/v5/watch")).items[0].id, L.c);
  assert.equal(ok(await omar.req("POST", `/api/market/v5/watch/${L.c}`, { price: false, stock: false })).watch, null);
  // viewers now: the seller never counts, one other viewer is not shown, two are
  assert.equal(ok(await sara.req("POST", `/api/market/v5/listing/${L.c}/view`)).watching, 0);
  assert.equal(ok(await omar.req("POST", `/api/market/v5/listing/${L.c}/view`)).watching, 0);
  assert.equal(ok(await lina.req("POST", `/api/market/v5/listing/${L.c}/view`)).watching, 0, "only omar besides me → hidden");
  await db().run("INSERT INTO market_views(listing_id,viewer,seen_at) VALUES($1,'a:old',$2)", [L.c, new Date(Date.now() - 20 * 60e3).toISOString()]);
  assert.equal(ok(await adm.req("POST", `/api/market/v5/listing/${L.c}/view`)).watching, 2, "omar + lina; the 20-min-old view is out");
});

test("reviews: photos, verified buyer, filters; co-purchase rail", async () => {
  // a completed order with a review (direct rows: payment is market.test.js's job)
  const at = new Date().toISOString();
  for (const [oid, lid, buyer, st] of [["mo_t1", L.a, omar.id, "completed"], ["mo_t2", L.c, omar.id, "completed"], ["mo_t3", L.a, lina.id, "completed"], ["mo_t4", L.c, lina.id, "completed"]])
    await db().run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,created_at,updated_at) VALUES($1,$2,$3,$4,'x',1,1,1,0,$5,$6,$6)", [oid, lid, buyer, sara.id, st, at]);
  await db().run("INSERT INTO market_reviews(id,order_id,listing_id,buyer_id,seller_id,rating,text,hidden,created_at,updated_at) VALUES('mr_t1','mo_t1',$1,$2,$3,5,'ممتازة',0,$4,$4)", [L.a, omar.id, sara.id, at]);
  await db().run("INSERT INTO market_reviews(id,order_id,listing_id,buyer_id,seller_id,rating,text,hidden,created_at,updated_at) VALUES('mr_t3','mo_t3',$1,$2,$3,3,'مقبولة',0,$4,$4)", [L.a, lina.id, sara.id, at]);
  const ph = await upload(omar);
  assert.equal((await lina.req("POST", "/api/market/v5/reviews/mr_t1/photos", { media: [ph.id] })).status, 404, "not her review");
  assert.equal((await omar.req("POST", "/api/market/v5/reviews/mr_t1/photos", { media: [(await upload(lina)).id] })).status, 400, "not his photo");
  assert.equal(ok(await omar.req("POST", "/api/market/v5/reviews/mr_t1/photos", { media: [ph.id] })).photos.length, 1);
  const r = ok(await new H.Client().req("GET", `/api/market/v5/listing/${L.a}/reviews`));
  assert.equal(r.scope, "listing"); assert.equal(r.total, 2); assert.equal(r.withPhotos, 1); assert.equal(r.byStar[5], 1);
  assert.ok(r.items.every((x) => x.verified));
  assert.equal(ok(await omar.req("GET", `/api/market/v5/listing/${L.a}/reviews?photos=1`)).items.length, 1);
  assert.deepEqual(ok(await omar.req("GET", `/api/market/v5/listing/${L.a}/reviews?stars=3`)).items.map((x) => x.id), ["mr_t3"]);
  // no reviews on this product → the store's reviews
  assert.equal(ok(await omar.req("GET", `/api/market/v5/listing/${L.b}/reviews`)).scope, "seller");
  // co-purchase: both buyers of L.a also bought L.c
  const x = ok(await new H.Client().req("GET", `/api/market/v5/listing/${L.a}`));
  assert.equal(x.also.source, "co"); assert.equal(x.also.items[0].id, L.c);
});

test("cart: variant required, grouped by store, quantities capped, reminder once 24 h after the last change", async () => {
  const v = ok(await omar.req("GET", `/api/market/v5/listing/${L.a}`)).variants, v52 = v.find((y) => y.label === "52").id;
  assert.equal(code(await omar.req("POST", "/api/market/v5/cart", { listingId: L.a })), "variant_required");
  assert.equal((await sara.req("POST", "/api/market/v5/cart", { listingId: L.a, variantId: v52 })).status, 400, "own listing");
  assert.equal(ok(await omar.req("POST", "/api/market/v5/cart", { listingId: L.a, variantId: v52, qty: 5 })).qty, 2, "capped at the variant stock");
  L.d = ok(await lina.req("POST", "/api/market/listings", base([(await upload(lina)).id], { title: "مصباح مكتب بقاعدة خشب", category: "home", price: 6.5 }))).listing.id;
  ok(await omar.req("POST", "/api/market/v5/cart", { listingId: L.d }));
  ok(await omar.req("POST", "/api/market/v5/cart", { listingId: L.c, qty: 2 }));
  let c = ok(await omar.req("GET", "/api/market/v5/cart"));
  assert.equal(c.groups.length, 2); assert.equal(c.count, 5);
  const g = c.groups.find((x) => x.seller.id === sara.id); assert.equal(g.items.length, 2); assert.equal(g.items[0].variant.label, "52");
  assert.equal(Number(c.total), 30 * 2 + 15 * 2 + 6.5);
  c = ok(await omar.req("PATCH", "/api/market/v5/cart", { listingId: L.c, qty: 1 })); assert.equal(c.count, 4);
  assert.equal(ok(await omar.req("DELETE", `/api/market/v5/cart/${L.d}`)).count, 3);
  assert.equal(ok(await omar.req("GET", "/api/market/v5/cart/count")).count, 3);
  const sweep = H.app.ctx.services.marketV5.sweepCarts;
  assert.equal((await sweep(Date.now() + 3600e3)).reminded, 0, "not yet");
  assert.equal((await sweep(Date.now() + 25 * 3600e3)).reminded, 1);
  assert.equal((await sweep(Date.now() + 49 * 3600e3)).reminded, 0, "once");
  assert.equal((await notes(omar.id, "mkt_cart_reminder")).length, 1);
  await db().run("UPDATE market_cart_state SET reminded_at=$1 WHERE user_id=$2", [new Date(Date.now() - 1000).toISOString(), omar.id]); // the fake clock above reminded «in the future»
  ok(await omar.req("POST", "/api/market/v5/cart", { listingId: L.d }));
  assert.equal((await sweep(Date.now() + 25 * 3600e3)).reminded, 1, "again after the cart changed");
  const NL = require("../lib/notify-lib"); if (NL.hrefFor) assert.equal(NL.hrefFor({ kind: "mkt_cart_reminder", ref: L.d }), "/#/market/cart");
});

test("addresses: CRUD + default; the order keeps a snapshot the seller can read", async () => {
  assert.equal((await omar.req("POST", "/api/market/v5/addresses", { name: "ع", city: "جدة" })).status, 400);
  const a = ok(await omar.req("POST", "/api/market/v5/addresses", { label: "البيت", name: "عمر", phone: "+966 50 000 0000", city: "جدة", district: "الروضة", street: "شارع الأمير سلطان" }));
  assert.equal(a.address.isDefault, true);
  const b = ok(await omar.req("POST", "/api/market/v5/addresses", { label: "العمل", name: "عمر", city: "الرياض", isDefault: true }));
  assert.deepEqual(b.items.map((x) => x.label), ["العمل", "البيت"]);
  assert.equal((await lina.req("PATCH", `/api/market/v5/addresses/${a.address.id}`, { city: "مكة" })).status, 404);
  ok(await omar.req("PATCH", `/api/market/v5/addresses/${a.address.id}`, { notes: "الدور الثاني" }));
  assert.equal(code(await order(omar, L.b, { qty: 1, addressId: "ma_nope" })), "address_invalid");
  const o = ok(await order(omar, L.b, { qty: 1, addressId: a.address.id }));
  const so = ok(await sara.req("GET", `/api/market/orders/${o.order.id}`)).order;
  assert.equal(so.shipTo.city, "جدة"); assert.equal(so.shipTo.notes, "الدور الثاني");
  ok(await omar.req("DELETE", `/api/market/v5/addresses/${b.address.id}`));
  const left = ok(await omar.req("GET", "/api/market/v5/addresses")).items; assert.equal(left.length, 1); assert.equal(left[0].isDefault, true);
  assert.equal(ok(await sara.req("GET", `/api/market/orders/${o.order.id}`)).order.shipTo.street, "شارع الأمير سلطان", "snapshot survives");
});

test("home rails: deals ending soonest, best this week, new, for you, stores from my communities", async () => {
  ok(await sara.req("POST", "/api/market/plus/sale", { listingId: L.b, percent: 20, hours: 24 }));
  await db().run("INSERT INTO communities(id,name,topic,type,owner,created_at) VALUES('cm_v5','مجتمع البيت والقهوة','home','public',$1,$2)", [lina.id, new Date().toISOString()]);
  for (const u of [lina.id, adm.id]) await db().run("INSERT INTO memberships(community,user_id,role,joined_at) VALUES('cm_v5',$1,'member',$2)", [u, new Date().toISOString()]);
  await db().run("UPDATE memberships SET role='owner' WHERE community='cm_v5' AND user_id=$1", [lina.id]);
  const h = ok(await adm.req("GET", `/api/market/v5/home?rv=${L.c},bad%20id`));
  assert.equal(h.deals[0].id, L.b); assert.ok(h.dealsEndAt);
  assert.ok(h.bestWeek.length >= 1 && h.bestWeek[0].sold >= 1);
  assert.ok(h.fresh.length >= 3);
  assert.ok(h.forYou.items.length >= 1 && h.forYou.items.every((x) => x.id !== L.c), "home picks, without the item just viewed");
  assert.match(h.forYou.why, /مجتمعاتك/);
  assert.deepEqual(h.communityStores.map((s) => s.seller.handle), ["v5_lina"]);
  assert.equal(h.communityStores[0].community, "مجتمع البيت والقهوة");
  const g = ok(await new H.Client().req("GET", "/api/market/v5/home"));
  assert.deepEqual(g.forYou.items, []); assert.deepEqual(g.communityStores, []);
});
