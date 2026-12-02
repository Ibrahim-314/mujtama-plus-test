/* v2.170 «استكشف — المجلة الحية»: the live explore endpoints.
 * • GET /api/explore — + heroes (top 3 with the people talking), rising (never empty when there are trends), live rooms / newest
 *   article for the ticker, active members per community; every trend carries a 12-hour sparkline, momentum and its move since the
 *   previous snapshot (delta / isNew).
 * • GET /api/explore/pulse — light heartbeat: live counters of the top 3 tags, ranked list with deltas, rising, rooms, newest article.
 * • GET /api/explore/foryou — paginated «لك» (cursor/limit): followed topics & tags first, no author twice in a row, blocks, mutes,
 *   muted words and private posts respected like every feed; guests get public posts.
 * Runs on SQLite and on PostgreSQL (TEST_DATABASE_URL). */
process.env.SMTP_URL = "memory:";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { id } = require("../lib/core");
const { momentum } = require("../services/trends");
let H, db, ADM, V, W1, W2, W3;
const mk = async (handle, name) => { H.app.ctx.rl.w.clear(); const c = new H.Client(); await c.req("POST", "/api/auth/register", { name: name || "عضو " + handle, handle, password: "secret123" }); c.id = (await c.req("GET", "/api/me")).user.id; return c; };
async function seed(author, text, o = {}) {
  const pid = id("p"), at = o.at || new Date(Date.now() - (o.ageMin || 0) * 60e3).toISOString();
  await db.run("INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,community,location,created_at) VALUES($1,$2,$3,$4,$5,$6,'ar',$7,'published',$8,$9,$10)",
    [pid, author, o.type || "post", o.title || null, text, o.topic || null, o.visibility || "public", o.community || null, o.location || null, at]);
  for (const tag of (text.match(/#[\p{L}\p{N}_]+/gu) || []).map(t => t.slice(1).replace(/^ال/, "").toLowerCase())) await db.run("INSERT INTO post_hashtags(post_id,tag,created_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [pid, tag, at]);
  return pid;
}
const recompute = async () => { const r = await ADM.req("POST", "/api/admin/trends/recompute"); assert.equal(r.status, 200, r.error); H.app.ctx.cache.del("xpulse:"); H.app.ctx.cache.del("xlive:"); };

test.before(async () => {
  H = await boot(); db = H.app.ctx.db;
  ADM = await mk("x_admin", "المشرف"); await db.run("UPDATE users SET role='admin' WHERE id=$1", [ADM.id]);
  V = await mk("x_viewer", "قارئ الاستكشاف"); W1 = await mk("x_w1", "كاتبة أولى"); W2 = await mk("x_w2", "كاتب ثانٍ"); W3 = await mk("x_w3", "كاتبة ثالثة");
});
test.after(() => H.app.close());

test("momentum: last 3 hours against the 9 before them", () => {
  assert.equal(momentum([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 1);
  assert.ok(momentum([0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 5, 6]) > 3, "a burst in the last hours rises");
  assert.ok(momentum([5, 5, 5, 5, 5, 5, 5, 5, 5, 0, 0, 0]) < 1, "a tag that went quiet falls");
  assert.equal(momentum(null), 1);
});

test("explore + pulse: sparkline, momentum, rank moves, new entries, heroes with voices, live rooms and newest article", async () => {
  const ws = [W1, W2, W3];
  // #موسم_الرياض: busy, mostly in the last 3 hours; #كشتة: steady through the day
  for (let i = 0; i < 6; i++) await seed(ws[i % 3].id, `ليلة رائعة في البوليفارد ${i} #موسم_الرياض`, { ageMin: 10 + i * 20 });
  for (let i = 0; i < 4; i++) await seed(ws[i % 3].id, `كشتة البر هذا الأسبوع ${i} #كشتة`, { ageMin: 60 + i * 150 });
  await seed(W1.id, "مقال: دليل المشي في جبال السودة", { type: "article", title: "دليلك لمسارات المشي في السودة", ageMin: 5 });
  await recompute();

  let ex = await V.req("GET", "/api/explore");
  assert.equal(ex.status, 200, ex.error);
  const top = ex.trends.find(t => t.tag === "موسم_الرياض") || ex.trends[0];
  assert.ok(Array.isArray(top.spark) && top.spark.length === 12 && top.spark.every(n => Number.isInteger(n) && n >= 0), "12 hourly buckets");
  assert.equal(top.spark.reduce((a, b) => a + b, 0), top.posts, "every post of the last 12 h lands in a bucket");
  assert.ok(top.spark[11] >= 1, "newest bucket last");
  assert.equal(typeof top.momentum, "number");
  assert.equal(top.delta, 0); assert.equal(top.isNew, false, "first snapshot: no moves yet");
  assert.ok(ex.heroes.length >= 2 && ex.heroes.length <= 3, "top trends for the rotating hero");
  assert.ok(ex.heroes[0].voices.length >= 1 && ex.heroes[0].voices.every(u => u.id && u.name && u.handle), "people talking about it");
  assert.ok(ex.rising.length >= 1, "rising is never empty when there are trends");
  assert.equal(ex.live.rooms, 0); assert.equal(ex.live.article.title, "دليلك لمسارات المشي في السودة");
  assert.ok(Array.isArray(ex.communities));

  // a new tag bursts in and the order changes → the next snapshot reports the move and the newcomer
  for (let i = 0; i < 9; i++) await seed(ws[i % 3].id, `هدف رائع الليلة ${i} #ديربي_الرياض`, { ageMin: 2 + i });
  await recompute();
  let p = await V.req("GET", "/api/explore/pulse");
  assert.equal(p.status, 200, p.error);
  const derby = p.trends.find(t => t.tag === "ديربي_الرياض");
  assert.ok(derby, JSON.stringify(p.trends.map(t => t.tag)));
  assert.equal(derby.isNew, true, "a tag that was not in the previous snapshot is new");
  assert.ok(p.newEntries.includes("ديربي_الرياض"));
  const old = p.trends.find(t => t.tag !== "ديربي_الرياض" && t.delta !== 0);
  assert.ok(old && old.delta < 0, "the tags it passed moved down");
  assert.ok(p.counters["ديربي_الرياض"] && p.counters["ديربي_الرياض"].posts === 9 && p.counters["ديربي_الرياض"].unique === 3, "live counters straight from the posts");
  assert.ok(p.trends.length <= 10 && p.rising.length >= 1 && p.computedAt && p.at);
  assert.ok(p.trends.every(t => !("summary" in t)), "pulse stays light: no summaries");

  // live counters move without waiting for the 5-minute snapshot (after the 15 s pulse cache)
  await seed(W1.id, "هدف آخر #ديربي_الرياض", { ageMin: 0 }); H.app.ctx.cache.del("xpulse:");
  p = await V.req("GET", "/api/explore/pulse");
  assert.equal(p.counters["ديربي_الرياض"].posts, 10);

  // live audio room: counted for everyone, title only for signed-in members
  const room = await W2.req("POST", "/api/rooms", { title: "سوالف الديربي" });
  assert.equal(room.status, 200, room.error); H.app.ctx.cache.del("xlive:");
  p = await V.req("GET", "/api/explore/pulse");
  assert.equal(p.live.rooms, 1); assert.equal(p.live.room.title, "سوالف الديربي"); assert.ok(p.live.room.listeners >= 1);
  const guest = await new H.Client().req("GET", "/api/explore/pulse");
  assert.equal(guest.status, 200); assert.equal(guest.live.rooms, 1); assert.equal(guest.live.room, null, "guests see the count only");

  // scope: a city pulse answers for that place
  const city = await V.req("GET", "/api/explore/pulse?scope=city&key=" + encodeURIComponent("جدة"));
  assert.equal(city.status, 200); assert.equal(city.scope, "city"); assert.equal(city.key, "جدة");
  ex = await V.req("GET", "/api/explore");
  assert.ok(ex.trends.find(t => t.tag === "ديربي_الرياض").isNew);
});

test("foryou: paginated, followed topics and tags first, never the same author twice in a row", async () => {
  const F = await mk("x_fy", "متابع المواضيع");
  const a = [await mk("fy_a1", "أ١"), await mk("fy_a2", "أ٢"), await mk("fy_a3", "أ٣")];
  const games = [];
  for (let i = 0; i < 4; i++) games.push(await seed(a[0].id, `منشور ألعاب رقم ${i}`, { topic: "games", ageMin: 300 + i }));
  const learnIds = []; for (let i = 0; i < 14; i++) learnIds.push(await seed(a[(i % 2) + 1].id, `منشور عام رقم ${i}`, { topic: "learn", ageMin: 200 + i * 5 }));
  const tagged = await seed(a[2].id, "شرح سريع عن #الطهي_البطيء", { ageMin: 400 });
  await F.req("PUT", "/api/follows/topic/games");
  await F.req("PUT", "/api/follows/tag/" + encodeURIComponent("#الطهي_البطيء"));

  const p1 = await F.req("GET", "/api/explore/foryou?limit=8");
  assert.equal(p1.status, 200, p1.error);
  assert.equal(p1.posts.length, 8); assert.equal(p1.nextCursor, "8");
  assert.ok(p1.users.length >= 1 && p1.posts.every(x => p1.users.some(u => u.id === x.author)), "authors ride along");
  const ids1 = p1.posts.map(x => x.id);
  assert.ok(ids1.includes(tagged), "followed hashtag ranks on the first page despite its age");
  assert.ok(games.some(g => ids1.includes(g)), "followed topic ranks on the first page despite its age");
  for (let i = 1; i < p1.posts.length; i++) assert.notEqual(p1.posts[i].author, p1.posts[i - 1].author, "diversity: no author twice in a row");
  assert.ok(p1.posts.find(x => x.id === tagged).why, "each post says why it is here");

  const all = [...ids1]; let cur = p1.nextCursor, guard = 0;
  while (cur && guard++ < 10) { const pg = await F.req("GET", "/api/explore/foryou?limit=8&cursor=" + cur); assert.equal(pg.status, 200); all.push(...pg.posts.map(x => x.id)); cur = pg.nextCursor; }
  assert.equal(new Set(all).size, all.length, "pages never repeat a post");
  assert.ok(all.length >= 19, "every page reached: " + all.length);
  const firstGame = Math.min(...games.map(g => all.indexOf(g)).filter(i => i >= 0)), firstLearn = all.findIndex(pid => learnIds.includes(pid));
  assert.ok(firstGame >= 0 && firstGame < firstLearn, "posts of a followed topic outrank younger posts of a topic you do not follow");
  assert.equal((await F.req("GET", "/api/explore/foryou?limit=500")).posts.length, 30, "limit is capped");
  assert.equal((await F.req("GET", "/api/explore/foryou?cursor=9999")).posts.length, 0);
});

test("foryou: blocks, mutes, muted words, private posts and your own posts stay out", async () => {
  const R = await mk("x_rules", "قارئ حذر"), bad = await mk("fy_blocked", "محظور"), noisy = await mk("fy_muted", "مكتوم"), priv = await mk("fy_private", "خاص");
  const fine = await seed(W3.id, "منشور مقبول للجميع", { ageMin: 1 });
  const blocked = await seed(bad.id, "منشور من حساب محظور", { ageMin: 1 });
  const muted = await seed(noisy.id, "منشور من حساب مكتوم", { ageMin: 1 });
  const word = await seed(W2.id, "عرض حصري على العملات الرقمية", { ageMin: 1 });
  const followersOnly = await seed(priv.id, "للمتابعين فقط", { ageMin: 1, visibility: "followers" });
  const own = await seed(R.id, "منشوري أنا", { ageMin: 1 });
  await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ blocked: [bad.id], muted: { users: [noisy.id] }, mutedWords: ["العملات الرقمية"] }, R.id]);
  H.app.ctx.services.ranking.invalidate(R.id);
  const ids = (await R.req("GET", "/api/explore/foryou?limit=30")).posts.map(x => x.id);
  assert.ok(ids.includes(fine), "ordinary public post shown");
  for (const [pid, why] of [[blocked, "blocked author"], [muted, "muted author"], [word, "muted word"], [followersOnly, "followers-only post"], [own, "own post"]]) assert.ok(!ids.includes(pid), why + " must not appear");

  // guests: public posts only, ranked, paginated
  const G = new H.Client();
  const g = await G.req("GET", "/api/explore/foryou?limit=5");
  assert.equal(g.status, 200, g.error); assert.equal(g.posts.length, 5); assert.equal(g.nextCursor, "5");
  const gAll = (await G.req("GET", "/api/explore/foryou?limit=30")).posts;
  assert.ok(gAll.every(x => x.visibility === "public" || x.visibility === undefined), "guests see public posts only");
  assert.ok(!gAll.some(x => x.id === followersOnly));
  for (let i = 1; i < gAll.length; i++) if (gAll[i].author === gAll[i - 1].author) assert.fail("guest list repeats an author back to back");
});
