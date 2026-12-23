/* v2.173 «استكشف — ملفات الأسبوع» (services/explore-collections.js, migration 097).
 * • GET /api/explore/collections — members only; this ISO week (Riyadh) with its issue number and range; the weekly auto-build
 *   («جمعناه لك») from the week's strong and rising topic; editorial first; «لك» on an auto collection of a liked topic; hidden
 *   topics leave the shelf, pinned ones lead the auto collections.
 * • Staff editor (GET/POST/PUT /api/admin/explore/collections): staff only, validated chapters, draft → published.
 * • GET /api/explore/collections/:id — resolved pages (a blocked author's story is skipped), editor, readers, next; read progress.
 * • Follow / save (POST/DELETE), a `collection_update` notification when stories are added, «محفوظاتي» and the archive by week
 *   and by topic; rate limits; migration 097 additive and reversible; no Pi price anywhere.
 * Runs on SQLite and on PostgreSQL (TEST_DATABASE_URL). */
process.env.SMTP_URL = "memory:";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { id } = require("../lib/core");
const XC = require("../services/explore-collections");
let H, db, V, A; const P = {};
const mk = async (handle, name, interests) => {
  H.app.ctx.rl.w.clear(); const c = new H.Client();
  await c.req("POST", "/api/auth/register", { name: name || "عضو " + handle, handle, password: "secret123" });
  c.id = (await c.req("GET", "/api/me")).user.id;
  if (interests) await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ onboarded: true, interests }, c.id]);
  return c;
};
async function post(author, text, o = {}) {
  const pid = id("p"), at = new Date(Date.now() - (o.ageMin || 0) * 60e3).toISOString();
  await db.run("INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,data,created_at) VALUES($1,$2,'post',NULL,$3,$4,'ar','public','published',$5,$6)", [pid, author, text, o.topic || null, o.data || {}, at]);
  return pid;
}
const get = async (c, path) => { H.app.ctx.rl.w.clear(); return c.req("GET", path); };
const PI_PRICE = /\d\s*(Pi|π)\b|(Pi|π)\s*\d/;

test.before(async () => {
  H = await boot(); db = H.app.ctx.db;
  await mk("xc_first", "أول حساب"); // the first account becomes the admin
  V = await mk("xc_viewer", "قارئة", ["games", "design"]);
  A = await mk("xc_staff", "محرّرة"); await db.run("UPDATE users SET role='admin', badge='محرّرة' WHERE id=$1", [A.id]);
  for (const k of ["gamer", "maker", "blocked", "baker"]) P[k] = await mk("xc_" + k, "رائد " + k, ["games"]);
  const prefs = (await db.get("SELECT prefs FROM users WHERE id=$1", [V.id])).prefs;
  await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ ...prefs, blocked: [P.blocked.id] }, V.id]);
  // this week's rising topic: games (5 posts, one with a photo, reactions); last week: one
  P.g = [];
  for (let i = 0; i < 4; i++) P.g.push(await post(i % 2 ? P.maker.id : P.gamer.id, `لعبة صغيرة رقم ${i + 1} بناها الرواد في ليلة واحدة وجرّبها الجميع`, { topic: "games", ageMin: 30 + i, data: i === 0 ? { images: ["/media/xcgameabc1.webp"] } : {} }));
  for (const u of [P.maker, P.baker]) await db.run("INSERT INTO reactions(target,user_id,type,at) VALUES($1,$2,'like',$3)", [P.g[0], u.id, new Date().toISOString()]);
  await post(P.gamer.id, "لعبة من الأسبوع الماضي عن الرواد", { topic: "games", ageMin: 9 * 24 * 60 });
});
test.after(() => H.app.close());

test("shelf: members only, this ISO week, the weekly auto-build from the rising topic, «لك» for a liked topic, no Pi price", async () => {
  assert.equal((await new H.Client().req("GET", "/api/explore/collections")).status, 401);
  const r = await get(V, "/api/explore/collections");
  assert.equal(r.status, 200, r.error);
  const w = XC.weekOf();
  assert.equal(r.week, w.key); assert.equal(r.issue, w.issue); assert.equal(r.from, w.from); assert.equal(r.to, w.to);
  assert.match(r.week, /^\d{4}-W\d{2}$/); assert.equal(r.staff, false);
  const auto = r.items.find((x) => x.kind === "auto" && x.topic === "games");
  assert.ok(auto, "an auto collection for the rising topic");
  assert.equal(auto.tag, "for", "«لك»: the viewer likes games"); assert.ok(auto.stories >= 3); assert.ok(auto.minutes >= auto.stories);
  assert.ok(auto.title && auto.titleEn, "Arabic + English title");
  assert.deepEqual(auto.img, { src: "/media/xcgameabc1.webp" }, "the cover is the strongest story's photo");
  const again = await get(V, "/api/explore/collections");
  assert.equal(again.items.filter((x) => x.kind === "auto").length, r.items.filter((x) => x.kind === "auto").length, "built once a week");
  assert.ok(!PI_PRICE.test(JSON.stringify(r)), "no Pi price");
});

test("reader: pages resolved for the viewer, readers, read progress, next", async () => {
  const auto = (await get(V, "/api/explore/collections")).items.find((x) => x.kind === "auto");
  const c = await get(V, "/api/explore/collections/" + auto.id);
  assert.equal(c.status, 200, c.error);
  const types = c.pages.map((p) => p.type);
  assert.ok(types.includes("story") && types.includes("pioneer"), types.join());
  const st = c.pages.find((p) => p.type === "story");
  assert.ok(st.title && st.author && st.author.name && st.readMin >= 1);
  const pio = c.pages.find((p) => p.type === "pioneer");
  assert.ok(pio.user.id && pio.facts.length === 3, "a pioneer spotlight with three facts");
  assert.equal(c.readers, 1); assert.equal(c.page, 0);
  const r = await V.req("POST", `/api/explore/collections/${auto.id}/read`, { page: 3 }); assert.equal(r.page, 3);
  assert.equal((await get(V, "/api/explore/collections/" + auto.id)).page, 3, "the last page reached");
  assert.equal((await get(V, "/api/explore/collections/nope")).status, 404);
  assert.equal((await new H.Client().req("GET", "/api/explore/collections/" + auto.id)).status, 401);
});

test("staff editor: staff only, validated chapters, draft → published, editorial first, a blocked author's story is skipped", async () => {
  assert.equal((await V.req("GET", "/api/admin/explore/collections")).status, 403);
  assert.equal((await V.req("POST", "/api/admin/explore/collections", { title: "ملف" })).status, 403);
  H.app.ctx.rl.w.clear();
  const list = await A.req("GET", "/api/admin/explore/collections"); assert.equal(list.status, 200, list.error); assert.ok(list.topics.length >= 8 && list.colors.length >= 6);
  const pBlocked = await post(P.blocked.id, "قصة من حساب محظور لا تظهر للقارئة أبداً في الملف", { topic: "games", ageMin: 5 });
  assert.equal((await A.req("POST", "/api/admin/explore/collections", { title: "ملف", chapters: [{ type: "video" }] })).status, 400, "unknown chapter type");
  assert.equal((await A.req("POST", "/api/admin/explore/collections", { title: "ملف", chapters: [{ type: "story", ref: "p_nope" }] })).status, 400, "unknown post");
  assert.equal((await A.req("POST", "/api/admin/explore/collections", { title: "ملف", cover: "https://evil.example/x.png" })).status, 400, "only app pictures");
  assert.equal((await A.req("POST", "/api/admin/explore/collections", { title: "ملف", status: "published", chapters: [] })).status, 400, "a published collection needs a chapter");
  const d = await A.req("POST", "/api/admin/explore/collections", { title: "قصص نجاح من الرواد", titleEn: "Pioneer success stories", topic: "startups", color: "#d0245f", cover: "founder", pos: "60% 30%", note: "جمعنا لكم هذا الأسبوع حكايات بدأت بفكرة صغيرة.",
    chapters: [{ type: "story", ref: P.g[1], data: { pull: "«لم أخطط لشيء كبير»" } }, { type: "story", ref: pBlocked }, { type: "pioneer", ref: "@xc_baker", data: { facts: [{ v: 3, u: "years" }, { v: 120, u: "orders", plus: true }, { v: 4800, u: "followers" }] } },
      { type: "quote", data: { text: "النجاح خطوات صغيرة نكرّرها كل يوم.", name: "فهد", line: "تاجر · الأحساء", avatar: "/assets/explore/img/av-fahad.webp" } }, { type: "photo", data: { img: "camp", caption: "ليلة نجوم", credit: "عدسة: ماجد" } }] });
  assert.equal(d.status, 200, d.error); assert.equal(d.kind, "editorial"); assert.equal(d.status === 200 && d.chapters.length, 5);
  assert.equal(d.chapters[2].ref, P.baker.id, "a pioneer by handle is stored by id");
  P.ed = d.id;
  assert.ok(!(await get(V, "/api/explore/collections")).items.some((x) => x.id === d.id), "a draft is not on the shelf");
  const pub = await A.req("PUT", "/api/admin/explore/collections/" + d.id, { status: "published" }); assert.equal(pub.state, "published");
  const r = await get(V, "/api/explore/collections");
  assert.equal(r.items[0].id, d.id, "editorial first"); assert.equal(r.items[0].tag, "new"); assert.equal(r.items[0].kind, "editorial");
  const c = await get(V, "/api/explore/collections/" + d.id);
  assert.equal(c.pages.length, 4, "the blocked author's story is skipped"); assert.ok(!JSON.stringify(c).includes("حساب محظور"));
  assert.equal(c.editor.name, "محرّرة"); assert.equal(c.note, "جمعنا لكم هذا الأسبوع حكايات بدأت بفكرة صغيرة.");
  assert.deepEqual(c.pages[1].facts[1], { v: 120, u: "orders", plus: true });
  assert.deepEqual(c.pages[3].img, { key: "camp" });
  assert.ok(c.next && c.next.id !== d.id, "the next collection");
  assert.equal((await get(A, "/api/explore/collections")).staff, true);
});

test("follow + save: notification when stories are added, «محفوظاتي», archive by week and by topic", async () => {
  let r = await V.req("POST", `/api/explore/collections/${P.ed}/follow`); assert.equal(r.following, true);
  r = await V.req("POST", `/api/explore/collections/${P.ed}/save`); assert.equal(r.saved, true);
  const cur = await A.req("GET", "/api/admin/explore/collections/" + P.ed);
  const p2 = await post(P.maker.id, "قصة جديدة تُضاف إلى الملف بعد متابعته مباشرة", { topic: "startups" });
  H.app.ctx.rl.w.clear();
  const up = await A.req("PUT", "/api/admin/explore/collections/" + P.ed, { chapters: [...cur.chapters, { type: "story", ref: p2 }] });
  assert.equal(up.state, "published", up.error);
  const n = await db.all("SELECT kind, ref FROM notifications WHERE user_id=$1 AND kind='collection_update'", [V.id]);
  assert.equal(n.length, 1, "followers are told"); assert.equal(n[0].ref, P.ed);
  assert.equal(require("../lib/notify-lib").hrefFor({ kind: "collection_update", ref: P.ed }), "/#/explore/c/" + P.ed);
  const s = await get(V, "/api/explore/collections");
  assert.ok(s.items.find((x) => x.id === P.ed).following && s.items.find((x) => x.id === P.ed).saved);
  const sv = await get(V, "/api/explore/collections/archive?by=saved");
  assert.equal(sv.by, "saved"); assert.deepEqual(sv.groups[0].items.map((x) => x.id), [P.ed], "«محفوظاتي» includes this week");
  // an earlier week
  const w1 = XC.weekByKey(XC.weekOf(Date.now() - 7 * 864e5).key), at = new Date(Date.parse(w1.start) + 864e5).toISOString();
  await db.run("INSERT INTO explore_collections(id,week,kind,status,title,topic,color,cover,data,created_at,updated_at,published_at) VALUES('xc_old',$1,'editorial','published','ليالي الرواد في الصحراء','games','#ff8a3d','camp',$2,$3,$3,$3)", [w1.key, {}, at]);
  await db.run("INSERT INTO explore_collection_chapters(collection_id,idx,type,ref,data,added_at) VALUES('xc_old',0,'photo',NULL,$1,$2)", [{ img: "camp", caption: "ليلة" }, at]);
  const wk = await get(V, "/api/explore/collections/archive?by=week");
  assert.equal(wk.groups[0].week, w1.key); assert.equal(wk.groups[0].issue, w1.issue); assert.equal(wk.groups[0].items[0].id, "xc_old");
  assert.ok(!wk.groups.some((g) => g.week === XC.weekOf().key), "this week is on the shelf, not in the archive");
  const tp = await get(V, "/api/explore/collections/archive?by=topic");
  assert.equal(tp.groups[0].topic, "games"); assert.equal(tp.groups[0].name, "الألعاب"); assert.equal(tp.groups[0].nameEn, "Games");
  r = await V.req("DELETE", `/api/explore/collections/${P.ed}/save`); assert.equal(r.saved, false);
  r = await V.req("DELETE", `/api/explore/collections/${P.ed}/follow`); assert.equal(r.following, false);
  assert.deepEqual((await get(V, "/api/explore/collections/archive?by=saved")).groups, []);
  assert.equal((await V.req("POST", "/api/explore/collections/nope/follow")).status, 404);
});

test("phase-2 signals: a hidden topic leaves the shelf, a pinned one leads the auto collections", async () => {
  H.app.ctx.rl.w.clear();
  await db.run("INSERT INTO explore_collections(id,week,kind,status,title,topic,color,cover,data,created_at,updated_at,published_at) VALUES('xc_auto2',$1,'auto','published','دليل الرائد الجديد','learn','#ffd447','mentor',$2,$3,$3,$3)", [XC.weekOf().key, {}, new Date().toISOString()]);
  await db.run("INSERT INTO explore_collection_chapters(collection_id,idx,type,ref,data,added_at) VALUES('xc_auto2',0,'photo',NULL,$1,$2)", [{ img: "mentor", caption: "دليل" }, new Date().toISOString()]);
  let s = await get(V, "/api/explore/collections"); const autos = s.items.filter((x) => x.kind === "auto").map((x) => x.id);
  assert.equal(autos[0] !== "xc_auto2", true, "games (liked) leads learn");
  assert.equal(s.items.find((x) => x.id === "xc_auto2").tag, "new");
  await V.req("PUT", "/api/explore/topics/prefs", { slug: "learn", state: "pin" });
  s = await get(V, "/api/explore/collections"); assert.equal(s.items.filter((x) => x.kind === "auto")[0].id, "xc_auto2", "pinned leads");
  H.app.ctx.rl.w.clear(); await V.req("PUT", "/api/explore/topics/prefs", { slug: "games", state: "hide" });
  s = await get(V, "/api/explore/collections"); assert.ok(!s.items.some((x) => x.topic === "games"), "a hidden topic leaves the shelf");
  H.app.ctx.rl.w.clear(); await V.req("PUT", "/api/explore/topics/prefs", { slug: "games", state: "none" }); await V.req("PUT", "/api/explore/topics/prefs", { slug: "learn", state: "none" });
});

test("rate limits: reads and follows", async () => {
  const R = await mk("xc_rate", "سريع", ["ai"]);
  H.app.ctx.rl.w.clear(); let last;
  for (let i = 0; i < 61; i++) last = await R.req("GET", "/api/explore/collections/archive");
  assert.equal(last.status, 429);
  H.app.ctx.rl.w.clear();
  for (let i = 0; i < 61; i++) last = await R.req(i % 2 ? "DELETE" : "POST", `/api/explore/collections/${P.ed}/save`);
  assert.equal(last.status, 429); H.app.ctx.rl.w.clear();
});

test("migration 097 is additive and reversible", async () => {
  const mig = require("../lib/migrations");
  const later = (await db.all("SELECT id FROM schema_migrations WHERE id > '097_explore_collections' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db, later.length + 1), [...[...later].reverse(), "097_explore_collections"]);
  for (const t of ["explore_collections", "explore_collection_chapters", "explore_collection_follows", "explore_collection_saves", "explore_collection_reads"]) await assert.rejects(db.all(`SELECT 1 FROM ${t}`));
  assert.ok(await db.get("SELECT 1 x FROM explore_feedback LIMIT 1").then(() => true), "096 untouched");
  assert.deepEqual(await mig.up(db), ["097_explore_collections", ...later]);
  assert.deepEqual(await db.all("SELECT * FROM explore_collections WHERE id='nobody'"), []);
});
