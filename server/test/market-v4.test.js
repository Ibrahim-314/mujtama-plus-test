/* v2.200 «السوق v4»: search suggestions (titles + stores, active only, min 2 chars), recently viewed cards (fresh, ordered, removed/paused
 * dropped, junk ids ignored), seller response times on the item extras (median reply / ship hours, member since). */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const DAY = 864e5;
let H, sara, omar;
const db = () => H.app.ctx.db;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "متجر " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
async function upload(c) {
  H.app.ctx.rl.w.clear();
  const r = await fetch(H.base + "/api/media", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "image/png", Cookie: c.cookie }, body: PNG });
  const j = await r.json(); assert.equal(r.status, 200, j.error); return j.media;
}
const base = (imgs, extra = {}) => ({ kind: "product", title: "سماعة لاسلكية بعزل الضوضاء", description: "سماعة نظيفة مع الشاحن والعلبة الأصلية", price: 12.5, category: "electronics", condition: "used", quantity: 2, images: imgs, location: "جدة", delivery: "shipping", ...extra });
const ok = (r, m) => { assert.equal(r.status, 200, (m || "") + " " + r.status + " " + r.error); return r; };

test.before(async () => {
  H = await boot({ marketOpts: { jobs: false } });
  H.Client.prototype.req = async function (method, path, body) {
    const r = await fetch(H.base + path, { method, headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Cookie: this.cookie, Origin: H.base }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie"); if (sc) this.cookie = sc.split(";")[0];
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    return { ...j, status: r.status };
  };
  sara = await mk("v4_sara"); omar = await mk("v4_omar");
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

const L = {};
test("suggest: titles + stores that contain the text, active only", async () => {
  L.a = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id]))).listing.id;
  L.b = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "سماعة رأس للألعاب" }))).listing.id;
  L.c = ok(await sara.req("POST", "/api/market/listings", base([(await upload(sara)).id], { title: "مصباح مكتب خشبي", category: "home" }))).listing.id;
  const s = ok(await omar.req("GET", "/api/market/plus/suggest?q=" + encodeURIComponent("سماعة")));
  assert.equal(s.titles.length, 2); assert.ok(s.titles.every((t) => t.includes("سماعة")));
  assert.deepEqual(ok(await omar.req("GET", "/api/market/plus/suggest?q=" + encodeURIComponent("س"))).titles, []);
  assert.deepEqual(ok(await omar.req("GET", "/api/market/plus/suggest")).titles, []);
  const st = ok(await omar.req("GET", "/api/market/plus/suggest?q=v4_sa"));
  assert.equal(st.sellers.length, 1); assert.equal(st.sellers[0].handle, "v4_sara"); assert.equal(st.sellers[0].password, undefined);
  ok(await sara.req("PATCH", `/api/market/listings/${L.b}`, { status: "paused" }));
  assert.equal(ok(await omar.req("GET", "/api/market/plus/suggest?q=" + encodeURIComponent("سماعة"))).titles.length, 1);
  // LIKE wildcards are stripped, not matched
  assert.deepEqual(ok(await omar.req("GET", "/api/market/plus/suggest?q=%25%25")).titles, []);
  // guests can use it too
  const g = await fetch(H.base + "/api/market/plus/suggest?q=" + encodeURIComponent("مصباح"), { headers: { "X-Requested-With": "mujtama" } });
  assert.equal(g.status, 200); assert.equal((await g.json()).titles.length, 1);
});

test("recent: fresh cards in the given order, paused/removed and junk ids dropped", async () => {
  const r = ok(await omar.req("GET", `/api/market/plus/recent?ids=${L.c},${L.a},${L.b},bad%20id,${L.c},nope`));
  assert.deepEqual(r.items.map((x) => x.id), [L.c, L.a]);
  assert.equal(typeof r.items[0].price, "number"); assert.ok(r.items[0].title);
  assert.deepEqual(ok(await omar.req("GET", "/api/market/plus/recent")).items, []);
  const many = Array.from({ length: 40 }, (_, i) => "ml_x" + i).join(",");
  assert.deepEqual(ok(await omar.req("GET", "/api/market/plus/recent?ids=" + many)).items, []);
});

test("item extras: seller response times (median reply / ship hours) + member since", async () => {
  let x = ok(await omar.req("GET", `/api/market/plus/listing/${L.a}`));
  assert.ok(x.sellerStats); assert.equal(x.sellerStats.replyHours, null); assert.equal(x.sellerStats.shipHours, null); assert.ok(x.sellerStats.since);
  const t0 = Date.now() - 5 * DAY, iso = (h) => new Date(t0 + h * 36e5).toISOString();
  for (const [i, hrs] of [[1, 2], [2, 3], [3, 10]].entries()) await db().run("INSERT INTO market_questions(id,listing_id,asker_id,seller_id,text,answer,answered_at,created_at) VALUES($1,$2,$3,$4,'سؤال؟','جواب',$5,$6)", ["mq_v4_" + i, L.a, omar.id, sara.id, iso(hrs[1]), iso(0)]);
  for (const [i, hrs] of [20, 30].entries()) await db().run("INSERT INTO market_orders(id,listing_id,buyer_id,seller_id,title,qty,unit_price,total,status,created_at,updated_at,paid_at,shipped_at) VALUES($1,$2,$3,$4,'t',1,1,1,'shipped',$5,$5,$5,$6)", ["mo_v4_" + i, L.a, omar.id, sara.id, iso(0), iso(hrs)]);
  x = ok(await omar.req("GET", `/api/market/plus/listing/${L.a}`));
  assert.equal(x.sellerStats.replyHours, 3); assert.equal(x.sellerStats.shipHours, 20);
  const svc = H.app.ctx.services["market-plus"] || H.app.ctx.services.marketPlus;
  if (svc?.sellerStats) assert.equal((await svc.sellerStats("nobody")).replyHours, null);
});

test("search: a partial word finds the listing (plain match merged with the engine), suggestions agree", async () => {
  const r = ok(await omar.req("GET", "/api/market/listings?q=" + encodeURIComponent("لاسلكية بعزل")));
  assert.ok(r.items.some((x) => x.id === L.a), "full phrase");
  const t = ok(await omar.req("GET", "/api/market/plus/suggest?q=" + encodeURIComponent("مصبا"))).titles[0];
  assert.ok(ok(await omar.req("GET", "/api/market/listings?q=" + encodeURIComponent(t))).items.some((x) => x.id === L.c), "suggested title searches back to its listing");
});
