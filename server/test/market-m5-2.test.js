/* v2.209 «السوق M5-2 · إدارة المنتجات» — server side is read-only: the seller's own cards carry scheduledAt + variantCount (two batched
 * queries for the whole list, never one per card; other viewers never see them), and everything the new screens call keeps its rules:
 * PATCH with only the changed fields keeps the rest, images keep their alt, a seller cannot edit / delete / bulk / schedule / duplicate
 * someone else's listing, bulk price changes the seller's own listing price only and can be put back with PATCH, no migration. */
const test = require("node:test"),
  assert = require("node:assert");
const { boot } = require("./helpers");
const DAY = 864e5;
let H, sara, omar;
const db = () => H.app.ctx.db;
const mk = async handle => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client();
  const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error);
  c.id = r.user.id;
  c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 60 * DAY).toISOString(), c.id]);
  return c;
};
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
  "hex"
);
async function upload(c) {
  H.app.ctx.rl.w.clear();
  const r = await fetch(H.base + "/api/media", {
    method: "POST",
    headers: { "X-Requested-With": "mujtama", "Content-Type": "image/png", Cookie: c.cookie },
    body: PNG
  });
  const j = await r.json();
  assert.equal(r.status, 200, j.error);
  return j.media;
}
const base = (imgs, extra = {}) => ({
  kind: "product",
  title: "عطر دهن العود الملكي",
  description: "دهن عود معتق",
  price: 4.5,
  category: "crafts",
  condition: "new",
  quantity: 5,
  images: imgs,
  delivery: "shipping",
  ...extra
});
const ok = (r, m) => {
  assert.equal(r.status, 200, (m || "") + " " + r.status + " " + r.error);
  return r;
};
const L = {};
test.before(async () => {
  H = await boot({ marketOpts: { env: { MARKET_FEE_PCT: "0" }, jobs: false } });
  H.Client.prototype.req = async function (method, path, body) {
    const r = await fetch(H.base + path, {
      method,
      headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Cookie: this.cookie, Origin: H.base },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const sc = r.headers.get("set-cookie");
    if (sc) this.cookie = sc.split(";")[0];
    const t = await r.text();
    let j = {};
    try {
      j = JSON.parse(t);
    } catch {
      j = { raw: t };
    }
    return { ...j, status: r.status };
  };
  await mk("m52_owner"); // the first account becomes the site admin; the sellers below are ordinary members
  sara = await mk("m52_sara");
  omar = await mk("m52_omar");
  const im = await upload(sara);
  L.a = ok(await sara.req("POST", "/api/market/listings", base([{ id: im.id, alt: "زجاجة عود على قماش" }]))).listing.id;
  L.b = ok(
    await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "مسك الطهارة الأبيض", price: 1.2, status: "draft" }))
  ).listing.id;
  L.c = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "بخور كمبودي فاخر", price: 2.8 }))).listing.id;
  L.o = ok(await omar.req("POST", "/api/market/listings", base([(await upload(omar)).id], { title: "منتج عمر الخاص" }))).listing.id;
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("seller cards carry scheduledAt + variantCount; other viewers do not", async () => {
  ok(
    await sara.req("PUT", `/api/market/v5/listing/${L.a}/variants`, {
      variants: [
        { attrs: { size: "12 ml" }, stock: 2 },
        { attrs: { size: "24 ml" }, stock: 3, priceDelta: 3 }
      ]
    })
  );
  const at = new Date(Date.now() + 2 * DAY).toISOString();
  ok(await sara.req("POST", `/api/market/v6/listings/${L.b}/schedule`, { at }));
  const mine = ok(await sara.req("GET", "/api/me/market/listings")).items;
  const a = mine.find(x => x.id === L.a),
    b = mine.find(x => x.id === L.b),
    c = mine.find(x => x.id === L.c);
  assert.equal(a.variantCount, 2);
  assert.equal(a.scheduledAt, null);
  assert.equal(b.variantCount, 0);
  assert.equal(new Date(b.scheduledAt).getTime(), new Date(at).getTime());
  assert.equal(c.variantCount, 0);
  assert.equal(c.scheduledAt, null);
  // the public browse and another member see neither field
  const pub = ok(await omar.req("GET", "/api/market/listings")).items || [];
  for (const x of pub.filter(x => x.seller?.id === sara.id)) {
    assert.equal(x.variantCount, undefined);
    assert.equal(x.scheduledAt, undefined);
  }
});

test("two batched queries for the whole list (no N+1)", async () => {
  const seen = [];
  const all = db().all.bind(db());
  db().all = (sql, p) => {
    if (/market_schedule|market_variants/.test(sql) && /IN \(/.test(sql)) seen.push(sql);
    return all(sql, p);
  };
  try {
    ok(await sara.req("GET", "/api/me/market/listings"));
  } finally {
    db().all = all;
  }
  assert.equal(seen.filter(s => /FROM market_schedule/.test(s)).length, 1);
  assert.equal(seen.filter(s => /FROM market_variants/.test(s)).length, 1);
});

test("PATCH with only the changed fields keeps the rest; images keep their alt", async () => {
  const before = await db().get("SELECT * FROM market_listings WHERE id=$1", [L.c]);
  ok(await sara.req("PATCH", `/api/market/listings/${L.c}`, { description: "بخور فاخر، رائحة تدوم" }));
  const after = await db().get("SELECT * FROM market_listings WHERE id=$1", [L.c]);
  assert.equal(after.description, "بخور فاخر، رائحة تدوم");
  for (const k of ["title", "price", "category", "quantity", "images", "delivery", "status"]) assert.equal(String(after[k]), String(before[k]), k);
  const imgs = JSON.parse((await db().get("SELECT images FROM market_listings WHERE id=$1", [L.a])).images);
  assert.equal(imgs[0].alt, "زجاجة عود على قماش");
  const im2 = await upload(sara);
  ok(
    await sara.req("PATCH", `/api/market/listings/${L.a}`, {
      images: [
        { id: imgs[0].id, alt: "زجاجة عود" },
        { id: im2.id, alt: "" }
      ]
    })
  );
  const imgs2 = JSON.parse((await db().get("SELECT images FROM market_listings WHERE id=$1", [L.a])).images);
  assert.deepEqual(
    imgs2.map(x => x.alt),
    ["زجاجة عود", ""]
  );
});

test("server errors keep their codes (the UI maps them to fields)", async () => {
  const r1 = await sara.req("PATCH", `/api/market/listings/${L.c}`, { title: "عو" });
  assert.equal(r1.status, 400);
  assert.equal(r1.code, "listing_invalid");
  assert.match(r1.error, /^العنوان/);
  const r2 = await sara.req("PATCH", `/api/market/listings/${L.c}`, { price: 0 });
  assert.equal(r2.code, "price_invalid");
  const r3 = await sara.req("PATCH", `/api/market/listings/${L.c}`, { images: [] });
  assert.equal(r3.code, "images_invalid");
  const r4 = await sara.req("PATCH", `/api/market/listings/${L.c}`, { category: "nope" });
  assert.equal(r4.code, "category_invalid");
});

test("ownership: another seller cannot edit, delete, bulk, schedule or duplicate", async () => {
  assert.equal((await sara.req("PATCH", `/api/market/listings/${L.o}`, { price: 1 })).status, 403);
  assert.equal((await sara.req("DELETE", `/api/market/listings/${L.o}`)).status, 403);
  const b = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [L.o], action: "price", mode: "pct", value: -50 }));
  assert.deepEqual(b.done, []);
  assert.equal(b.failed.length, 1);
  assert.notEqual((await sara.req("POST", `/api/market/v6/listings/${L.o}/schedule`, { at: new Date(Date.now() + DAY).toISOString() })).status, 200);
  assert.notEqual((await sara.req("POST", `/api/market/v6/listings/${L.o}/duplicate`)).status, 200);
  const o = await db().get("SELECT price, status FROM market_listings WHERE id=$1", [L.o]);
  assert.equal(Number(o.price), 4.5e7);
  assert.equal(o.status, "active");
  const mine = ok(await sara.req("GET", "/api/me/market/listings")).items;
  assert.ok(!mine.some(x => x.id === L.o));
});

test("bulk price: −10% on own listings, then put back with PATCH (the UI's undo)", async () => {
  const ids = [L.a, L.c];
  const old = Object.fromEntries((await db().all(`SELECT id, price FROM market_listings WHERE id IN ($1,$2)`, ids)).map(r => [r.id, Number(r.price)]));
  const r = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids, action: "price", mode: "pct", value: -10 }));
  assert.deepEqual(r.done.sort(), ids.slice().sort());
  for (const id of ids) {
    const p = Number((await db().get("SELECT price FROM market_listings WHERE id=$1", [id])).price);
    assert.equal(p, Math.max(1, Math.round(old[id] * 0.9)));
  }
  for (const id of ids) ok(await sara.req("PATCH", `/api/market/listings/${id}`, { price: old[id] / 1e7 }));
  for (const id of ids) assert.equal(Number((await db().get("SELECT price FROM market_listings WHERE id=$1", [id])).price), old[id]);
});

test("bulk on several products: own ones succeed, another seller's / missing / removed fail with a reason each", async () => {
  const mine = [];
  for (const t of ["شمعة عنبر", "صابون زيتون", "مبخرة نحاس"])
    mine.push(ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: t, price: 2 }))).listing.id);
  const gone = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "منتج محذوف", price: 2 }))).listing.id;
  ok(await sara.req("DELETE", `/api/market/listings/${gone}`));
  const ids = [...mine, L.o, "ml_nope", gone];
  const r = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids, action: "price", mode: "pct", value: 50 }));
  assert.deepEqual(r.done.slice().sort(), mine.slice().sort());
  assert.deepEqual(r.failed.map(x => x.id).sort(), [L.o, "ml_nope", gone].sort());
  for (const f of r.failed) assert.ok(f.error && f.error.length > 2, "a reason per failed product");
  for (const id of mine) assert.equal(Number((await db().get("SELECT price FROM market_listings WHERE id=$1", [id])).price), 3e7);
  assert.equal(Number((await db().get("SELECT price FROM market_listings WHERE id=$1", [L.o])).price), 4.5e7, "the other seller's price is untouched");
  // stock: a product with options is skipped with its reason, the rest change, nothing else moves
  ok(await sara.req("PUT", `/api/market/v5/listing/${mine[0]}/variants`, { variants: [{ attrs: { size: "S" }, stock: 4 }] }));
  const s = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [...mine, L.o], action: "stock", value: 7 }));
  assert.deepEqual(s.done.slice().sort(), mine.slice(1).sort());
  assert.match(s.failed.find(x => x.id === mine[0]).error, /خيارات/);
  assert.ok(s.failed.some(x => x.id === L.o));
  for (const id of mine.slice(1)) assert.equal(Number((await db().get("SELECT quantity FROM market_listings WHERE id=$1", [id])).quantity), 7);
  assert.equal(Number((await db().get("SELECT quantity FROM market_listings WHERE id=$1", [L.o])).quantity), 5);
  // the status path the UI runs per product (pause): own → 200, another seller's → 403, never changed
  const st = await Promise.all([...mine, L.o].map(id => sara.req("PATCH", `/api/market/listings/${id}`, { status: "paused" })));
  assert.deepEqual(
    st.map(x => x.status),
    [200, 200, 200, 403]
  );
  assert.equal((await db().get("SELECT status FROM market_listings WHERE id=$1", [L.o])).status, "active");
  // limits and validation stay as they were
  assert.equal(
    (await sara.req("POST", "/api/market/v6/listings/bulk", { ids: Array.from({ length: 101 }, (_, i) => "x" + i), action: "price", value: 1 })).status,
    400
  );
  assert.equal((await sara.req("POST", "/api/market/v6/listings/bulk", { ids: mine, action: "status", value: "active" })).code, "bulk_invalid");
  // delete: own ones only; the other seller's stays active
  const d = ok(await sara.req("POST", "/api/market/v6/listings/bulk", { ids: [mine[1], L.o], action: "delete" }));
  assert.deepEqual(d.done, [mine[1]]);
  assert.equal((await db().get("SELECT status FROM market_listings WHERE id=$1", [L.o])).status, "active");
});

test("M5-2 added no migration: 107 is followed only by M5-4's 108_market_stock and M5-5's 109_market_order_events", async () => {
  const fs = require("node:fs"),
    path = require("node:path");
  const files = fs
    .readdirSync(path.join(__dirname, "..", "migrations"))
    .filter(f => /^\d+_/.test(f))
    .sort();
  assert.deepEqual(files.slice(files.indexOf("107_market_v6.js")), ["107_market_v6.js", "108_market_stock.js", "109_market_order_events.js", "110_erasure_lease_digital_retention.js"]); // v2.211 «M5-4», v2.212 «M5-5» (both approved), v2.212.1 erasure/retention (not a market migration)
});
