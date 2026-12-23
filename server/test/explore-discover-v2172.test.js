/* v2.172 «استكشف — بطاقات الاكتشاف ومجرّة المواضيع» (services/explore-discover.js, migration 096).
 * • GET /api/explore/deck — members only; pioneers, topics and communities the member does not follow / belong to, each with a
 *   reason (AR + EN); never the member, blocked (either way), muted, private, followed / requested, joined, non-public,
 *   followed or hidden topics, «مو مهتم» answers; «بعدين» rests a card; 10 cards a day with today's progress.
 * • POST /api/explore/deck/:kind/:id — follow goes through the app's own follow / join / topic-follow routes; answers are
 *   stored and the deck learns from them (topic weights); bad kind / action 400, unknown card 404.
 * • GET /api/explore/galaxy, GET /api/explore/topic/:slug, PUT /api/explore/topics/prefs (pin / hide / none).
 * • Rate limits (explore_read / explore_swipe), migration 096 additive and reversible, no Pi price anywhere.
 * Runs on SQLite and on PostgreSQL (TEST_DATABASE_URL). */
process.env.SMTP_URL = "memory:";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { id } = require("../lib/core");
let H, db, V; const P = {};
const mk = async (handle, name, interests) => {
  H.app.ctx.rl.w.clear(); const c = new H.Client();
  await c.req("POST", "/api/auth/register", { name: name || "عضو " + handle, handle, password: "secret123" });
  c.id = (await c.req("GET", "/api/me")).user.id;
  if (interests) await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ onboarded: true, interests }, c.id]);
  return c;
};
async function post(author, text, o = {}) {
  const pid = id("p"), at = new Date(Date.now() - (o.ageMin || 0) * 60e3).toISOString();
  await db.run("INSERT INTO posts(id,author,type,title,text,topic,lang,visibility,status,community,data,created_at) VALUES($1,$2,'post',NULL,$3,$4,'ar','public','published',$5,$6,$7)",
    [pid, author, text, o.topic || null, o.community || null, o.data || {}, at]);
  return pid;
}
const deck = async (c = V) => { H.app.ctx.rl.w.clear(); return c.req("GET", "/api/explore/deck"); };
const ids = (d, kind) => d.items.filter((x) => x.kind === kind).map((x) => x.id);
const mkComm = async (cid, name, owner, o = {}) => {
  await db.run("INSERT INTO communities(id,name,descr,topic,type,color,owner,rules,settings,location,created_at) VALUES($1,$2,$3,$4,$5,'#13c4a3',$6,$7,$8,$9,$10)",
    [cid, name, "لقاءات وتبادل خبرات", o.topic || null, o.type || "public", owner, o.rules || [], o.settings || {}, o.location || null, new Date().toISOString()]);
  await db.run("INSERT INTO memberships(community,user_id,role,joined_at) VALUES($1,$2,'owner',$3)", [cid, owner, new Date().toISOString()]);
};

test.before(async () => {
  H = await boot(); db = H.app.ctx.db;
  V = await mk("xd_viewer", "مستكشفة", ["design", "games"]);
  for (const [k, n, t] of [["photo", "ماجد الشهري", "design"], ["baker", "لمى العنزي", "startups"], ["blocked", "محظور", "design"], ["blocker", "يحظرني", "design"], ["muted", "مكتوم", "design"],
    ["private", "خاص", "design"], ["followed", "متابَع", "design"], ["dismiss", "مو مهتم", "design"], ["later", "بعدين", "design"], ["gamer", "لاعب", "games"]]) {
    P[k] = await mk("xd_" + k, n, [t]);
    await post(P[k].id, `منشور من ${n} عن ${t} وتجاربه مع الرواد في الحي`, { topic: t, ageMin: 30 });
  }
  await db.run("UPDATE users SET cover=$1, location='العُلا', badge='مصوّر رحلات' WHERE id=$2", ["/assets/explore/img/photographer-l.webp", P.photo.id]);
  await db.run("UPDATE users SET private=1 WHERE id=$1", [P.private.id]);
  await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ onboarded: true, interests: ["design"], blocked: [V.id] }, P.blocker.id]);
  await db.run("UPDATE users SET prefs=$1 WHERE id=$2", [{ onboarded: true, interests: ["design", "games"], blocked: [P.blocked.id], muted: { users: [P.muted.id] } }, V.id]);
  await V.req("PUT", "/api/follows/" + P.followed.id);
  await mkComm("c_xd_open", "رواد الشرقية", P.baker.id, { topic: "design", location: "الخبر" });
  await mkComm("c_xd_priv", "مجتمع خاص", P.baker.id, { type: "private" });
  await mkComm("c_xd_mine", "مجتمعي", P.photo.id, { topic: "games" });
  await db.run("INSERT INTO memberships(community,user_id,role,joined_at) VALUES('c_xd_mine',$1,'member',$2)", [V.id, new Date().toISOString()]);
  await V.req("PUT", "/api/follows/topic/design");
});
test.after(() => H.app.close());

test("deck: members only, three kinds with reasons (AR + EN), today's progress, no Pi price", async () => {
  assert.equal((await new H.Client().req("GET", "/api/explore/deck")).status, 401);
  const d = await deck();
  assert.equal(d.status, 200, d.error);
  assert.equal(d.total, 10); assert.equal(d.done, 0);
  assert.ok(d.items.length > 0 && d.items.length <= 10, "up to ten cards: " + d.items.length);
  for (const k of ["user", "topic", "community"]) assert.ok(d.items.some((x) => x.kind === k), "a " + k + " card");
  for (const x of d.items) { assert.ok(x.why && x.whyEn, "a reason in both languages"); assert.ok(x.name && x.img && (x.img.key || x.img.src), "name + photo"); assert.match(x.why, /[\u0600-\u06FF]/); assert.doesNotMatch(x.whyEn, /[\u0600-\u06FF]{3}/); }
  const ph = d.items.find((x) => x.id === P.photo.id);
  assert.ok(ph, "a pioneer who shares your topics");
  assert.deepEqual(ph.img, { key: "photographer" }, "the profile cover is the card's photo");
  assert.equal(ph.place, "العُلا"); assert.equal(ph.role, "مصوّر رحلات");
  assert.match(ph.why, /لأنك تحب «التصميم»/); assert.match(ph.whyEn, /Because you like “Design”/);
  assert.deepEqual(d.prefs, { pinned: [], hidden: [] });
  assert.ok(!JSON.stringify(d).match(/π|Pi\s?\d|\d+\s?Pi\b/), "no Pi price anywhere");
});

test("deck exclusions: self, blocked either way, muted, private, followed, joined, non-public, followed topics", async () => {
  const d = await deck(), u = ids(d, "user"), c = ids(d, "community"), t = ids(d, "topic");
  assert.ok(!u.includes(V.id), "never yourself");
  for (const k of ["blocked", "blocker", "muted", "private", "followed"]) assert.ok(!u.includes(P[k].id), k + " stays out");
  assert.ok(c.includes("c_xd_open"), "a public community you have not joined");
  assert.ok(!c.includes("c_xd_priv"), "a private community stays out");
  assert.ok(!c.includes("c_xd_mine"), "a community you joined stays out");
  assert.ok(!t.includes("design"), "a followed topic stays out");
  const comm = d.items.find((x) => x.id === "c_xd_open");
  assert.equal(comm.place, "الخبر"); assert.ok(comm.members >= 1); assert.equal(comm.cta, "join");
});

test("answers: later rests, not interested removes, follow goes through the app's follow / join / topic routes", async () => {
  const bad = await V.req("POST", "/api/explore/deck/user/" + P.later.id, { action: "maybe" }); assert.equal(bad.status, 400);
  const badK = await V.req("POST", "/api/explore/deck/post/x", { action: "later" }); assert.equal(badK.status, 400);
  const nf = await V.req("POST", "/api/explore/deck/user/u_nobody", { action: "later" }); assert.equal(nf.status, 404);
  assert.equal((await new H.Client().req("POST", "/api/explore/deck/user/" + P.later.id, { action: "later" })).status, 401);
  let r = await V.req("POST", "/api/explore/deck/user/" + P.later.id, { action: "later" }); assert.equal(r.status, 200, r.error);
  r = await V.req("POST", "/api/explore/deck/user/" + P.dismiss.id, { action: "not_interested" }); assert.equal(r.status, 200);
  r = await V.req("POST", "/api/explore/deck/user/" + P.gamer.id, { action: "follow" }); assert.equal(r.state, "following");
  assert.ok(await db.get("SELECT 1 x FROM follows WHERE src=$1 AND dst=$2", [V.id, P.gamer.id]), "the follow is real (PUT /api/follows/:id)");
  r = await V.req("POST", "/api/explore/deck/community/c_xd_open", { action: "follow" }); assert.equal(r.state, "member");
  assert.equal((await db.get("SELECT role FROM memberships WHERE community='c_xd_open' AND user_id=$1", [V.id])).role, "member", "joined through the community join route");
  r = await V.req("POST", "/api/explore/deck/topic/games", { action: "follow" }); assert.equal(r.state, "following");
  assert.ok(await db.get("SELECT 1 x FROM topic_follows WHERE user_id=$1 AND kind='topic' AND ref='games'", [V.id]));
  assert.equal(r.done, 5, "five answers today");
  const d = await deck(), u = ids(d, "user");
  for (const k of ["later", "dismiss", "gamer"]) assert.ok(!u.includes(P[k].id), k + " is not shown again today");
  assert.ok(!ids(d, "community").includes("c_xd_open") && !ids(d, "topic").includes("games"));
  assert.equal(d.done, 5); assert.ok(d.items.length <= 5, "ten cards a day: " + d.items.length);
  // «بعدين» comes back after three days; «مو مهتم» never does
  await db.run("UPDATE explore_feedback SET at=$1 WHERE user_id=$2 AND kind='user'", [new Date(Date.now() - 4 * 864e5).toISOString(), V.id]);
  const d2 = await deck(), u2 = ids(d2, "user");
  assert.ok(u2.includes(P.later.id) || d2.items.length === 10, "a rested card may come back");
  assert.ok(!u2.includes(P.dismiss.id), "«مو مهتم» is final");
  const rows = await db.all("SELECT kind, ref, action FROM explore_feedback WHERE user_id=$1 ORDER BY kind, ref", [V.id]);
  assert.ok(rows.some((x) => x.ref === P.dismiss.id && x.action === "not_interested"));
});

test("learning: answers move the topic weights that rank the deck", async () => {
  const L = await mk("xd_learner", "متعلّم", []), svc = H.app.ctx.services.exploreDiscover;
  await mkComm("c_xd_games", "لاعبو الخبر", P.gamer.id, { topic: "games" });
  await mkComm("c_xd_start", "رواد الأعمال", P.baker.id, { topic: "startups" });
  const order = async () => (await svc.candidates(L.id)).community.map((x) => x.id);
  const score = async (cid) => (await svc.candidates(L.id)).community.find((x) => x.id === cid)?.score;
  const g0 = await score("c_xd_games"), s0 = await score("c_xd_start");
  assert.ok(g0 != null && s0 != null, "both communities are candidates");
  // not interested in two «startups» things, followed a «games» pioneer → games communities rise, startups ones fall
  await L.req("POST", "/api/explore/deck/user/" + P.baker.id, { action: "not_interested" });
  await L.req("POST", "/api/explore/deck/topic/startups", { action: "not_interested" });
  await L.req("POST", "/api/explore/deck/user/" + P.gamer.id, { action: "follow" });
  await db.run("DELETE FROM follows WHERE src=$1", [L.id]); // keep the comparison about the learned weights only
  const g1 = await score("c_xd_games"), s1 = await score("c_xd_start");
  assert.ok(g1 > g0, `games rises: ${g0} → ${g1}`); assert.ok(s1 < s0, `startups falls: ${s0} → ${s1}`);
  const o = await order(); assert.ok(o.indexOf("c_xd_games") < o.indexOf("c_xd_start"), "the liked topic ranks first");
  const d = await deck(L);
  assert.ok(!d.items.some((x) => x.kind === "topic" && x.id === "startups"), "a topic answered «مو مهتم» stays out");
  const fb = await db.all("SELECT topics FROM explore_feedback WHERE user_id=$1 AND kind='user' AND ref=$2", [L.id, P.gamer.id]);
  const tp = typeof fb[0].topics === "string" ? JSON.parse(fb[0].topics) : fb[0].topics;
  assert.ok(tp.includes("games"), "the card's topics are stored with the answer");
});

test("topic prefs: pin and hide (galaxy, deck), validation, undo", async () => {
  const U = await mk("xd_prefs", "مثبّتة", ["ai"]);
  assert.equal((await new H.Client().req("PUT", "/api/explore/topics/prefs", { slug: "ai", state: "pin" })).status, 401);
  assert.equal((await U.req("PUT", "/api/explore/topics/prefs", { slug: "nope", state: "pin" })).status, 404);
  assert.equal((await U.req("PUT", "/api/explore/topics/prefs", { slug: "ai", state: "star" })).status, 400);
  let r = await U.req("PUT", "/api/explore/topics/prefs", { slug: "invest", state: "pin" }); assert.deepEqual(r.pinned, ["invest"]);
  r = await U.req("PUT", "/api/explore/topics/prefs", { slug: "dev", state: "hide" }); assert.deepEqual(r.hidden, ["dev"]);
  r = await U.req("PUT", "/api/explore/topics/prefs", { slug: "tag:ريادة_الأعمال", state: "pin" }); assert.equal(r.status, 200); assert.ok(r.pinned.includes("tag:ريادة_الأعمال"));
  const g = await U.req("GET", "/api/explore/galaxy");
  assert.equal(g.status, 200, g.error);
  assert.ok(g.topics.length >= 8, "every topic is a bubble");
  const inv = g.topics.find((t) => t.slug === "invest"), dev = g.topics.find((t) => t.slug === "dev");
  assert.ok(inv.pinned && dev.hidden); assert.equal(g.count, g.topics.filter((t) => !t.hidden).length);
  for (const t of g.topics) { assert.equal(typeof t.score, "number"); assert.ok(t.img && t.img.key); }
  assert.ok(g.topics.filter((t) => t.hot).length <= 1, "one rising topic at most");
  const d = await deck(U);
  assert.ok(!d.items.some((x) => x.kind === "topic" && x.id === "dev"), "a hidden topic is not suggested");
  assert.deepEqual(d.prefs.hidden, ["dev"]);
  r = await U.req("PUT", "/api/explore/topics/prefs", { slug: "dev", state: "none" }); assert.deepEqual(r.hidden, [], "«تراجع» brings it back");
  r = await U.req("PUT", "/api/explore/topics/prefs", { slug: "invest", state: "hide" }); assert.deepEqual(r.pinned, ["tag:ريادة_الأعمال"]); assert.deepEqual(r.hidden, ["invest"], "hiding unpins");
  assert.deepEqual(await U.req("GET", "/api/explore/topics/prefs").then((x) => ({ p: x.pinned, h: x.hidden })), { p: ["tag:ريادة_الأعمال"], h: ["invest"] });
});

test("galaxy activity + zoomed topic page: stats, stories, pioneers, blocks respected", async () => {
  for (let i = 0; i < 4; i++) await post(P.gamer.id, `لعبة صغيرة رقم ${i} جرّبها الرواد في ليلة واحدة`, { topic: "games", ageMin: 10 + i, data: i === 0 ? { images: ["/media/gamesabcdef1.webp"] } : {} });
  await post(P.blocked.id, "منشور ألعاب من حساب محظور لا يظهر للقارئة أبداً", { topic: "games", ageMin: 5 });
  await post(P.photo.id, "قصة قديمة عن الألعاب من الأسبوع الماضي", { topic: "games", ageMin: 9 * 24 * 60 });
  H.app.ctx.cache.del("xdiscover:topics:" + require("../services/explore-discover").dayStart().slice(0, 13));
  const g = await V.req("GET", "/api/explore/galaxy");
  const games = g.topics.find((t) => t.slug === "games");
  assert.ok(games.today >= 5, "today's posts: " + games.today); assert.ok(games.following, "followed through the deck");
  assert.equal(g.topics[0].score >= g.topics[g.topics.length - 1].score, true, "sorted by activity");
  assert.ok(g.topics.find((t) => t.hot), "a rising topic");
  const z = await V.req("GET", "/api/explore/topic/games");
  assert.equal(z.status, 200, z.error);
  assert.equal(z.name, "الألعاب"); assert.equal(z.nameEn, "Games");
  assert.ok(z.today >= 5); assert.ok(z.pioneers >= 2); assert.equal(typeof z.weekPct, "number"); assert.ok(z.following);
  assert.ok(z.stories.length >= 1 && z.stories.length <= 3, "top stories");
  assert.deepEqual(z.stories[0].img, { src: "/media/gamesabcdef1.webp" }, "the story with a photo leads");
  assert.ok(z.people.length >= 1 && z.people.every((u) => u.id !== V.id && u.name), "pioneers who shine here");
  assert.ok(!z.people.some((u) => u.id === P.blocked.id), "a blocked author is not a pioneer here");
  assert.ok(!JSON.stringify(z).includes("حساب محظور"), "nor one of their stories");
  assert.equal((await V.req("GET", "/api/explore/topic/nope")).status, 404);
  const tg = await V.req("GET", "/api/explore/topic/" + encodeURIComponent("tag:ألعاب_صغيرة"));
  assert.equal(tg.status, 200, tg.error); assert.equal(tg.kind, "tag");
  assert.equal((await new H.Client().req("GET", "/api/explore/galaxy")).status, 401);
});

test("rate limits: reads and answers", async () => {
  const R = await mk("xd_rate", "سريع", ["ai"]);
  H.app.ctx.rl.w.clear(); let last;
  for (let i = 0; i < 61; i++) last = await R.req("GET", "/api/explore/topics/prefs");
  assert.equal(last.status, 429);
  H.app.ctx.rl.w.clear();
  for (let i = 0; i < 61; i++) last = await R.req("PUT", "/api/explore/topics/prefs", { slug: "ai", state: i % 2 ? "pin" : "none" });
  assert.equal(last.status, 429); H.app.ctx.rl.w.clear();
});

test("migration 096 is additive and reversible", async () => {
  const mig = require("../lib/migrations");
  const later = (await db.all("SELECT id FROM schema_migrations WHERE id > '096_explore_discover' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db, later.length + 1), [...[...later].reverse(), "096_explore_discover"]);
  await assert.rejects(db.all("SELECT 1 FROM explore_feedback")); await assert.rejects(db.all("SELECT 1 FROM explore_topic_prefs"));
  assert.ok(await db.get("SELECT 1 x FROM explore_guide LIMIT 1").then(() => true), "095 untouched");
  assert.deepEqual(await mig.up(db), ["096_explore_discover", ...later]);
  assert.deepEqual(await db.all("SELECT * FROM explore_feedback WHERE user_id='nobody'"), []);
});
