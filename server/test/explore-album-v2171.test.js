/* v2.171 «استكشف — ألبوم مشرق» (services/explore-album.js, migration 095).
 * • GET /api/explore/cover — 3–5 stories of the day: pictures first, one per author first, generated topic cover when a post has
 *   no usable image, author + read time + headline, the issue number (days since EXPLORE_ISSUE_EPOCH), blocks and privacy respected.
 * • GET /api/explore/foryou?album=1 — the bento: lead / small / two tall / photo post (never a cover story), «رائد مميز» (a real
 *   member, never the viewer), «مجتمع مقترح لك» (public, not joined), the viewer's guide (null for guests).
 * • «دليل الرائد» — GET /api/explore/guide (members only), progress detected from what the member did and stored per member;
 *   PUT /api/explore/guide/:step marks «أمّن حسابك»; an unknown step is 404; migration 095 is additive and reversible.
 * Runs on SQLite and on PostgreSQL (TEST_DATABASE_URL). */
process.env.SMTP_URL = "memory:";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { id } = require("../lib/core");
const Album = require("../services/explore-album");
let H, db, V; const W = [];
const mk = async (handle, name) => { H.app.ctx.rl.w.clear(); const c = new H.Client(); await c.req("POST", "/api/auth/register", { name: name || "عضو " + handle, handle, password: "secret123" }); c.id = (await c.req("GET", "/api/me")).user.id; return c; };
async function seed(author, text, o = {}) {
  const pid = id("p"), at = new Date(Date.now() - (o.ageMin || 0) * 60e3).toISOString();
  await db.run("INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,data,created_at) VALUES($1,$2,$3,$4,$5,$6,'ar',$7,'published',$8,$9)",
    [pid, author, o.type || "post", o.title || null, text, o.topic || null, o.visibility || "public", o.data || {}, at]);
  return pid;
}
const fresh = () => { H.app.ctx.cache.del("xalbum:"); H.app.ctx.cache.del("xpioneer:"); };

test.before(async () => {
  H = await boot(); db = H.app.ctx.db;
  V = await mk("al_viewer", "قارئة الألبوم");
  for (let i = 0; i < 6; i++) W.push(await mk("al_w" + i, ["سلمان القحطاني", "نورة الحربي", "فهد الدوسري", "ريم الغامدي", "هيا الزهراني", "خالد"][i]));
});
test.after(() => H.app.close());

test("issue number and headline helpers", () => {
  const e = Date.parse(process.env.EXPLORE_ISSUE_EPOCH || "2026-10-16T00:00:00Z");
  assert.equal(Album.issueOf(e + 3600e3), 1, "launch day is issue 1");
  assert.equal(Album.issueOf(e + 46 * 864e5 + 60e3), 47);
  const w = Album.words({ title: null, text: "من فنجان قهوة إلى متجر صغير. وبعدها جاء الرواد كل خميس #ريادة" });
  assert.equal(w.title, "من فنجان قهوة إلى متجر صغير.");
  assert.match(w.excerpt, /وبعدها جاء الرواد/);
  assert.deepEqual(Album.picOf({ data: { images: ["/media/abcdef1234.webp"] } }), { src: "/media/abcdef1234.webp" });
  assert.deepEqual(Album.picOf({ data: { cover: "/assets/explore/img/cafe-m.webp" } }), { key: "cafe" });
  assert.equal(Album.picOf({ data: { media: "linear-gradient(135deg,#111,#222)" } }), null, "a gradient is not a picture");
});

test("cover: 3–5 stories, pictures first, one per author, generated covers as fallback, blocks respected", async () => {
  const withPic = [];
  for (let i = 0; i < 3; i++) withPic.push(await seed(W[i].id, `قصة مصورة رقم ${i} عن رواد الحي وتجاربهم مع المتاجر الصغيرة`, { topic: "startups", ageMin: 30 + i, data: { images: [`/media/photo${i}abcdef.webp`] } }));
  const plain = await seed(W[3].id, "مقال بلا صورة عن تعلم البرمجة خطوة بخطوة للمبتدئين في الحي", { topic: "dev", type: "article", title: "تعلم البرمجة خطوة بخطوة", ageMin: 10 });
  const second = await seed(W[0].id, "قصة ثانية من نفس الكاتب عن السوق القديم وأهله الطيبين", { ageMin: 5, data: { images: ["/media/second0abcdef.webp"] } });
  const priv = await seed(W[4].id, "منشور للمتابعين فقط لا يجب أن يظهر في الغلاف أبداً", { visibility: "followers", ageMin: 1, data: { images: ["/media/privateabcdef.webp"] } });
  const blockedP = await seed(W[5].id, "منشور من حساب محظور لا يجب أن يظهر في الغلاف للقارئة", { ageMin: 2, data: { images: ["/media/blockedabcdef.webp"] } });
  await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ blocked: [W[5].id] }, V.id]);
  fresh();
  const r = await V.req("GET", "/api/explore/cover");
  assert.equal(r.status, 200, r.error);
  assert.equal(r.issue, Album.issueOf());
  assert.ok(r.stories.length >= 3 && r.stories.length <= 5, "3–5 stories: " + r.stories.length);
  const ids = r.stories.map((s) => s.id);
  assert.ok(!ids.includes(priv), "followers-only post stays out");
  assert.ok(!ids.includes(blockedP), "a blocked author stays out");
  for (const p of withPic) assert.ok(ids.includes(p), "image posts make the cover");
  const au = r.stories.map((s) => s.author.id), distinct = new Set(au).size;
  assert.equal(new Set(au.slice(0, distinct)).size, distinct, "one story per author before anyone's second one");
  assert.ok(ids.includes(second) || ids.includes(withPic[0]), "the author's strongest story is in");
  const head = r.stories.slice(0, distinct), firstNoPic = head.findIndex((s) => !s.img.src), lastPic = head.map((s) => !!s.img.src).lastIndexOf(true);
  assert.ok(firstNoPic === -1 || firstNoPic > lastPic, "stories with a picture come first");
  const art = r.stories.find((s) => s.id === plain);
  assert.ok(art, "a strong story without a picture still makes the cover");
  assert.deepEqual(art.img, { key: "dev", generated: true }, "no picture → the generated cover of its topic");
  assert.equal(art.title, "تعلم البرمجة خطوة بخطوة"); assert.ok(art.readMin >= 1); assert.equal(art.topicName, "البرمجة"); assert.equal(art.icon, "tech");
  const s0 = r.stories[0];
  assert.ok(s0.author && s0.author.id && s0.author.name && s0.author.handle, "author on every story");
  assert.ok(s0.headline.length <= 43, "the cover headline fits two lines");
  assert.ok(!JSON.stringify(r).match(/π|Pi\s?\d|\d+\s?Pi\b/), "no Pi price anywhere");
  const guest = await new H.Client().req("GET", "/api/explore/cover");
  assert.equal(guest.status, 200); assert.ok(guest.stories.some((s) => s.id === blockedP), "the day's pick is shared; blocks are per viewer");
  const again = await V.req("GET", "/api/explore/cover");
  assert.deepEqual(again.stories.map((s) => s.id), ids, "the same cover all day");
});

test("album (foryou?album=1): bento parts, never a cover story, pioneer, suggested community, guide", async () => {
  for (let i = 0; i < 6; i++) await seed(W[i % 5].id, `قصة إضافية ${i} للألبوم عن مدن الرواد وحكاياتهم الجميلة`, { ageMin: 60 + i, topic: i % 2 ? "learn" : null, data: i < 3 ? { images: [`/media/extra${i}abcdef.webp`] } : {} });
  for (const u of W.slice(0, 3)) await u.req("PUT", "/api/follows/" + W[3].id).catch(() => null);
  await db.run("INSERT INTO reactions(target,user_id,type,at) SELECT id, $1, 'like', $2 FROM posts WHERE author=$3", [W[0].id, new Date().toISOString(), W[3].id]);
  const cid = "c_al_" + Date.now();
  await db.run("INSERT INTO communities(id,name,descr,topic,type,color,owner,rules,settings,created_at) VALUES($1,$2,$3,$4,'public',$5,$6,$7,$8,$9)", [cid, "رواد جدة", "لقاءات شهرية وتبادل خبرات", "startups", "#13c4a3", W[1].id, [], {}, new Date().toISOString()]);
  await db.run("INSERT INTO memberships(community,user_id,role,joined_at) VALUES($1,$2,'owner',$3)", [cid, W[1].id, new Date().toISOString()]);
  fresh();
  const cover = (await V.req("GET", "/api/explore/cover")).stories.map((s) => s.id);
  const r = await V.req("GET", "/api/explore/foryou?album=1&limit=1");
  assert.equal(r.status, 200, r.error);
  const a = r.album; assert.ok(a, "album on the first page");
  const parts = [a.lead, a.mini, ...a.tall, a.post].filter(Boolean);
  assert.ok(a.lead && a.mini && a.tall.length === 2 && a.post, "lead, small, two tall and a photo post");
  for (const p of parts) assert.ok(!cover.includes(p.id), "never a cover story again");
  assert.equal(new Set(parts.map((p) => p.id)).size, parts.length, "no story twice");
  assert.ok(a.post.img.src, "the photo post has a real picture");
  assert.ok(a.pioneer && a.pioneer.id !== V.id && a.pioneer.name, "a real member, never the viewer");
  assert.equal(typeof a.pioneer.followers, "number"); assert.equal(typeof a.pioneer.posts, "number");
  assert.ok(a.community && a.community.name, "a suggested community");
  assert.equal(a.community.id, cid); assert.ok(a.community.members >= 1);
  assert.ok(a.guide && a.guide.total === 5, "the viewer's guide");
  await V.req("POST", `/api/communities/${cid}/join`, { acceptRules: true });
  const r2 = await V.req("GET", "/api/explore/foryou?album=1&limit=1");
  assert.notEqual(r2.album.community?.id, cid, "a community you joined is no longer suggested");
  const g = await new H.Client().req("GET", "/api/explore/foryou?album=1&limit=1");
  assert.equal(g.status, 200); assert.equal(g.album.guide, null, "guests have no guide");
  const p2 = await V.req("GET", "/api/explore/foryou?album=1&limit=1&cursor=1");
  assert.equal(p2.album, undefined, "only the first page carries the album");
});

test("«دليل الرائد»: members only, detected steps stored per member, «أمّن حسابك» marked, unknown step 404", async () => {
  const G = await new H.Client().req("GET", "/api/explore/guide");
  assert.equal(G.status, 401);
  const N = await mk("al_new", "رائد جديد");
  let g = await N.req("GET", "/api/explore/guide");
  assert.equal(g.status, 200, g.error);
  assert.deepEqual(g.steps.map((s) => s.key), ["profile", "topics", "community", "post", "security"]);
  assert.equal(g.done, 0); assert.equal(g.next, "profile");
  for (const t of ["ai", "dev", "pi"]) await N.req("PUT", "/api/follows/topic/" + t);
  await seed(N.id, "أول منشور لي في مجتمع بلس");
  g = await N.req("GET", "/api/explore/guide");
  assert.deepEqual(g.steps.filter((s) => s.done).map((s) => s.key), ["topics", "post"]);
  assert.equal(g.done, 2); assert.equal(g.next, "profile");
  const stored = (await db.all("SELECT step FROM explore_guide WHERE user_id=$1 ORDER BY step", [N.id])).map((r) => r.step);
  assert.deepEqual(stored, ["post", "topics"], "progress is stored per member");
  await db.run("DELETE FROM topic_follows WHERE user_id=$1", [N.id]);
  g = await N.req("GET", "/api/explore/guide");
  assert.ok(g.steps.find((s) => s.key === "topics").done, "a finished step stays finished");
  const m = await N.req("PUT", "/api/explore/guide/security");
  assert.equal(m.status, 200); assert.ok(m.steps.find((s) => s.key === "security").done); assert.equal(m.done, 3);
  const auto = await N.req("PUT", "/api/explore/guide/community");
  assert.equal(auto.status, 200); assert.ok(!auto.steps.find((s) => s.key === "community").done, "auto steps are detected, not self-declared");
  const bad = await N.req("PUT", "/api/explore/guide/nope");
  assert.equal(bad.status, 404);
  const other = await V.req("GET", "/api/explore/guide");
  assert.ok(!other.steps.find((s) => s.key === "security").done, "progress belongs to one member");
});

test("migration 095 is additive and reversible", async () => {
  const mig = require("../lib/migrations");
  const later = (await db.all("SELECT id FROM schema_migrations WHERE id > '095_explore_guide' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db, later.length + 1), [...[...later].reverse(), "095_explore_guide"]);
  await assert.rejects(db.all("SELECT 1 FROM explore_guide"));
  assert.deepEqual(await mig.up(db), ["095_explore_guide", ...later]);
  assert.deepEqual(await db.all("SELECT * FROM explore_guide WHERE user_id='nobody'"), []);
});
