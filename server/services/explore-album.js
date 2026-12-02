/* v2.171 «استكشف — ألبوم مشرق» (Explore phase 1, mockup B): the server side of the album page.
 * • GET /api/explore/cover — «غلاف اليوم»: 3–5 cover stories chosen once a day from the strongest recent public content, images
 *   first (one story per author). A story without a usable image gets the generated static cover of its topic
 *   (/assets/explore/img/<key>-{l,m,s}.webp, `generated: true`). The day's pick is cached; every viewer still gets it through
 *   content.filterVisible (blocks, mutes, privacy). `issue` = days since EXPLORE_ISSUE_EPOCH (default 2026-10-16, the first
 *   tagged release) + 1.
 * • album(viewer) — the bento below the fold, served by GET /api/explore/foryou?album=1: a lead story, a small story, two tall
 *   photo stories and a photo post (never a cover story again), «رائد مميز» (a real member picked by engagement received in the
 *   last 30 days + followers + verified / creator badge; never the viewer, preferably someone they do not follow yet), «مجتمع
 *   مقترح لك» (the most active public community the viewer has not joined) and the viewer's guide.
 * • «دليل الرائد»: five steps for new pioneers. Four are detected from what the member already did (photo or bio, 3 followed
 *   topics, a community, a first post) and written to explore_guide when seen; «أمّن حسابك» is marked when they open it
 *   (PUT /api/explore/guide/:step). GET /api/explore/guide returns the steps and the progress.
 * No Pi price anywhere. Strings are Arabic; the English UI translates them through i18n-enextra. */
const { E, now, TOPICS } = require("../lib/core");

/* generated topic covers (assets/explore/img): one per topic slug; the rest rotate */
const TOPIC_IMG = { startups: "cafe", pi: "phone", learn: "mentor", invest: "market", dev: "dev", ai: "ai", design: "design", games: "games" };
const SPARE_IMG = ["desert", "street", "meetup", "picafe"];
const TOPIC_ICON = { ai: "tech", dev: "tech", startups: "success", invest: "merchants", pi: "apps", design: "sparkle", games: "play", learn: "guide" };
const STATIC = /^\/assets\/explore\/img\/([a-z]+)-[lms]\.webp$/;
const MEDIA = /^\/media\/[\w.-]{6,80}$/;
const DAY = 864e5;
const GUIDE = [
  { key: "profile", title: "أضف صورتك ونبذة عنك", href: "#/me" },
  { key: "topics", title: "تابع ثلاثة مواضيع تهمّك", href: "#/interests" },
  { key: "community", title: "انضم إلى مجتمعك الأول", href: "#/communities" },
  { key: "post", title: "انشر أول منشور لك", href: "#/home" },
  { key: "security", title: "أمّن حسابك في خطوة", href: "#/security" }
];
const MANUAL = new Set(["security"]);

const epochDays = () => { const e = Date.parse(process.env.EXPLORE_ISSUE_EPOCH || "2026-10-16T00:00:00Z"); return Number.isFinite(e) ? e : Date.parse("2026-10-16T00:00:00Z"); };
const issueOf = (t = Date.now()) => Math.max(1, Math.floor((t - epochDays()) / DAY) + 1);
const dayKey = (t = Date.now()) => new Date(t + 3 * 3600e3).toISOString().slice(0, 10); // the album turns over at midnight Riyadh time
const clean = (s) => String(s || "").replace(/\r/g, "").replace(/[#@][\p{L}\p{N}_]+/gu, (m) => m.slice(1).replace(/_/g, " ")).replace(/[ \t]+/g, " ").trim();
function cut(s, n) { s = s.replace(/\s+/g, " ").trim().replace(/[:؛،,]+$/, ""); if (s.length <= n) return s; const c = s.slice(0, n); const sp = c.lastIndexOf(" "); return (sp > n * 0.6 ? c.slice(0, sp) : c).replace(/[،,.:؛\s]+$/, "") + "…"; }
/** headline + excerpt of a post: its title, else its first sentence */
function words(p) {
  const text = clean(p.text), title = clean(p.title);
  if (title) return { title: cut(title, 64), excerpt: cut(text.replace(/\n+/g, " "), 120) };
  const first = (text.split(/\n+|(?<=[.!؟?…])\s+/)[0] || text).trim(), rest = text.slice(text.indexOf(first) + first.length).replace(/\n+/g, " ").trim();
  return { title: cut(first, 64), excerpt: rest ? cut(rest, 120) : "" };
}
/** the post's own picture: a real upload (/media/…) or, in the demo seed only, one of the static album photos */
function picOf(r) {
  const d = r.data || {}, all = [d.cover, ...(Array.isArray(d.images) ? d.images : []), d.media].filter((x) => typeof x === "string");
  for (const u of all) { if (MEDIA.test(u)) return { src: u }; const m = STATIC.exec(u); if (m) return { key: m[1] }; }
  return null;
}
const fallbackPic = (topic, i = 0) => ({ key: TOPIC_IMG[topic] || SPARE_IMG[i % SPARE_IMG.length], generated: true });
const readMin = (r) => Math.max(1, Math.round((r.data || {}).readingMin || String(r.text || "").split(/\s+/).length / 180));

module.exports = (ctx) => {
  const { db, cache } = ctx;
  const content = () => ctx.services.content;
  const ph = (a, k = 0) => a.map((_, i) => "$" + (i + 1 + k)).join(",");
  const topicName = (slug) => TOPICS.find((t) => t.slug === slug)?.name || null;
  const person = (u) => u && ({ id: u.id, name: u.name, handle: u.handle, color: u.color, avatar: u.avatar || null, verified: u.verified || null, badge: u.badge || null });

  /* the day's candidates: public, published, not sponsored, last 7 days (30 when quiet), ranked by engagement with a bonus
   * for a picture and for articles; one per author on top. Cached for the day (30 min, so a deleted post leaves quickly). */
  async function pool() {
    return cache.wrap("xalbum:" + dayKey(), 30 * 60e3, async () => {
      let rows = [];
      for (const days of [7, 30, 365]) {
        rows = await db.read.all(`SELECT p.*, (SELECT COUNT(*) FROM reactions r WHERE r.target=p.id) likes, (SELECT COUNT(*) FROM comments c WHERE c.post=p.id AND c.status='published') comments
          FROM posts p WHERE p.status='published' AND p.visibility='public' AND p.sponsored=0 AND p.type IN ('post','article','discussion','question') AND p.repost_of IS NULL
          AND p.community IS NULL AND p.created_at > $1 ORDER BY p.created_at DESC LIMIT 400`, [new Date(Date.now() - days * DAY).toISOString()]);
        if (rows.filter((r) => clean(r.title || r.text).length >= 20).length >= 9) break;
      }
      const score = (r) => Math.log2(1 + Number(r.likes) + 3 * Number(r.comments)) * 2 + (picOf(r) ? 4 : 0) + (r.type === "article" ? 2 : 0) + 4 / (1 + (Date.now() - Date.parse(r.created_at)) / DAY);
      const ok = rows.filter((r) => clean(r.title || r.text).length >= 20 && !(r.data || {}).paid).sort((a, b) => score(b) - score(a));
      const seen = new Set(), first = [], rest = [];
      for (const r of ok) (seen.has(r.author) ? rest : (seen.add(r.author), first)).push(r);
      return [...first, ...rest].slice(0, 60);
    });
  }
  /** content.filterVisible (privacy, authors who blocked the viewer) + the viewer's own blocks, muted members and muted words,
   * like every feed (services/ranking.js hard filters) */
  async function visibleFor(rows, viewer) {
    const vis = await content().filterVisible(rows, viewer?.id);
    if (!viewer) return vis;
    const pr = (await db.get("SELECT prefs FROM users WHERE id=$1", [viewer.id]))?.prefs || {};
    const out = new Set([...(pr.blocked || []), ...(pr.blockedLinked || []), ...((pr.muted || {}).users || [])]);
    const words = (pr.mutedWords || []).filter((w) => typeof w === "string" && w.trim()).map((w) => w.trim().toLowerCase());
    return vis.filter((r) => r.author !== viewer.id && !out.has(r.author) && !words.some((w) => `${r.title || ""} ${r.text || ""}`.toLowerCase().includes(w)));
  }
  async function authors(ids) {
    ids = [...new Set(ids)]; if (!ids.length) return {};
    return Object.fromEntries((await db.read.all(`SELECT * FROM users WHERE id IN (${ph(ids)})`, ids)).map((u) => [u.id, person(ctx.services.users.pub(u))]));
  }
  function story(r, users, i) {
    const w = words(r), pic = picOf(r) || fallbackPic(r.topic, i), headline = cut(w.title, 42);
    if (!w.excerpt && headline.endsWith("…")) { const base = headline.slice(0, -1).trim(); w.excerpt = cut(clean(r.title ? r.text : r.text).replace(/\n+/g, " ").slice(base.length).trim(), 120); } // a long single sentence: the rest of it reads as the excerpt
    return { id: r.id, type: r.type, topic: r.topic || null, topicName: topicName(r.topic), icon: TOPIC_ICON[r.topic] || "sparkle", title: w.title, excerpt: w.excerpt,
      headline, readMin: readMin(r), views: Number(r.views) || 0, likes: Number(r.likes) || 0, comments: Number(r.comments) || 0, createdAt: r.created_at, img: pic, author: users[r.author] || null };
  }

  /** GET /api/explore/cover */
  async function cover(viewer) {
    const vis = await visibleFor(await pool(), viewer);
    const seen = new Set(), first = [], rest = [];
    for (const r of vis) (seen.has(r.author) ? rest : (seen.add(r.author), first)).push(r);
    const order = (a) => [...a.filter((r) => picOf(r)), ...a.filter((r) => !picOf(r))]; // one story per author first, pictures first within
    const pick = [...order(first), ...order(rest)].slice(0, 5);
    const users = await authors(pick.map((r) => r.author));
    return { issue: issueOf(), day: dayKey(), stories: pick.map((r, i) => story(r, users, i)) };
  }

  /* ---------- «دليل الرائد» ---------- */
  async function guide(uid) {
    if (!uid) return { steps: GUIDE.map((s) => ({ ...s, done: false })), done: 0, total: GUIDE.length, next: GUIDE[0].key };
    const stored = new Set((await db.all("SELECT step FROM explore_guide WHERE user_id=$1", [uid])).map((r) => r.step));
    const u = await db.get("SELECT avatar, bio FROM users WHERE id=$1", [uid]) || {};
    const auto = {
      profile: !!(u.avatar || String(u.bio || "").trim()),
      topics: Number((await db.get("SELECT COUNT(*) n FROM topic_follows WHERE user_id=$1 AND kind='topic'", [uid])).n) >= 3,
      community: !!(await db.get("SELECT 1 x FROM memberships WHERE user_id=$1 AND role NOT IN ('pending','banned') LIMIT 1", [uid])),
      post: !!(await db.get("SELECT 1 x FROM posts WHERE author=$1 AND status='published' LIMIT 1", [uid]))
    };
    for (const [k, v] of Object.entries(auto)) if (v && !stored.has(k)) { await db.run("INSERT INTO explore_guide(user_id,step,done_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [uid, k, now()]); stored.add(k); }
    const steps = GUIDE.map((s) => ({ ...s, done: stored.has(s.key) }));
    const next = steps.find((s) => !s.done);
    return { steps, done: steps.filter((s) => s.done).length, total: steps.length, next: next ? next.key : null };
  }
  async function markGuide(uid, step) {
    const s = GUIDE.find((x) => x.key === step); if (!s) throw E.nf("خطوة غير معروفة");
    if (!MANUAL.has(step)) return guide(uid); // the other steps are detected from what the member did
    await db.run("INSERT INTO explore_guide(user_id,step,done_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [uid, step, now()]);
    return guide(uid);
  }

  /* ---------- «رائد مميز» ---------- */
  async function pioneer(viewer) {
    const since = new Date(Date.now() - 30 * DAY).toISOString();
    const rows = await cache.wrap("xpioneer:" + dayKey(), 30 * 60e3, () => db.read.all(`SELECT u.id,
        (SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id=r.target WHERE p.author=u.id AND r.at > $1) rx,
        (SELECT COUNT(*) FROM comments c JOIN posts p ON p.id=c.post WHERE p.author=u.id AND c.created_at > $1 AND c.author<>u.id) cm,
        (SELECT COUNT(*) FROM follows f WHERE f.dst=u.id) fl,
        (SELECT COUNT(*) FROM posts p WHERE p.author=u.id AND p.status='published' AND p.visibility='public') np
      FROM users u WHERE (u.private IS NULL OR u.private=0) AND u.role<>'admin' AND EXISTS (SELECT 1 FROM posts p WHERE p.author=u.id AND p.status='published' AND p.visibility='public' AND p.created_at > $1)`, [since]));
    const meta = Object.fromEntries((rows.length ? await db.read.all(`SELECT id, verified, badge, prefs FROM users WHERE id IN (${ph(rows.map((r) => r.id))})`, rows.map((r) => r.id)) : []).map((u) => [u.id, u]));
    const score = (r) => Math.log2(1 + Number(r.rx) + 2 * Number(r.cm)) * 3 + Math.log2(1 + Number(r.fl)) * 2 + (meta[r.id]?.verified ? 3 : 0) + (meta[r.id]?.badge ? 2 : 0);
    let list = rows.filter((r) => r.id !== viewer?.id).sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
    if (viewer) {
      const fol = new Set((await db.all("SELECT dst FROM follows WHERE src=$1", [viewer.id])).map((f) => f.dst));
      const me = await db.get("SELECT prefs FROM users WHERE id=$1", [viewer.id]);
      const bl = (pr) => [...((pr || {}).blocked || []), ...((pr || {}).blockedLinked || [])];
      const mine = new Set(bl(me?.prefs));
      list = list.filter((r) => !mine.has(r.id) && !bl(meta[r.id]?.prefs).includes(viewer.id)); // blocks either way (lib/policy.js)
      list = [...list.filter((r) => !fol.has(r.id)), ...list.filter((r) => fol.has(r.id))];
    }
    const top = list[0]; if (!top) return null;
    const u = ctx.services.users.pub(await db.get("SELECT * FROM users WHERE id=$1", [top.id]));
    const full = await db.get("SELECT location FROM users WHERE id=$1", [top.id]);
    const following = viewer ? !!(await db.get("SELECT 1 x FROM follows WHERE src=$1 AND dst=$2", [viewer.id, u.id])) : false;
    return { ...person(u), bio: cut(clean(u.bio), 90), place: full?.location || null, posts: Number(top.np), followers: Number(top.fl), following, img: u.avatar ? null : fallbackPic(null, 1) };
  }

  /* ---------- «مجتمع مقترح لك» ---------- */
  async function community(viewer) {
    const since = new Date(Date.now() - 14 * DAY).toISOString();
    const rows = await db.read.all(`SELECT c.*, (SELECT COUNT(*) FROM memberships m WHERE m.community=c.id AND m.role NOT IN ('pending','banned')) members,
        (SELECT COUNT(*) FROM posts p WHERE p.community=c.id AND p.status='published' AND p.created_at > $1) recent
      FROM communities c WHERE c.type='public' ${viewer ? "AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.community=c.id AND m.user_id=$2)" : ""}
      ORDER BY recent DESC, members DESC LIMIT 1`, viewer ? [since, viewer.id] : [since]).catch(() => []);
    const c = rows[0]; if (!c) return null;
    const mem = await db.read.all("SELECT u.* FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.community=$1 AND m.role NOT IN ('pending','banned') ORDER BY (u.avatar IS NULL), m.joined_at DESC LIMIT 3", [c.id]);
    const cc = ctx.services.communities.toClient(c);
    return { id: c.id, name: cc.name, descr: cut(clean(cc.desc || cc.descr || c.descr || ""), 90), members: Number(c.members), color: cc.color || null, topic: c.topic || null,
      faces: mem.map((u) => person(ctx.services.users.pub(u))), img: fallbackPic(c.topic === "startups" || !c.topic ? null : c.topic, 2), rulesRequired: !!cc.rulesRequired };
  }

  /** the bento below the fold (GET /api/explore/foryou?album=1) */
  async function album(viewer) {
    const vis = await visibleFor(await pool(), viewer);
    const cov = new Set((await cover(viewer)).stories.map((s) => s.id));
    const rest = vis.filter((r) => !cov.has(r.id)), pic = rest.filter((r) => picOf(r)), plain = rest.filter((r) => !picOf(r));
    const take = (arr) => { const r = arr.shift(); if (r) { const i = rest.indexOf(r); if (i >= 0) rest.splice(i, 1); const j = pic.indexOf(r); if (j >= 0) pic.splice(j, 1); const k = plain.indexOf(r); if (k >= 0) plain.splice(k, 1); } return r || null; };
    const postRow = take(pic.filter((r) => r.type === "post")) || null;
    const lead = take(pic) || take(plain), mini = take(plain) || take(pic), t1 = take(pic) || take(plain), t2 = take(pic) || take(plain);
    const picked = [lead, mini, t1, t2, postRow].filter(Boolean);
    const users = await authors(picked.map((r) => r.author));
    const st = (r, i) => (r ? story(r, users, i) : null);
    const post = postRow ? { ...st(postRow, 4), text: cut(String(postRow.text || "").replace(/@([\p{L}\p{N}_]+)/gu, "$1"), 160), tags: (String(postRow.text).match(/#[\p{L}\p{N}_]+/gu) || []).slice(0, 2), community: null } : null;
    return { day: dayKey(), lead: st(lead, 0), mini: st(mini, 1), tall: [st(t1, 2), st(t2, 3)].filter(Boolean), post, pioneer: await pioneer(viewer), community: await community(viewer), guide: viewer ? await guide(viewer.id) : null };
  }

  const r = ctx.router, AU = ctx.requireUser;
  r.get("/api/explore/cover", async (req) => cover(req.user));
  r.get("/api/explore/guide", AU(async (req) => guide(req.user.id)));
  r.put("/api/explore/guide/:step", AU(async (req) => markGuide(req.user.id, String(req.params.step))));
  return { cover, album, guide, markGuide, pioneer, community, issueOf, TOPIC_IMG };
};
Object.assign(module.exports, { words, picOf, issueOf, dayKey, TOPIC_IMG, GUIDE });
