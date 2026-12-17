/* v2.202 «السوق v6 · المرحلتان ٢ و٣»: migration 107; order timeline + «بدأت التجهيز» (seller only, paid_held only, buyer notified, chat note);
 * reorder into the v5 cart; invoice data; return requests (window, reasons, photos = own uploads, flow requested → accepted → sent_back →
 * received → closed, reject needs a note, buyer cancel, admin close) with NO change to escrow / order status; «بائع موثق» tiers; policies
 * incl. warranty on product + store extras; report a product / store into `reports`; visits by source → insights (sales, visits,
 * conversion, top, sources); bulk price / stock / delete; duplicate as a draft with options; price suggestion; scheduled publishing
 * (followers told); store story + unique Arabic short link with the /s/<slug> redirect; AI from a photo on the member's own connection
 * (mocked router — no real provider call) and the friendly «اربط حساب ذكاء» refusal without one. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const DAY = 864e5;
let H, sara, omar, lina, adm;
const db = () => H.app.ctx.db;
const L = {};
const mk = async (handle, ageDays = 30) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - ageDays * DAY).toISOString(), c.id]);
  return c;
};
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
async function upload(c) {
  H.app.ctx.rl.w.clear();
  const r = await fetch(H.base + "/api/media", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "image/png", Cookie: c.cookie }, body: PNG });
  const j = await r.json(); assert.equal(r.status, 200, j.error); return j.media;
}
const base = (imgs, extra = {}) => ({ kind: "product", title: "عباية سوداء مطرزة بتطريز ذهبي", description: "قماش كريب فاخر وتطريز يدوي", price: 30, category: "fashion", condition: "new", quantity: 5, images: imgs, delivery: "shipping", ...extra });
const ok = (r, m) => { assert.equal(r.status, 200, (m || "") + " " + r.status + " " + (r.error || r.body?.error)); return r; };
const code = (r) => r.code || r.body?.code;
const notes = async (uid, kind) => db().all("SELECT * FROM notifications WHERE user_id=$1 AND kind=$2", [uid, kind]);
const at = (ms = 0) => new Date(Date.now() - ms).toISOString();
async function orderRow(oid, lid, buyer, seller, status, extra = {}) {
  const cv = "cv_" + oid;
  await db().run("INSERT INTO conversations(id,created_at,updated_at,kind,title,owner) VALUES($1,$2,$2,'group','طلب',NULL)", [cv, at()]);
  for (const u of [buyer, seller]) await db().run("INSERT INTO conversation_members(conv,user_id,state,role,joined_at,last_read_at) VALUES($1,$2,'accepted','member',$3,$3)", [cv, u, at()]);
  await db().run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,conversation_id,created_at,updated_at,paid_at,shipped_at,delivered_at,completed_at) VALUES($1,$2,$3,$4,'عباية',$5,$6,$7,0,$8,$9,$10,$10,$11,$12,$13,$14)",
    [oid, lid, buyer, seller, extra.qty || 1, extra.unit || 300000000, extra.total || 300000000, status, cv, extra.created || at(), extra.paid ?? at(), extra.shipped || null, extra.delivered || null, extra.completed || null]);
}

test.before(async () => {
  H = await boot({ marketOpts: { env: { MARKET_FEE_PCT: "0" }, jobs: false } });
  H.Client.prototype.req = async function (method, path, body) {
    const r = await fetch(H.base + path, { method, redirect: "manual", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Cookie: this.cookie, Origin: H.base }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    return { ...j, body: j, status: r.status, location: r.headers.get("location") };
  };
  sara = await mk("v6_sara", 200); omar = await mk("v6_omar"); lina = await mk("v6_lina"); adm = await mk("v6_admin");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [adm.id]);
  L.a = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id]))).listing.id;
  L.b = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "عباية سوداء كريب بأكمام مطرزة", price: 34 }))).listing.id;
  L.c = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "عباية رمادية مطرزة ناعمة", price: 26 }))).listing.id;
  L.d = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "مبخرة نحاسية", category: "crafts", price: 9, quantity: 3 }))).listing.id;
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("migration 107: down/up reversible and additive", async () => {
  const mig = require("../lib/migrations");
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '107_market_v6' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "107_market_v6"]);
  await assert.rejects(() => db().get("SELECT 1 FROM market_returns"));
  assert.ok(await db().get("SELECT COUNT(*) AS n FROM market_cart"), "v5 tables untouched");
  assert.deepEqual(await mig.up(db()), ["107_market_v6", ...later]);
  assert.ok(await db().get("SELECT COUNT(*) AS n FROM market_visits"));
});

test("order timeline: «بدأت التجهيز» (seller, paid_held), buyer notified + chat note; escrow / status untouched; reorder; invoice", async () => {
  await orderRow("mo_6a", L.a, omar.id, sara.id, "paid_held");
  let x = ok(await omar.req("GET", "/api/market/v6/orders/mo_6a"));
  assert.deepEqual(x.timeline.map((s) => [s.key, s.done]), [["paid", true], ["preparing", false], ["shipped", false], ["arrived", false]]);
  assert.equal(x.timeline.find((s) => s.current).key, "preparing"); assert.equal(x.canPrepare, false); assert.equal(x.role, "buyer");
  assert.equal((await omar.req("POST", "/api/market/v6/orders/mo_6a/preparing", {})).status, 403);
  assert.equal((await lina.req("GET", "/api/market/v6/orders/mo_6a")).status, 404, "not her order");
  assert.equal(ok(await sara.req("GET", "/api/market/v6/orders/mo_6a")).canPrepare, true);
  x = ok(await sara.req("POST", "/api/market/v6/orders/mo_6a/preparing", { note: "نغلّفها اليوم" }));
  assert.ok(x.preparingAt); assert.equal(x.timeline[1].done, true); assert.equal(x.canPrepare, false);
  assert.equal((await db().get("SELECT status FROM market_orders WHERE id='mo_6a'")).status, "paid_held", "the order status is not changed");
  assert.equal((await notes(omar.id, "market_order_preparing")).length, 1);
  assert.ok(await db().get("SELECT 1 AS x FROM messages WHERE conv='cv_mo_6a' AND kind='system' AND text LIKE '%تجهيز%'"));
  // ship with tracking (existing market-plus endpoint) → the timeline carries the carrier link
  await db().run("UPDATE market_orders SET status='shipped', shipped_at=$1 WHERE id='mo_6a'", [at()]);
  ok(await sara.req("POST", "/api/market/plus/orders/mo_6a/tracking", { carrier: "smsa", number: "SMSA12345" }));
  x = ok(await omar.req("GET", "/api/market/v6/orders/mo_6a"));
  assert.equal(x.timeline[2].done, true); assert.ok(/smsaexpress/.test(x.tracking.url)); assert.equal(x.canReturn, false);
  assert.equal((await sara.req("POST", "/api/market/v6/orders/mo_6a/preparing", {})).status, 409, "after shipping");
  // reorder: same listing into the cart, buyer only
  assert.equal((await sara.req("POST", "/api/market/v6/orders/mo_6a/reorder", {})).status, 403);
  const r = ok(await omar.req("POST", "/api/market/v6/orders/mo_6a/reorder", {}));
  assert.equal(r.count, 1); assert.equal(r.listingId, L.a);
  assert.equal(ok(await omar.req("GET", "/api/market/v5/cart/count")).count, 1);
  // invoice
  const inv = ok(await omar.req("GET", "/api/market/v6/orders/mo_6a/invoice"));
  assert.ok(/^INV-\d{8}-/.test(inv.number)); assert.equal(inv.total, 30); assert.equal(inv.lines[0].qty, 1); assert.equal(inv.seller.handle, "v6_sara");
  await orderRow("mo_6p", L.a, omar.id, sara.id, "pending_payment", { paid: null });
  assert.equal((await omar.req("GET", "/api/market/v6/orders/mo_6p/invoice")).status, 409);
});

test("returns: window + validation + the whole flow, records only (escrow and order status untouched)", async () => {
  await orderRow("mo_6r", L.b, omar.id, sara.id, "delivered", { shipped: at(3 * DAY), delivered: at(DAY) });
  await db().run("INSERT INTO market_escrow(id,order_id,amount,state,created_at,updated_at) VALUES('me_6r','mo_6r',300000000,'held',$1,$1)", [at()]).catch(() => { });
  const esc0 = await db().get("SELECT * FROM market_escrow WHERE order_id='mo_6r'");
  const x = ok(await omar.req("GET", "/api/market/v6/orders/mo_6r"));
  assert.equal(x.canReturn, true); assert.equal(x.returnDays, 14);
  assert.equal((await sara.req("POST", "/api/market/v6/orders/mo_6r/return", { reason: "damaged", details: "وصلت فيها شق" })).status, 403);
  assert.equal((await omar.req("POST", "/api/market/v6/orders/mo_6r/return", { reason: "x", details: "وصلت العباية فيها شق" })).status, 400);
  assert.equal((await omar.req("POST", "/api/market/v6/orders/mo_6r/return", { reason: "damaged", details: "قصير" })).status, 400);
  assert.equal((await omar.req("POST", "/api/market/v6/orders/mo_6r/return", { reason: "damaged", details: "وصلت العباية فيها شق", photos: [(await upload(lina)).id] })).status, 400, "not his photo");
  const ph = await upload(omar);
  let rr = ok(await omar.req("POST", "/api/market/v6/orders/mo_6r/return", { reason: "damaged", details: "وصلت العباية فيها شق في الكم", photos: [ph.id] })).returnRequest;
  assert.equal(rr.status, "requested"); assert.equal(rr.photos.length, 1); assert.equal(rr.reasonLabel, "وصل تالفاً");
  assert.equal((await notes(sara.id, "market_return_new")).length, 1);
  assert.equal((await omar.req("POST", "/api/market/v6/orders/mo_6r/return", { reason: "damaged", details: "مرة ثانية للطلب نفسه" })).status, 409);
  assert.equal((await omar.req("POST", `/api/market/v6/returns/${rr.id}`, { action: "accept" })).status, 409, "the buyer cannot accept");
  assert.equal((await sara.req("POST", `/api/market/v6/returns/${rr.id}`, { action: "reject" })).status, 400, "reject needs a note");
  rr = ok(await sara.req("POST", `/api/market/v6/returns/${rr.id}`, { action: "accept", note: "أرسلها على عنوان المتجر" })).returnRequest;
  assert.equal(rr.status, "accepted"); assert.equal(rr.sellerNote, "أرسلها على عنوان المتجر");
  rr = ok(await omar.req("POST", `/api/market/v6/returns/${rr.id}`, { action: "sent_back", tracking: "ARX 998877" })).returnRequest;
  assert.equal(rr.status, "sent_back"); assert.equal(rr.tracking, "ARX 998877");
  rr = ok(await sara.req("POST", `/api/market/v6/returns/${rr.id}`, { action: "received" })).returnRequest;
  assert.equal((await notes(omar.id, "market_return_update")).length >= 2, true);
  assert.equal(ok(await sara.req("GET", "/api/market/v6/returns")).items.length, 1);
  assert.equal(ok(await adm.req("GET", "/api/admin/market/returns")).items.length, 1);
  assert.equal((await omar.req("GET", "/api/admin/market/returns")).status, 403);
  rr = ok(await adm.req("POST", `/api/admin/market/returns/${rr.id}`, { action: "close", note: "تمت المعالجة" })).returnRequest;
  assert.equal(rr.status, "closed"); assert.equal(rr.adminNote, "تمت المعالجة");
  assert.equal((await db().get("SELECT status FROM market_orders WHERE id='mo_6r'")).status, "delivered", "order status unchanged");
  assert.deepEqual(await db().get("SELECT * FROM market_escrow WHERE order_id='mo_6r'"), esc0, "escrow row unchanged");
  // too late / wrong state
  await orderRow("mo_6old", L.b, omar.id, sara.id, "completed", { delivered: at(20 * DAY), completed: at(18 * DAY) });
  assert.equal(code(await omar.req("POST", "/api/market/v6/orders/mo_6old/return", { reason: "damaged", details: "وصلت العباية فيها شق" })), "return_closed");
  await orderRow("mo_6c", L.b, lina.id, sara.id, "delivered", { delivered: at(2 * DAY) }); // v2.212 (H2): returns are for delivered orders; a completed one takes none (market-m5-5.test.js)
  const c = ok(await lina.req("POST", "/api/market/v6/orders/mo_6c/return", { reason: "changed_mind", details: "المقاس ما ناسبني للأسف" })).returnRequest;
  assert.equal(ok(await lina.req("POST", `/api/market/v6/returns/${c.id}`, { action: "cancel" })).returnRequest.status, "cancelled");
  assert.equal(ok(await lina.req("GET", "/api/market/v6/orders/mo_6c")).canReturn, true, "a cancelled request can be made again");
});

test("trust: tiers from completed orders, reviews, age and lost disputes; policies incl. warranty on product + store; follow info", async () => {
  const t = H.app.ctx.services.marketV6;
  assert.equal((await t.tiers([sara.id])).get(sara.id).tier, null);
  for (let i = 0; i < 15; i++) {
    await db().run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,fee,status,created_at,updated_at) VALUES($1,$2,$3,$4,'x',1,1,1,0,'completed',$5,$5)", ["mo_t" + i, L.d, lina.id, sara.id, at()]);
    if (i < 6) await db().run("INSERT INTO market_reviews(id,order_id,listing_id,buyer_id,seller_id,rating,text,hidden,created_at,updated_at) VALUES($1,$2,$3,$4,$5,5,'ممتاز',0,$6,$6)", ["mr_t" + i, "mo_t" + i, L.d, lina.id, sara.id, at()]);
  }
  let s = (await t.tiers([sara.id])).get(sara.id);
  assert.equal(s.tier, "silver"); assert.equal(s.label, "بائع موثق فضي");
  await db().run("INSERT INTO market_disputes(id,order_id,opened_by,buyer_id,seller_id,reason,status,resolution,created_at,updated_at) VALUES('md_t1','mo_t1',$1,$1,$2,'damaged','resolved','refund_buyer',$3,$3)", [lina.id, sara.id, at()]);
  s = (await t.tiers([sara.id])).get(sara.id);
  assert.equal(s.tier, "bronze", "a lost dispute drops silver");
  ok(await sara.req("PUT", "/api/market/store/design", { design: { policies: { shipping: "الشحن خلال يومين", returns: "استرجاع خلال 7 أيام", warranty: "كفالة سنة على التطريز" } } }));
  const x = ok(await omar.req("GET", `/api/market/v6/listing/${L.a}`));
  assert.equal(x.tier.id, "bronze"); assert.equal(x.policies.warranty, "كفالة سنة على التطريز"); assert.equal(x.following, false); assert.equal(x.mine, false);
  ok(await omar.req("POST", `/api/market/plus/follow/${sara.id}`));
  const st = ok(await omar.req("GET", "/api/market/v6/store/v6_sara"));
  assert.equal(st.following, true); assert.equal(st.followers, 1); assert.equal(st.policies.returns, "استرجاع خلال 7 أيام"); assert.equal(st.tierProgress, undefined);
  const me = ok(await sara.req("GET", "/api/market/v6/store/v6_sara"));
  assert.equal(me.tierProgress.next.id, "silver"); assert.ok(me.tierProgress.todo.length);
  assert.equal(ok(await new H.Client().req("GET", `/api/market/v6/listing/${L.a}`)).tier.id, "bronze", "guests see the badge");
});

test("report a product or a store into the moderation queue (once each, never your own)", async () => {
  assert.equal((await omar.req("POST", "/api/market/v6/report", { kind: "listing", id: L.a, reason: "nope" })).status, 400);
  assert.equal((await sara.req("POST", "/api/market/v6/report", { kind: "listing", id: L.a, reason: "fake" })).status, 400, "own product");
  ok(await omar.req("POST", "/api/market/v6/report", { kind: "listing", id: L.a, reason: "fake", details: "الصور منقولة من متجر آخر" }));
  assert.equal((await omar.req("POST", "/api/market/v6/report", { kind: "listing", id: L.a, reason: "fake" })).status, 409);
  ok(await omar.req("POST", "/api/market/v6/report", { kind: "store", id: "v6_sara", reason: "scam" }));
  const rows = await db().all("SELECT kind, target, status FROM reports WHERE by_user=$1 ORDER BY kind", [omar.id]);
  assert.deepEqual(rows.map((r) => [r.kind, r.target, r.status]), [["listing", L.a, "open"], ["user", sara.id, "open"]]);
  assert.equal(ok(await omar.req("GET", `/api/market/v6/listing/${L.a}`)).reported, true);
});

test("visits by source → insights (sales, visits, conversion, top products, sources); the seller's own visits are not counted", async () => {
  for (const [c, src] of [[omar, "search"], [lina, "search"], [omar, "store"], [new H.Client(), "share"], [lina, "bogus"]]) ok(await c.req("POST", "/api/market/v6/visit", { listingId: L.b, src }));
  assert.equal(ok(await sara.req("POST", "/api/market/v6/visit", { listingId: L.b, src: "home" })).counted, false);
  ok(await omar.req("POST", "/api/market/v6/visit", { listingId: L.c, src: "home" }));
  await db().run("UPDATE market_orders SET listing_id=$1, total=340000000 WHERE id='mo_6r'", [L.b]);
  const w = ok(await sara.req("GET", "/api/market/v6/insights?range=week"));
  assert.equal(w.days, 7); assert.equal(w.series.length, 7); assert.equal(w.totals.visits, 6);
  assert.ok(w.totals.orders >= 2); assert.ok(w.totals.sales > 0); assert.equal(w.totals.conversion, Math.round((w.totals.orders / 6) * 1000) / 10);
  assert.deepEqual(w.sources.map((s) => s.src).slice(0, 1), ["search"]); assert.ok(w.sources.find((s) => s.src === "other"), "unknown source → other");
  assert.ok(w.top.length >= 1); assert.ok(w.top.some((p) => p.id === L.b && p.visits === 5));
  const m = ok(await sara.req("GET", "/api/market/v6/insights?range=month"));
  assert.equal(m.series.length, 30); assert.equal(m.range, "month");
  assert.equal(ok(await omar.req("GET", "/api/market/v6/insights")).totals.visits, 0, "each seller sees their own");
});

test("bulk price / stock / delete, duplicate as a draft (with options), price suggestion", async () => {
  assert.equal((await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [], action: "price", value: 1 })).status, 400);
  assert.equal((await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [L.c], action: "price", mode: "pct", value: -95 })).status, 400);
  let r = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [L.b, L.c], action: "price", mode: "pct", value: -10 }));
  assert.equal(r.done.length, 2);
  assert.equal(Number((await db().get("SELECT price FROM market_listings WHERE id=$1", [L.c])).price), 234000000);
  r = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [L.c], action: "price", value: 25 }));
  assert.equal(Number((await db().get("SELECT price FROM market_listings WHERE id=$1", [L.c])).price), 250000000);
  r = ok(await omar.req("POST", "/api/market/v6/listings/bulk", { ids: [L.c], action: "stock", value: 2 }));
  assert.equal(r.failed.length, 1, "not his listing");
  r = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [L.c, L.d], action: "stock", value: 7 }));
  assert.equal(r.done.length, 2); assert.equal(Number((await db().get("SELECT quantity FROM market_listings WHERE id=$1", [L.d])).quantity), 7);
  ok(await sara.req("PUT", `/api/market/v5/listing/${L.a}/variants`, { variants: [{ attrs: { size: "52" }, stock: 2 }, { attrs: { size: "54" }, stock: 1 }] }));
  r = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [L.a], action: "stock", value: 9 }));
  assert.equal(r.failed.length, 1, "options own the stock");
  // duplicate
  const d = ok(await sara.req("POST", `/api/market/v6/listings/${L.a}/duplicate`)).listing;
  assert.equal(d.status, "draft"); assert.ok(d.title.endsWith("(نسخة)"));
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM market_variants WHERE listing_id=$1", [d.id])).n), 2);
  assert.equal((await omar.req("POST", `/api/market/v6/listings/${L.a}/duplicate`)).status, 403);
  L.dup = d.id;
  // price suggestion from similar titles (no AI)
  const p = ok(await omar.req("GET", `/api/market/v6/price-suggest?title=${encodeURIComponent("عباية سوداء مطرزة")}&category=fashion&condition=new`));
  assert.equal(p.basis, "similar"); assert.ok(p.n >= 3); assert.ok(p.low <= p.mid && p.mid <= p.high); assert.equal(p.examples.length, 3);
  assert.equal(ok(await omar.req("GET", `/api/market/v6/price-suggest?title=${encodeURIComponent("كاميرا")}&category=electronics`)).none, true);
  // bulk delete
  const e = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "منتج للحذف" }))).listing.id;
  r = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [e], action: "delete" }));
  assert.equal(r.done.length, 1); assert.equal((await db().get("SELECT status FROM market_listings WHERE id=$1", [e])).status, "removed");
});

test("scheduled publishing: drafts only, time window, published by the job, followers told", async () => {
  assert.equal((await sara.req("POST", `/api/market/v6/listings/${L.b}/schedule`, { at: new Date(Date.now() + DAY).toISOString() })).status, 409, "not a draft");
  assert.equal((await sara.req("POST", `/api/market/v6/listings/${L.dup}/schedule`, { at: new Date(Date.now() + 60e3).toISOString() })).status, 400, "too soon");
  assert.equal((await sara.req("POST", `/api/market/v6/listings/${L.dup}/schedule`, { at: new Date(Date.now() + 90 * DAY).toISOString() })).status, 400, "too far");
  ok(await sara.req("POST", `/api/market/v6/listings/${L.dup}/schedule`, { at: new Date(Date.now() + 2 * 3600e3).toISOString() }));
  assert.equal(ok(await sara.req("GET", "/api/market/v6/schedule")).items.length, 1);
  assert.ok(ok(await sara.req("GET", `/api/market/v6/listing/${L.dup}`)).scheduledAt);
  const v6 = H.app.ctx.services.marketV6, MI = H.app.ctx.services.market.internal, told = [], on = MI.notify;
  MI.notify = async (uid, kind, o) => { told.push([uid, kind, o?.ref]); return on(uid, kind, o); };
  assert.equal(await v6.publishDue(Date.now()), 0, "not due yet");
  assert.equal(await v6.publishDue(Date.now() + 3 * 3600e3), 1);
  assert.equal((await db().get("SELECT status FROM market_listings WHERE id=$1", [L.dup])).status, "active");
  MI.notify = on;
  assert.ok(told.some(([u, k, r]) => u === sara.id && k === "mkt_sched_live" && r === L.dup));
  assert.ok(told.some(([u, k, r]) => u === omar.id && k === "mkt_store_new" && r === L.dup), "followers told");
  assert.equal((await notes(sara.id, "mkt_sched_live")).length, 1);
  assert.equal(ok(await sara.req("GET", "/api/market/v6/schedule")).items.length, 0);
});

test("store story + unique Arabic short link and the /s/<slug> redirect", async () => {
  assert.equal((await sara.req("PUT", "/api/market/v6/store/me", { founded: 1800 })).status, 400);
  assert.equal((await sara.req("PUT", "/api/market/v6/store/me", { slug: "ab" })).status, 400);
  assert.equal((await sara.req("PUT", "/api/market/v6/store/me", { slug: "admin" })).status, 400);
  const p = ok(await sara.req("PUT", "/api/market/v6/store/me", { story: "بدأنا من بيت جدتي في جدة بخياطة العبايات يدوياً.", founded: 2019, city: "جدة", slug: "عبايات سارة" })).profile;
  assert.equal(p.slug, "عبايات-سارة"); assert.equal(p.shortPath, "/s/" + encodeURIComponent("عبايات-سارة"));
  assert.equal((await omar.req("PUT", "/api/market/v6/store/me", { slug: "عبايات-سارة" })).status, 409, "unique");
  const st = ok(await omar.req("GET", "/api/market/v6/store/v6_sara"));
  assert.equal(st.story.startsWith("بدأنا"), true); assert.equal(st.founded, 2019); assert.equal(st.city, "جدة");
  let r = await new H.Client().req("GET", "/s/" + encodeURIComponent("عبايات-سارة"));
  assert.equal(r.status, 302); assert.equal(r.location, "/#/market/seller/v6_sara");
  r = await new H.Client().req("GET", "/s/no-such-store");
  assert.equal(r.status, 302); assert.equal(r.location, "/#/market");
  assert.equal(ok(await sara.req("GET", "/api/market/v6/store/me")).profile.city, "جدة");
});

test("AI title + description from a photo: the member's own connection (mocked), friendly refusal without one, own photo only", async () => {
  const img = await upload(sara);
  assert.equal((await omar.req("POST", "/api/market/v6/ai/describe", { mediaId: img.id })).status, 400, "not his photo");
  const r0 = await sara.req("POST", "/api/market/v6/ai/describe", { mediaId: img.id });
  assert.equal(r0.status, 409); assert.equal(code(r0), "no_connection"); assert.equal(r0.error || r0.body.error, "اربط حساب ذكاء من مركز الذكاء");
  const router = H.app.ctx.aiCore.router, orig = router.complete, origR = router.resolve;
  let seen = null;
  router.resolve = async () => ({ connectionId: "aic_mock", provider: "openai", model: "mock-vision", status: "active" });
  router.complete = async (user, o) => { seen = { user: user.id, o }; return { text: JSON.stringify({ title: "عباية سوداء بتطريز ذهبي", description: "عباية سوداء بتطريز ذهبي على الأكمام.", category: "fashion", condition: "new" }), model: "mock-vision" }; };
  try {
    const r = ok(await sara.req("POST", "/api/market/v6/ai/describe", { mediaId: img.id }));
    assert.equal(r.title, "عباية سوداء بتطريز ذهبي"); assert.equal(r.category, "fashion"); assert.equal(r.model, "mock-vision");
    assert.equal(seen.user, sara.id, "the seller's own connection"); assert.equal(seen.o.attachments[0].kind, "image"); assert.equal(seen.o.attachments[0].type, "png");
  } finally { router.complete = orig; router.resolve = origR; }
});
