/* v2.172 «استكشف — بطاقات الاكتشاف ومجرّة المواضيع» (Explore phase 2, mockup A «رزمة تحت الغلاف»): the server side of the
 * discovery deck, the topic galaxy and the zoomed topic page. Migration 096 (explore_feedback, explore_topic_prefs).
 * • GET  /api/explore/deck — today's deck (10 cards a day, Riyadh time): pioneers, topics and communities the member does NOT
 *   follow / belong to yet, ranked by shared topics + what the deck learned from their swipes + activity + recency, each with
 *   a reason («لأنك…», Arabic and English). Never: the member, blocked accounts (either way, linked accounts too), muted
 *   accounts, private accounts, minors for adults (services/minors filterSuggest), people already followed or requested,
 *   communities already joined (or pending / banned), non-public or archived communities, followed or hidden topics, and
 *   anything answered «مو مهتم». «بعدين» rests a card for 3 days, then it may come back a little lower.
 * • POST /api/explore/deck/:kind/:id {action: follow|later|not_interested} — stores the answer (one row per card, the latest
 *   wins) with the card's topics; «تابِع / انضم» goes through the app's own routes (PUT /api/follows/:id,
 *   POST /api/communities/:id/join, PUT /api/follows/topic/:slug), so their rules (privacy, rate limits, community rules and
 *   questions, notifications) apply unchanged. Learning: follow +1.5, later −0.3, not interested −1.5 on each of the card's
 *   topics (and ±1 on its kind), halving every 30 days.
 * • GET  /api/explore/galaxy — the topics (and up to four trending tags) with today's activity score, which one is rising
 *   now («يطلع الآن»), and the member's pinned / hidden ones.
 * • GET  /api/explore/topic/:slug — the zoomed topic page: posts today, pioneers, % this week, top stories, pioneers to follow.
 *   A tag is `tag:<name>`.
 * • PUT  /api/explore/topics/prefs {slug, state: pin|hide|none} — pinned topics lead the rings; hidden ones leave the rings,
 *   the galaxy and the deck.
 * All routes are for signed-in members and rate limited (explore_read / explore_swipe). No Pi price anywhere. */
const { E, str, now, TOPICS, Classifier } = require("../lib/core");
const Album = require("./explore-album");

const DAY = 864e5;
const DECK_SIZE = 10;
const LATER_REST = 3 * DAY;
const W = { follow: 1.5, later: -0.3, not_interested: -1.5 };
const KINDS = ["user", "topic", "community"];
const ACTIONS = ["follow", "later", "not_interested"];
const TOPIC_EN = { ai: "AI", dev: "Programming", startups: "Startups", invest: "Investing", pi: "Pi Network", design: "Design", games: "Games", learn: "Learning" };
const TOPIC_ICON = { ai: "tech", dev: "tech", startups: "success", invest: "merchants", pi: "apps", design: "sparkle", games: "play", learn: "guide" };
const TAG_IMG = ["meetup", "street", "photographer", "baker", "desert", "picafe"];
const TAG_PIC = { فعاليات: "meetup", مدن_الرواد: "street", تصوير: "photographer", مطابخ_منزلية: "baker", العلا: "desert", مقاهي: "picafe" };
const tagName = (t) => String(t).replace(/_/g, " ");
const MEDIA = /^\/media\/[\w.-]{6,80}$/;
const STATIC = /^\/assets\/explore\/img\/([a-z]+)-[lms]\.webp$/;
const AV = /^\/assets\/explore\/img\/av-[a-z]+\.webp$/;
const AR = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
const dayStart = (t = Date.now()) => new Date(Date.parse(new Date(t + 3 * 3600e3).toISOString().slice(0, 10) + "T00:00:00+03:00")).toISOString();
/** a picture the client can draw: a real upload, one of the static album photos, or a demo avatar */
function picFrom(u) {
  if (!u || typeof u !== "string") return null;
  if (MEDIA.test(u)) return { src: u };
  const m = STATIC.exec(u); if (m) return { key: m[1] };
  if (AV.test(u)) return { src: u };
  return null;
}
const avatarOf = (u) => { const a = u && u.avatar; return !a ? null : typeof a === "string" ? a : a["400"] || a["200"] || a["64"] || null; };
const isTag = (slug) => String(slug).startsWith("tag:");
const short = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, "") + "…"; };

module.exports = (ctx) => {
  const { db, cache, rl } = ctx;
  const ph = (a, k = 0) => a.map((_, i) => "$" + (i + 1 + k)).join(",");
  const content = () => ctx.services.content;
  const topicName = (slug, en) => (en ? TOPIC_EN[slug] : null) || TOPICS.find((t) => t.slug === slug)?.name || slug;

  /* ---------- the app's own routes, called in-process (follow / join logic is not duplicated here) ---------- */
  async function call(req, method, path, body = {}) {
    const route = ctx.router.match(method, path); if (!route) throw E.nf();
    return route.handler({ ...req, params: route.params, body, query: {} }, null);
  }

  /* ---------- what we know about the viewer ---------- */
  async function viewerFacts(uid) {
    const me = await db.get("SELECT id, prefs, country FROM users WHERE id=$1", [uid]);
    const pr = me?.prefs || {};
    const blocked = new Set([...(pr.blocked || []), ...(pr.blockedLinked || []), ...((pr.muted || {}).users || [])]);
    const tf = await db.all("SELECT kind, ref FROM topic_follows WHERE user_id=$1", [uid]);
    const followedTopics = new Set(tf.filter((r) => r.kind === "topic").map((r) => r.ref));
    const followedTags = new Set(tf.filter((r) => r.kind === "tag").map((r) => r.ref));
    const likes = new Set([...(pr.interests || []), ...followedTopics]);
    const fb = await db.all("SELECT kind, ref, action, topics, at FROM explore_feedback WHERE user_id=$1", [uid]);
    const prefs = await topicPrefs(uid);
    // learned weights: each answer moves its topics (and its kind) a little; older answers count less (half-life 30 days)
    const learned = {}, kindW = { user: 0, topic: 0, community: 0 };
    for (const f of fb) {
      const w = (W[f.action] || 0) * Math.pow(0.5, (Date.now() - Date.parse(f.at)) / (30 * DAY));
      let tp = f.topics; if (typeof tp === "string") { try { tp = JSON.parse(tp); } catch { tp = []; } }
      for (const t of Array.isArray(tp) ? tp : []) learned[t] = (learned[t] || 0) + w;
      if (kindW[f.kind] != null) kindW[f.kind] += Math.sign(w) * Math.min(1, Math.abs(w));
    }
    const gone = new Set(), rested = new Map();
    for (const f of fb) {
      const k = f.kind + ":" + f.ref;
      if (f.action === "not_interested" || f.action === "follow") gone.add(k);
      else if (f.action === "later") { if (Date.now() - Date.parse(f.at) < LATER_REST) gone.add(k); else rested.set(k, true); }
    }
    const today = fb.filter((f) => f.at >= dayStart()).length;
    return { uid, pr, blocked, followedTopics, followedTags, likes, learned, kindW, gone, rested, today, prefs, hidden: new Set(prefs.hidden), country: me?.country };
  }
  const learnScore = (V, topics) => topics.reduce((s, t) => s + (V.learned[t] || 0), 0);
  const firstLiked = (V, topics) => topics.find((t) => V.likes.has(t)) || topics.find((t) => (V.learned[t] || 0) > 0.5);

  /* ---------- candidates: pioneers ---------- */
  async function people(V) {
    const since14 = new Date(Date.now() - 14 * DAY).toISOString(), since30 = new Date(Date.now() - 30 * DAY).toISOString();
    const rows = await db.read.all(`SELECT u.id, u.handle, u.name, u.bio, u.color, u.badge, u.verified, u.avatar, u.cover, u.location, u.prefs, u.private, u.role, u.status,
        (SELECT COUNT(*) FROM posts p WHERE p.author=u.id AND p.status='published' AND p.visibility='public' AND p.created_at > $2) np,
        (SELECT MAX(p.created_at) FROM posts p WHERE p.author=u.id AND p.status='published' AND p.visibility='public') lastp,
        (SELECT COUNT(*) FROM reactions r JOIN posts p ON p.id=r.target WHERE p.author=u.id AND r.at > $3) rx,
        (SELECT COUNT(*) FROM follows f WHERE f.dst=u.id) fl,
        (SELECT COUNT(*) FROM follows a JOIN follows b ON b.src=a.dst WHERE a.src=$1 AND b.dst=u.id) mutual
      FROM users u WHERE u.id<>$1 AND u.status='active' AND (u.private IS NULL OR u.private=0) AND u.role<>'admin'
        AND u.id NOT IN (SELECT dst FROM follows WHERE src=$1) AND u.id NOT IN (SELECT dst FROM follow_requests WHERE src=$1)
      ORDER BY lastp DESC NULLS LAST LIMIT 300`, [V.uid, since14, since30]);
    const ptopics = rows.length ? await db.read.all(`SELECT author, topic, COUNT(*) n FROM posts WHERE status='published' AND visibility='public' AND topic IS NOT NULL AND author IN (${ph(rows.map((r) => r.id))}) GROUP BY author, topic`, rows.map((r) => r.id)) : [];
    const byAuthor = {}; for (const p of ptopics) (byAuthor[p.author] ||= []).push([p.topic, Number(p.n)]);
    let list = rows.filter((u) => !V.blocked.has(u.id) && !((u.prefs || {}).blocked || []).includes(V.uid) && !((u.prefs || {}).blockedLinked || []).includes(V.uid) && !V.gone.has("user:" + u.id));
    const mn = ctx.services.minors; if (mn?.filterSuggest) list = await mn.filterSuggest(list, V.uid); // v2.67: minors are never suggested to adults (and the reverse)
    return list.map((u) => {
      const posted = (byAuthor[u.id] || []).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
      const topics = [...new Set([...posted, ...((u.prefs || {}).interests || [])])].filter((t) => TOPICS.some((x) => x.slug === t)).slice(0, 4);
      if (topics.length && topics.every((t) => V.hidden.has(t))) return null;
      const shared = topics.filter((t) => V.likes.has(t)).length, mutual = Number(u.mutual) || 0, np = Number(u.np) || 0;
      const cover = picFrom(u.cover), photo = cover ? 4 : picFrom(avatarOf(u)) ? 1 : 0; // the deck is a stack of photos: a profile cover leads
      const days = u.lastp ? (Date.now() - Date.parse(u.lastp)) / DAY : 99;
      const score = shared * 3 + learnScore(V, topics) * 2 + V.kindW.user + Math.log2(1 + np) * 2 + Math.log2(1 + Number(u.rx)) + 3 / (1 + days) + Math.min(mutual, 5) * 1.5
        + Math.log2(1 + Number(u.fl)) * 0.5 + (u.verified ? 1 : 0) + photo - topics.filter((t) => V.hidden.has(t)).length * 3 - (V.rested.has("user:" + u.id) ? 1 : 0);
      const liked = firstLiked(V, topics);
      const why = mutual ? { ar: mutual === 1 ? "يتابعه شخص تتابعه" : `يتابعه ${AR(mutual)} ممن تتابعهم`, en: mutual === 1 ? "Followed by someone you follow" : `Followed by ${mutual} people you follow` }
        : liked ? { ar: `لأنك تحب «${topicName(liked)}»`, en: `Because you like “${topicName(liked, true)}”` }
        : np >= 2 ? { ar: "ينشر بانتظام هذا الأسبوع", en: "Posts regularly this week" } : { ar: "رائد نشط في مجتمع بلس", en: "An active pioneer on Mujtama Plus" };
      const main = topics[0];
      return { kind: "user", id: u.id, score, topics, item: {
        kind: "user", id: u.id, href: "#/u/" + encodeURIComponent(u.handle), name: u.name, handle: u.handle, verified: !!u.verified,
        role: u.badge || short(u.bio, 28) || null, place: u.location || null, posts: np, followers: Number(u.fl) || 0,
        img: cover || (main && Album.TOPIC_IMG[main] ? { key: Album.TOPIC_IMG[main] } : { key: "desert" }), cover: !!cover, avatar: u.avatar || null,
        color: u.color || null, topic: main || null, why: why.ar, whyEn: why.en, cta: "follow" } };
    }).filter(Boolean);
  }

  /* ---------- candidates: communities ---------- */
  async function communities(V) {
    const since = new Date(Date.now() - 14 * DAY).toISOString();
    const rows = await db.read.all(`SELECT c.id, c.name, c.descr, c.topic, c.color, c.location, c.settings, c.rules,
        (SELECT COUNT(*) FROM memberships m WHERE m.community=c.id AND m.role NOT IN ('pending','banned')) members,
        (SELECT COUNT(*) FROM posts p WHERE p.community=c.id AND p.status='published' AND p.created_at > $2) recent,
        (SELECT COUNT(*) FROM memberships m JOIN follows f ON f.dst=m.user_id AND f.src=$1 WHERE m.community=c.id AND m.role NOT IN ('pending','banned')) mutual
      FROM communities c WHERE c.type='public' AND c.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.community=c.id AND m.user_id=$1)
      ORDER BY recent DESC LIMIT 60`, [V.uid, since]);
    return rows.filter((c) => !V.gone.has("community:" + c.id) && !(c.topic && V.hidden.has(c.topic))).map((c) => {
      const topics = c.topic ? [c.topic] : [], mutual = Number(c.mutual) || 0, members = Number(c.members) || 0;
      const score = (V.likes.has(c.topic) ? 3 : 0) + learnScore(V, topics) * 2 + V.kindW.community + mutual * 2 + Math.log2(1 + Number(c.recent)) * 2 + Math.log2(1 + members) - (V.rested.has("community:" + c.id) ? 1 : 0);
      const why = mutual ? { ar: mutual === 1 ? "لأن شخصاً تتابعه عضو فيه" : `لأن ${AR(mutual)} ممن تتابعهم أعضاء فيه`, en: mutual === 1 ? "Because someone you follow is a member" : `Because ${mutual} people you follow are members` }
        : V.likes.has(c.topic) ? { ar: `لأنك تحب «${topicName(c.topic)}»`, en: `Because you like “${topicName(c.topic, true)}”` }
        : { ar: "مجتمع نشط هذا الأسبوع", en: "An active community this week" };
      const s = c.settings || {};
      return { kind: "community", id: c.id, score, topics, item: {
        kind: "community", id: c.id, href: "#/c/" + encodeURIComponent(c.id), name: c.name, place: c.location || null, members, descr: short(c.descr, 70) || null,
        img: picFrom(s.cover) || { key: Album.TOPIC_IMG[c.topic] || "meetup" }, color: c.color || null, topic: c.topic || null,
        rulesRequired: !!(s.rulesRequired && (c.rules || []).length) || !!(s.joinQuestions || []).length, why: why.ar, whyEn: why.en, cta: "join" } };
    });
  }

  /* ---------- topics: activity, co-interest ---------- */
  async function topicStats() {
    return cache.wrap("xdiscover:topics:" + dayStart().slice(0, 13), 10 * 60e3, async () => {
      const d1 = new Date(Date.now() - DAY).toISOString(), d7 = new Date(Date.now() - 7 * DAY).toISOString(), d14 = new Date(Date.now() - 14 * DAY).toISOString();
      const q = (since, until) => db.read.all(`SELECT topic, COUNT(*) n FROM posts WHERE status='published' AND visibility='public' AND topic IS NOT NULL AND created_at > $1${until ? " AND created_at <= $2" : ""} GROUP BY topic`, until ? [since, until] : [since]);
      const m = (rows) => Object.fromEntries(rows.map((r) => [r.topic, Number(r.n)]));
      const [t1, t7, tPrev] = [m(await q(d1)), m(await q(d7)), m(await q(d14, d7))];
      const fl = Object.fromEntries((await db.read.all("SELECT ref, COUNT(*) n FROM topic_follows WHERE kind='topic' GROUP BY ref")).map((r) => [r.ref, Number(r.n)]));
      const curated = (await db.read.all("SELECT slug, title FROM topic_pages").catch(() => [])).filter((r) => !TOPICS.some((t) => t.slug === r.slug));
      // co-interest: how often two topics appear together in members' interests (people who like X also like Y)
      const co = {};
      for (const u of await db.read.all("SELECT prefs FROM users WHERE status='active' LIMIT 2000")) {
        const it = [...new Set(((u.prefs || {}).interests || []).filter((x) => typeof x === "string"))];
        for (const a of it) for (const b of it) if (a !== b) { co[a] ||= {}; co[a][b] = (co[a][b] || 0) + 1; }
      }
      return { t1, t7, tPrev, fl, co, curated };
    });
  }
  async function topicCards(V) {
    const st = await topicStats();
    const all = [...TOPICS.map((t) => t.slug), ...st.curated.map((c) => c.slug)];
    return all.filter((s) => !V.followedTopics.has(s) && !V.hidden.has(s) && !V.gone.has("topic:" + s)).map((s) => {
      const week = st.t7[s] || 0;
      let best = null, bestN = 0; for (const l of V.likes) { const n = (st.co[l] || {})[s] || 0; if (n > bestN) { bestN = n; best = l; } }
      const learned = learnScore(V, [s]);
      const score = (best ? 2 + Math.log2(1 + bestN) : 0) + learned * 2 + V.kindW.topic + Math.log2(1 + week) * 1.5 + Math.log2(1 + (st.t1[s] || 0)) - (V.rested.has("topic:" + s) ? 1 : 0);
      const why = best ? { ar: `لأنك تحب «${topicName(best)}»`, en: `Because you like “${topicName(best, true)}”` }
        : learned > 0.5 ? { ar: "لأنك تابعت رواداً يكتبون فيه", en: "Because you followed pioneers who write about it" }
        : { ar: "رائج هذا الأسبوع", en: "Trending this week" };
      const name = st.curated.find((c) => c.slug === s)?.title || topicName(s);
      return { kind: "topic", id: s, score, topics: [s], item: { kind: "topic", id: s, href: "#/explore/topic/" + encodeURIComponent(s), name, nameEn: TOPIC_EN[s] || name, week, img: { key: Album.TOPIC_IMG[s] || "street" }, icon: TOPIC_ICON[s] || "sparkle", topic: s, why: why.ar, whyEn: why.en, cta: "follow" } };
    });
  }

  /** every candidate of each kind, best first (the deck takes them in a fixed rhythm of kinds) */
  async function candidates(V) {
    if (typeof V === "string") V = await viewerFacts(V);
    const by = (a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id));
    return { user: (await people(V)).sort(by), community: (await communities(V)).sort(by), topic: (await topicCards(V)).sort(by) };
  }
  /** GET /api/explore/deck */
  async function deck(user) {
    const V = await viewerFacts(user.id);
    const left = Math.max(0, DECK_SIZE - V.today);
    const pools = await candidates(V);
    const RHYTHM = ["user", "community", "user", "topic", "topic", "user", "community", "user", "topic", "user"];
    const out = [];
    for (let i = 0; out.length < left && i < 40; i++) {
      const want = RHYTHM[(V.today + out.length) % RHYTHM.length];
      const from = pools[want].length ? pools[want] : KINDS.map((k) => pools[k]).filter((p) => p.length).sort((a, b) => b[0].score - a[0].score)[0];
      if (!from) break;
      out.push(from.shift().item);
    }
    return { day: dayStart().slice(0, 10), total: DECK_SIZE, done: Math.min(V.today, DECK_SIZE), items: out, prefs: V.prefs };
  }

  /** POST /api/explore/deck/:kind/:id */
  async function answer(req, kind, ref, action) {
    if (!rl.hit("explore_swipe", req.user.id)) throw E.rate();
    if (!KINDS.includes(kind) || !ACTIONS.includes(action)) throw E.bad();
    ref = str(ref, 80, { required: true });
    let topics = [], result = null;
    if (kind === "user") {
      const u = await db.get("SELECT id, prefs FROM users WHERE id=$1 AND status='active'", [ref]); if (!u || u.id === req.user.id) throw E.nf();
      const posted = await db.all("SELECT topic, COUNT(*) n FROM posts WHERE author=$1 AND status='published' AND topic IS NOT NULL GROUP BY topic ORDER BY n DESC LIMIT 3", [ref]);
      topics = [...new Set([...posted.map((p) => p.topic), ...((u.prefs || {}).interests || [])])].slice(0, 4);
      if (action === "follow") result = await call(req, "PUT", "/api/follows/" + encodeURIComponent(ref));
    } else if (kind === "community") {
      const c = await db.get("SELECT id, topic FROM communities WHERE id=$1", [ref]); if (!c) throw E.nf();
      topics = c.topic ? [c.topic] : [];
      if (action === "follow") result = await call(req, "POST", "/api/communities/" + encodeURIComponent(ref) + "/join");
    } else {
      if (!TOPICS.some((t) => t.slug === ref) && !(await db.get("SELECT 1 x FROM topic_pages WHERE slug=$1", [ref]))) throw E.nf("الموضوع غير موجود");
      topics = [ref];
      if (action === "follow") result = await call(req, "PUT", "/api/follows/topic/" + encodeURIComponent(ref));
    }
    const at = now();
    await db.run(`INSERT INTO explore_feedback(user_id,kind,ref,action,topics,at) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT (user_id,kind,ref) DO UPDATE SET action=$4, topics=$5, at=$6`, [req.user.id, kind, ref, action, topics, at]);
    const state = kind === "community" ? (result?.role === "pending" ? "pending" : action === "follow" ? "member" : null) : kind === "user" ? (result?.state || (action === "follow" ? "following" : null)) : action === "follow" ? "following" : null;
    return { ok: true, kind, id: ref, action, state, done: Math.min(DECK_SIZE, (await viewerFactsCount(req.user.id))) };
  }
  const viewerFactsCount = async (uid) => Number((await db.get("SELECT COUNT(*) n FROM explore_feedback WHERE user_id=$1 AND at >= $2", [uid, dayStart()])).n);

  /* ---------- pinned / hidden topics ---------- */
  async function topicPrefs(uid) {
    const rows = await db.all("SELECT slug, state FROM explore_topic_prefs WHERE user_id=$1 ORDER BY at", [uid]);
    return { pinned: rows.filter((r) => r.state === "pin").map((r) => r.slug), hidden: rows.filter((r) => r.state === "hide").map((r) => r.slug) };
  }
  async function validSlug(slug) {
    slug = str(String(slug || ""), 70, { required: true });
    if (isTag(slug)) { const t = slug.slice(4).trim().replace(/^#/, ""); if (!/^[\p{L}\p{N}_]{1,60}$/u.test(t)) throw E.bad(); return "tag:" + t; } // tags arrive in their stored (canonical) form
    if (!TOPICS.some((t) => t.slug === slug) && !(await db.get("SELECT 1 x FROM topic_pages WHERE slug=$1", [slug]))) throw E.nf("الموضوع غير موجود");
    return slug;
  }
  async function setPref(uid, body) {
    if (!rl.hit("explore_swipe", uid)) throw E.rate();
    const slug = await validSlug(body.slug), state = String(body.state || "");
    if (!["pin", "hide", "none"].includes(state)) throw E.bad();
    if (state === "none") await db.run("DELETE FROM explore_topic_prefs WHERE user_id=$1 AND slug=$2", [uid, slug]);
    else {
      if (state === "pin" && Number((await db.get("SELECT COUNT(*) n FROM explore_topic_prefs WHERE user_id=$1 AND state='pin' AND slug<>$2", [uid, slug])).n) >= 8) throw E.bad("ثبّت ثمانية مواضيع على الأكثر");
      await db.run("INSERT INTO explore_topic_prefs(user_id,slug,state,at) VALUES($1,$2,$3,$4) ON CONFLICT (user_id,slug) DO UPDATE SET state=$3, at=$4", [uid, slug, state, now()]);
    }
    return topicPrefs(uid);
  }

  /* ---------- «مجرّة المواضيع» ---------- */
  async function tagStats() {
    return cache.wrap("xdiscover:tags:" + dayStart().slice(0, 13), 10 * 60e3, async () => {
      const d1 = new Date(Date.now() - DAY).toISOString(), d7 = new Date(Date.now() - 7 * DAY).toISOString(), d14 = new Date(Date.now() - 14 * DAY).toISOString();
      const rows = await db.read.all("SELECT tag, SUM(CASE WHEN created_at > $1 THEN 1 ELSE 0 END) t1, SUM(CASE WHEN created_at > $2 THEN 1 ELSE 0 END) t7, COUNT(*) t14 FROM post_hashtags WHERE created_at > $3 GROUP BY tag ORDER BY t7 DESC, t14 DESC LIMIT 40", [d1, d7, d14]);
      // a topic's own tag (#تصميم, #ذكاء_اصطناعي…) is that topic's bubble already
      return rows.filter((r) => Number(r.t14) >= 2 && !Classifier.topic("#" + r.tag)).slice(0, 4).map((r) => ({ tag: r.tag, t1: Number(r.t1), t7: Number(r.t7), t14: Number(r.t14) }));
    });
  }
  async function galaxy(user) {
    const st = await topicStats(), tags = await tagStats(), prefs = await topicPrefs(user.id);
    const tf = await db.all("SELECT kind, ref FROM topic_follows WHERE user_id=$1", [user.id]);
    const fol = new Set(tf.map((r) => r.kind + ":" + r.ref));
    const list = [...TOPICS.map((t) => t.slug), ...st.curated.map((c) => c.slug)].map((s) => ({ slug: s, kind: "topic", name: st.curated.find((c) => c.slug === s)?.title || topicName(s), nameEn: TOPIC_EN[s] || null,
      img: { key: Album.TOPIC_IMG[s] || "street" }, icon: TOPIC_ICON[s] || "sparkle", today: st.t1[s] || 0, week: st.t7[s] || 0, followers: st.fl[s] || 0, following: fol.has("topic:" + s) }));
    tags.forEach((t, i) => list.push({ slug: "tag:" + t.tag, kind: "tag", name: tagName(t.tag), nameEn: null, img: { key: TAG_PIC[t.tag] || TAG_IMG[i % TAG_IMG.length] }, icon: "fire", today: t.t1, week: t.t7, older: t.t14 - t.t7, followers: 0, following: fol.has("tag:" + t.tag) }));
    for (const t of list) { t.score = t.today * 3 + t.week + (t.older || 0) * 0.3 + Math.log2(1 + t.followers); t.pinned = prefs.pinned.includes(t.slug); t.hidden = prefs.hidden.includes(t.slug); }
    const live = list.filter((t) => !t.hidden);
    const rising = [...live].sort((a, b) => (b.today - b.week / 7) - (a.today - a.week / 7) || b.score - a.score)[0];
    if (rising && (rising.today > 0 || rising.week > 0)) rising.hot = true;
    list.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
    return { topics: list, count: live.length, prefs };
  }

  /* ---------- the zoomed topic page ---------- */
  async function topic(user, raw) {
    const slug = await validSlug(raw), tag = isTag(slug) ? slug.slice(4) : null;
    const V = await viewerFacts(user.id);
    const d1 = new Date(Date.now() - DAY).toISOString(), d7 = new Date(Date.now() - 7 * DAY).toISOString(), d14 = new Date(Date.now() - 14 * DAY).toISOString(), d30 = new Date(Date.now() - 30 * DAY).toISOString();
    const where = tag ? "p.id IN (SELECT post_id FROM post_hashtags WHERE tag=$1)" : "p.topic=$1";
    const count = async (a, b) => Number((await db.read.get(`SELECT COUNT(*) n FROM posts p WHERE ${where} AND p.status='published' AND p.visibility='public' AND p.created_at > $2${b ? " AND p.created_at <= $3" : ""}`, b ? [tag || slug, a, b] : [tag || slug, a])).n);
    const today = await count(d1), week = await count(d7), prev = await count(d14, d7);
    const authors = Number((await db.read.get(`SELECT COUNT(DISTINCT p.author) n FROM posts p WHERE ${where} AND p.status='published' AND p.created_at > $2`, [tag || slug, d30])).n);
    const followers = Number((await db.get("SELECT COUNT(*) n FROM topic_follows WHERE kind=$1 AND ref=$2", [tag ? "tag" : "topic", tag || slug])).n);
    const weekPct = prev ? Math.round(((week - prev) / prev) * 100) : week ? 100 : 0;
    const rows = await db.read.all(`SELECT p.*, (SELECT COUNT(*) FROM reactions r WHERE r.target=p.id) likes, (SELECT COUNT(*) FROM comments c WHERE c.post=p.id) comments FROM posts p
      WHERE ${where} AND p.status='published' AND p.visibility='public' AND p.sponsored=0 AND p.repost_of IS NULL ORDER BY p.created_at DESC LIMIT 120`, [tag || slug]);
    const vis = (await content().filterVisible(rows, user.id)).filter((r) => r.author !== user.id && !V.blocked.has(r.author));
    const score = (r) => Math.log2(1 + Number(r.likes) + 3 * Number(r.comments)) * 2 + (Album.picOf(r) ? 4 : 0) + 4 / (1 + (Date.now() - Date.parse(r.created_at)) / DAY);
    const best = [...vis].sort((a, b) => score(b) - score(a));
    const SPARE = ["dev", "phone", "meetup", "street", "desert", "picafe"];
    const stories = best.filter((r) => Album.words(r).title.length >= 8).slice(0, 3).map((r, i) => ({ id: r.id, title: Album.words(r).title, img: Album.picOf(r) || { key: i ? SPARE[(i + (tag ? 2 : 0)) % SPARE.length] : Album.TOPIC_IMG[slug] || "street" },
      readMin: Math.max(1, Math.round(String(r.text || "").split(/\s+/).length / 180)), likes: Number(r.likes) || 0 }));
    // pioneers who shine here: authors by engagement in this topic, not the viewer, none blocked / muted / blocking the viewer
    const eng = {}; for (const r of vis) eng[r.author] = (eng[r.author] || 0) + 1 + Number(r.likes) + 2 * Number(r.comments);
    const ids = Object.keys(eng).sort((a, b) => eng[b] - eng[a]).slice(0, 12);
    const us = ids.length ? await db.read.all(`SELECT * FROM users WHERE id IN (${ph(ids)}) AND status='active'`, ids) : [];
    const fol = new Set((await db.all("SELECT dst FROM follows WHERE src=$1", [user.id])).map((r) => r.dst));
    let ppl = us.filter((u) => !((u.prefs || {}).blocked || []).includes(user.id)).sort((a, b) => Number(fol.has(a.id)) - Number(fol.has(b.id)) || eng[b.id] - eng[a.id]);
    const mn = ctx.services.minors; if (mn?.filterSuggest) ppl = await mn.filterSuggest(ppl, user.id);
    const pioneers = ppl.slice(0, 3).map((u) => ({ ...ctx.services.users.pub(u), avatar: u.avatar || null, verified: u.verified || null, line: u.badge || short(u.bio, 22) || "@" + u.handle, following: fol.has(u.id) }));
    const tf = await db.get("SELECT 1 x FROM topic_follows WHERE user_id=$1 AND kind=$2 AND ref=$3", [user.id, tag ? "tag" : "topic", tag || slug]);
    const gx = (await galaxy(user)).topics.find((t) => t.slug === slug);
    return { slug, kind: tag ? "tag" : "topic", name: tag ? tagName(tag) : (await db.get("SELECT title FROM topic_pages WHERE slug=$1", [slug]))?.title || topicName(slug), nameEn: TOPIC_EN[slug] || null,
      img: gx?.img || { key: Album.TOPIC_IMG[slug] || "street" }, icon: TOPIC_ICON[slug] || (tag ? "fire" : "sparkle"), hot: !!gx?.hot,
      today, week, pioneers: authors + followers, weekPct, following: !!tf, pinned: V.prefs.pinned.includes(slug), hidden: V.prefs.hidden.includes(slug), stories, people: pioneers };
  }

  const r = ctx.router, AU = ctx.requireUser;
  const read = (fn) => AU(async (req) => { if (!rl.hit("explore_read", req.user.id)) throw E.rate(); return fn(req); });
  r.get("/api/explore/deck", read((req) => deck(req.user)));
  r.post("/api/explore/deck/:kind/:id", AU(async (req) => answer(req, String(req.params.kind), req.params.id, String((req.body || {}).action || ""))));
  r.get("/api/explore/galaxy", read((req) => galaxy(req.user)));
  r.get("/api/explore/topic/:slug", read((req) => topic(req.user, req.params.slug)));
  r.get("/api/explore/topics/prefs", read((req) => topicPrefs(req.user.id)));
  r.put("/api/explore/topics/prefs", AU(async (req) => setPref(req.user.id, req.body || {})));
  return { deck, candidates, answer, galaxy, topic, topicPrefs, setPref, viewerFacts }; // v2.175: viewerFacts — the phase-2 signals Explore «نبض الآن» orders by
};
Object.assign(module.exports, { picFrom, dayStart, DECK_SIZE, W });
