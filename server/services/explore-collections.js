/* v2.173 «استكشف — ملفات الأسبوع» (Explore phase 3, mockup A «رف المجلة»): weekly magazine collections. Migration 097.
 * • A collection («ملف الأسبوع») belongs to an ISO week in Riyadh time (`2026-W49` → «العدد ٤٩», Monday–Sunday). It is
 *   editorial («منتقى بعناية», made by staff in «الإدارة» → «ملفات الأسبوع») or auto («جمعناه لك», built once a week from the
 *   week's strong and rising topics and their best stories, and grown when new strong stories arrive). Its pages: a cover with the
 *   editor's word, then chapters — story (a post), pioneer spotlight (a member), pull-quote, full-bleed photo — and an end page.
 * • GET  /api/explore/collections — this week's shelf, personalised with the phase-2 signals: pinned topics lead, hidden topics
 *   leave, interests / followed topics / what the deck learned lift a collection; editorial first. «جديد» or «لك» per cover.
 * • GET  /api/explore/collections/archive?by=week|topic|saved — «أرشيف الأعداد»: earlier weeks grouped by week, or by topic, or
 *   the member's own saved collections («محفوظاتي», this week's included). Saving lives here, not on the saved-posts page.
 * • GET  /api/explore/collections/:id — the reader: resolved chapters (every story / person passes the visibility, block and
 *   mute rules for this viewer; a chapter the viewer may not see is skipped), the editor, readers, follow / save state, the next
 *   collection. Opening it records a read (POST …/:id/read {page} keeps the last page).
 * • POST/DELETE /api/explore/collections/:id/follow and /save. Followers get a notification (`collection_update`, through the
 *   notifications service: channels, quiet hours and mutes apply) when stories are added.
 * • Staff (admin / moderator): GET/POST /api/admin/explore/collections, GET/PUT /api/admin/explore/collections/:id.
 * All member routes need a signed-in member and are rate limited (explore_read, explore_collect, explore_edit). No Pi price. */
const { E, str, id, now, TOPICS } = require("../lib/core");
const Album = require("./explore-album");

const DAY = 864e5;
const STAFF = ["admin", "moderator"];
const KINDS = ["editorial", "auto"];
const CHAPTERS = ["story", "pioneer", "quote", "photo"];
const MAX_CH = 12, AUTO_PER_WEEK = 2, AUTO_MAX_CH = 8;
const COLORS = ["#6b3fa0", "#d0245f", "#ffd447", "#0a7d6a", "#ff8a3d", "#3da5ff"];
const TOPIC_COLOR = { pi: "#6b3fa0", startups: "#d0245f", learn: "#ffd447", invest: "#0a7d6a", design: "#3da5ff", games: "#0a7d6a", ai: "#6b3fa0", dev: "#6b3fa0" };
const TOPIC_EN = { ai: "AI", dev: "Programming", startups: "Startups", invest: "Investing", pi: "Pi Network", design: "Design", games: "Games", learn: "Learning" };
/* auto collections get a magazine title per topic (Arabic, English) */
const AUTO_TITLE = {
  learn: ["دليل الرائد الجديد", "The new pioneer's guide"], startups: ["أفكار تبدأ صغيرة", "Ideas that start small"], pi: ["أفضل ما في منظومة الباي", "The best of the Pi ecosystem"],
  ai: ["الذكاء الاصطناعي بين أيدي الرواد", "AI in pioneers' hands"], dev: ["مطوّرون من حيّك", "Developers near you"], design: ["تصاميم تلفت النظر", "Designs that stand out"],
  invest: ["مال وأعمال الأسبوع", "This week in money and business"], games: ["ألعاب يبنيها الرواد", "Games pioneers build"]
};
/* the static album photos (assets/explore/img/<key>-{s,m,l}.webp) a cover or a chapter may use by key */
const KEYS = (() => { try { return new Set(require("node:fs").readdirSync(require("node:path").join(__dirname, "../../assets/explore/img")).map((f) => (/^([a-z]+)-m\.webp$/.exec(f) || [])[1]).filter(Boolean)); } catch { return new Set(); } })();
const MEDIA = /^\/media\/[\w.-]{6,80}$/;
const STATIC = /^\/assets\/explore\/img\/([a-z]+)-[lms]\.webp$/;
const AV = /^\/assets\/explore\/img\/av-[a-z]+\.webp$/;
const POS = /^\d{1,3}% \d{1,3}%$/;
const HEX = /^#[0-9a-f]{6}$/i;

/* ---------- weeks (ISO, Monday first, Riyadh time) ---------- */
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
function weekOf(t = Date.now()) {
  const d = new Date(t + 3 * 3600e3), day = (d.getUTCDay() + 6) % 7;
  const mon = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
  const y = new Date(mon + 3 * DAY).getUTCFullYear(), jan4 = Date.UTC(y, 0, 4), w1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
  const issue = Math.round((mon - w1) / (7 * DAY)) + 1;
  return { key: `${y}-W${String(issue).padStart(2, "0")}`, issue, from: ymd(mon), to: ymd(mon + 6 * DAY), start: new Date(mon - 3 * 3600e3).toISOString() };
}
function weekByKey(k) {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(k || "")); if (!m) return null;
  const y = +m[1], jan4 = Date.UTC(y, 0, 4), w1 = jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY;
  return weekOf(w1 + (+m[2] - 1) * 7 * DAY + 12 * 3600e3);
}
const prevWeek = (w, n = 1) => weekOf(Date.parse(w.start) - n * 7 * DAY + 12 * 3600e3);

/** a picture the client can draw: a real upload, a static album photo key, or a demo avatar */
function picFrom(u) {
  if (!u || typeof u !== "string") return null;
  if (MEDIA.test(u)) return { src: u };
  if (KEYS.has(u)) return { key: u };
  const m = STATIC.exec(u); if (m) return { key: m[1] };
  if (AV.test(u)) return { src: u };
  return null;
}
const avatarOf = (u) => { const a = u && u.avatar; return !a ? null : typeof a === "string" ? a : a["400"] || a["200"] || a["64"] || null; };
const short = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, "") + "…"; };
const isTag = (t) => String(t || "").startsWith("tag:");
const J = (v) => { if (!v) return {}; if (typeof v === "object") return v; try { return JSON.parse(v); } catch { return {}; } };

module.exports = (ctx) => {
  const { db, cache, rl } = ctx;
  const ph = (a, k = 0) => a.map((_, i) => "$" + (i + 1 + k)).join(",");
  const content = () => ctx.services.content;
  const isStaff = (u) => !!u && STAFF.includes(u.role);
  const topicName = (t, en) => !t ? null : isTag(t) ? t.slice(4).replace(/_/g, " ") : (en ? TOPIC_EN[t] : null) || TOPICS.find((x) => x.slug === t)?.name || t;

  /* ---------- the viewer: phase-2 signals (interests, followed topics, pinned / hidden, what the deck learned) ---------- */
  async function viewer(uid) {
    const me = await db.get("SELECT id, prefs, role FROM users WHERE id=$1", [uid]);
    const pr = me?.prefs || {};
    const blocked = new Set([...(pr.blocked || []), ...(pr.blockedLinked || []), ...((pr.muted || {}).users || [])]);
    const tf = await db.all("SELECT kind, ref FROM topic_follows WHERE user_id=$1", [uid]);
    const likes = new Set([...(pr.interests || []), ...tf.map((r) => (r.kind === "tag" ? "tag:" + r.ref : r.ref))]);
    const prefs = ctx.services.exploreDiscover ? await ctx.services.exploreDiscover.topicPrefs(uid) : { pinned: [], hidden: [] };
    const learned = {};
    const W = { follow: 1.5, later: -0.3, not_interested: -1.5 };
    for (const f of await db.all("SELECT action, topics, at FROM explore_feedback WHERE user_id=$1", [uid]).catch(() => [])) {
      const w = (W[f.action] || 0) * Math.pow(0.5, (Date.now() - Date.parse(f.at)) / (30 * DAY));
      let tp = f.topics; if (typeof tp === "string") { try { tp = JSON.parse(tp); } catch { tp = []; } }
      for (const t of Array.isArray(tp) ? tp : []) learned[t] = (learned[t] || 0) + w;
    }
    return { uid, role: me?.role, blocked, likes, pinned: new Set(prefs.pinned), hidden: new Set(prefs.hidden), learned };
  }

  /* ---------- chapters: resolved for one viewer ---------- */
  async function chaptersOf(ids) {
    if (!ids.length) return {};
    const rows = await db.all(`SELECT collection_id, idx, type, ref, data, added_at FROM explore_collection_chapters WHERE collection_id IN (${ph(ids)}) ORDER BY collection_id, idx`, ids);
    const by = {}; for (const r of rows) (by[r.collection_id] ||= []).push({ ...r, data: J(r.data) }); return by;
  }
  const readMin = (p) => Math.max(1, Math.round(Number((p.data || {}).readingMin) || String(p.text || "").split(/\s+/).length / 180));
  /** chapters a viewer may see, resolved (posts through content.filterVisible, people through blocks / status), in order */
  async function resolve(chs, V) {
    const postIds = [...new Set(chs.filter((c) => (c.type === "story" || c.type === "photo") && c.ref).map((c) => c.ref))];
    const posts = postIds.length ? await db.read.all(`SELECT p.* FROM posts p WHERE p.id IN (${ph(postIds)}) AND p.status='published'`, postIds) : [];
    const seen = new Set((await content().filterVisible(posts, V.uid)).filter((p) => !V.blocked.has(p.author)).map((p) => p.id));
    const userIds = [...new Set([...posts.map((p) => p.author), ...chs.filter((c) => (c.type === "pioneer" || c.type === "quote") && c.ref).map((c) => c.ref)])];
    const users = userIds.length ? Object.fromEntries((await db.read.all(`SELECT * FROM users WHERE id IN (${ph(userIds)})`, userIds)).map((u) => [u.id, u])) : {};
    const okUser = (u) => u && u.status === "active" && !V.blocked.has(u.id) && !((u.prefs || {}).blocked || []).includes(V.uid) && !((u.prefs || {}).blockedLinked || []).includes(V.uid);
    const P = Object.fromEntries(posts.map((p) => [p.id, p]));
    const person = (u) => u && ({ id: u.id, name: u.name, handle: u.handle, color: u.color || null, avatar: u.avatar || null, verified: u.verified || null, badge: u.badge || null });
    const fol = new Set((await db.all("SELECT dst FROM follows WHERE src=$1", [V.uid])).map((r) => r.dst));
    const out = [];
    for (const c of chs) {
      const d = c.data || {};
      if (c.type === "story") {
        const p = P[c.ref]; if (!p || !seen.has(p.id) || !okUser(users[p.author])) continue;
        const w = Album.words(p), text = String(p.text || "").replace(/\s+/g, " ").trim();
        const body = d.text || (w.title && text.startsWith(w.title.replace(/…$/, "")) ? text.slice(w.title.replace(/…$/, "").length).trim() : text);
        out.push({ type: "story", post: p.id, title: d.title || p.title || w.title, text: short(body, 260), pull: d.pull ? short(d.pull, 140) : null, img: picFrom(d.img) || Album.picOf(p) || { key: Album.TOPIC_IMG[p.topic] || "street" }, pos: POS.test(d.pos || "") ? d.pos : null,
          readMin: readMin(p), author: person(users[p.author]) });
      } else if (c.type === "pioneer") {
        const u = users[c.ref]; if (!okUser(u) || (u.private && !d.allowPrivate)) continue;
        const n = Number((await db.get("SELECT COUNT(*) n FROM follows WHERE dst=$1", [u.id])).n) || 0;
        const facts = Array.isArray(d.facts) && d.facts.length ? d.facts.slice(0, 3) : [
          { v: Math.max(1, Math.floor((Date.now() - Date.parse(u.created_at || Date.now())) / (30 * DAY))), u: "months" },
          { v: Number((await db.get("SELECT COUNT(*) n FROM posts WHERE author=$1 AND status='published'", [u.id])).n) || 0, u: "posts" },
          { v: n, u: "followers" }];
        out.push({ type: "pioneer", user: { ...person(u), following: fol.has(u.id) }, img: picFrom(d.img) || picFrom(u.cover) || picFrom(avatarOf(u)), role: d.role || u.badge || null, place: d.place || u.location || null,
          blurb: short(d.blurb || u.bio || "", 180) || null, facts, label: d.label === "f" ? "f" : "m" });
      } else if (c.type === "quote") {
        const u = c.ref ? users[c.ref] : null; if (c.ref && !okUser(u)) continue;
        if (!d.text) continue;
        out.push({ type: "quote", text: short(d.text, 220), textEn: d.textEn ? short(d.textEn, 220) : null, by: { name: d.name || u?.name || "", line: d.line || u?.badge || null, avatar: picFrom(d.avatar)?.src ? d.avatar : avatarOf(u), handle: u?.handle || null } });
      } else if (c.type === "photo") {
        const p = c.ref ? P[c.ref] : null; if (c.ref && (!p || !seen.has(p.id))) continue;
        const img = picFrom(d.img) || (p && Album.picOf(p)); if (!img) continue;
        out.push({ type: "photo", img, pos: POS.test(d.pos || "") ? d.pos : null, caption: d.caption || (p ? Album.words(p).title : ""), credit: d.credit || (p && users[p.author] ? users[p.author].name : null), post: p ? p.id : null });
      }
    }
    return out;
  }
  const minutes = (pages) => pages.reduce((s, c) => s + (c.type === "story" ? c.readMin : c.type === "pioneer" ? 2 : 1), 0);

  /* ---------- summaries ---------- */
  async function memberState(uid, ids) {
    if (!ids.length) return { f: new Set(), s: new Set() };
    const f = await db.all(`SELECT collection_id FROM explore_collection_follows WHERE user_id=$1 AND collection_id IN (${ph(ids, 1)})`, [uid, ...ids]);
    const s = await db.all(`SELECT collection_id FROM explore_collection_saves WHERE user_id=$1 AND collection_id IN (${ph(ids, 1)})`, [uid, ...ids]);
    return { f: new Set(f.map((r) => r.collection_id)), s: new Set(s.map((r) => r.collection_id)) };
  }
  const liked = (c, V) => !!c.topic && (V.likes.has(c.topic) || V.pinned.has(c.topic) || (V.learned[c.topic] || 0) > 0.5);
  function summary(c, pages, V, st) {
    const w = weekByKey(c.week) || weekOf();
    return { id: c.id, title: c.title, titleEn: c.title_en || null, kind: c.kind, topic: c.topic || null, topicName: topicName(c.topic), topicNameEn: topicName(c.topic, true),
      color: HEX.test(c.color || "") ? c.color : COLORS[0], img: picFrom(c.cover) || pages.find((p) => p.img)?.img || { key: "street" }, pos: POS.test(c.cover_pos || "") ? c.cover_pos : null,
      stories: pages.length, minutes: minutes(pages), week: c.week, issue: w.issue, from: w.from, to: w.to,
      tag: c.kind === "auto" && liked(c, V) ? "for" : "new", following: st.f.has(c.id), saved: st.s.has(c.id), state: c.status };
  }
  /** published collections → summaries this viewer may see (hidden topics leave unless `keepHidden`), with their pages */
  async function present(rows, V, { keepHidden = false } = {}) {
    rows = rows.filter((c) => keepHidden || !(c.topic && V.hidden.has(c.topic)));
    const by = await chaptersOf(rows.map((c) => c.id)), st = await memberState(V.uid, rows.map((c) => c.id));
    const out = [];
    for (const c of rows) { const pages = await resolve(by[c.id] || [], V); if (pages.length) out.push({ c, pages, s: summary(c, pages, V, st) }); }
    return out;
  }

  /* ---------- the weekly auto-build («جمعناه لك») and growth ---------- */
  async function notifyFollowers(cid, added) {
    if (!added) return 0;
    const fs = await db.all("SELECT user_id FROM explore_collection_follows WHERE collection_id=$1", [cid]);
    let n = 0; for (const f of fs) if (await ctx.services.notify?.notify(f.user_id, "collection_update", { ref: cid }).catch(() => null)) n++;
    return n;
  }
  async function strongStories(topic, since, notIn = []) {
    const rows = await db.read.all(`SELECT p.*, (SELECT COUNT(*) FROM reactions r WHERE r.target=p.id) likes, (SELECT COUNT(*) FROM comments c WHERE c.post=p.id) comments FROM posts p
      WHERE p.topic=$1 AND p.status='published' AND p.visibility='public' AND p.community IS NULL AND p.sponsored=0 AND p.repost_of IS NULL AND p.created_at > $2 ORDER BY p.created_at DESC LIMIT 200`, [topic, since]);
    const authors = [...new Set(rows.map((r) => r.author))];
    const ok = authors.length ? new Set((await db.read.all(`SELECT id FROM users WHERE id IN (${ph(authors)}) AND status='active' AND (private IS NULL OR private=0)`, authors)).map((u) => u.id)) : new Set();
    const score = (r) => Math.log2(1 + Number(r.likes) + 3 * Number(r.comments)) * 2 + (Album.picOf(r) ? 2 : 0) + 2 / (1 + (Date.now() - Date.parse(r.created_at)) / DAY);
    return rows.filter((r) => ok.has(r.author) && !notIn.includes(r.id) && Album.words(r).title.length >= 8).sort((a, b) => score(b) - score(a));
  }
  /** the week's strong and rising topics: posts this week × growth over the week before (one per topic, never one already used) */
  async function risingTopics(w, taken) {
    const d7 = w.start, d14 = prevWeek(w).start;
    const q = (a, b) => db.read.all(`SELECT topic, COUNT(*) n FROM posts WHERE status='published' AND visibility='public' AND topic IS NOT NULL AND created_at > $1 AND created_at <= $2 GROUP BY topic`, [a, b]);
    const end = new Date(Date.parse(w.start) + 7 * DAY).toISOString();
    const cur = Object.fromEntries((await q(d7, end)).map((r) => [r.topic, Number(r.n)])), prev = Object.fromEntries((await q(d14, d7)).map((r) => [r.topic, Number(r.n)]));
    return Object.keys(cur).filter((t) => TOPICS.some((x) => x.slug === t) && !taken.has(t) && cur[t] >= 3)
      .sort((a, b) => cur[b] * (1 + cur[b] / (1 + (prev[b] || 0))) - cur[a] * (1 + cur[a] / (1 + (prev[a] || 0))) || a.localeCompare(b));
  }
  async function buildAuto(w = weekOf()) {
    const have = await db.all("SELECT id, topic FROM explore_collections WHERE week=$1 AND kind='auto'", [w.key]);
    let made = 0;
    if (have.length < AUTO_PER_WEEK) {
      const taken = new Set((await db.all("SELECT topic FROM explore_collections WHERE week=$1", [w.key])).map((r) => r.topic).filter(Boolean));
      for (const t of await risingTopics(w, taken)) {
        if (have.length + made >= AUTO_PER_WEEK) break;
        const st = await strongStories(t, w.start); if (st.length < 2) continue;
        const chs = st.slice(0, 3).map((p) => ({ type: "story", ref: p.id, data: {} }));
        const eng = {}; for (const p of st) eng[p.author] = (eng[p.author] || 0) + 1 + Number(p.likes) + 2 * Number(p.comments);
        const star = Object.keys(eng).sort((a, b) => eng[b] - eng[a])[0]; if (star) chs.splice(1, 0, { type: "pioneer", ref: star, data: {} });
        const q = st.map((p) => String(p.text || "").replace(/\s+/g, " ").trim()).find((x) => x.length >= 30 && x.length <= 160 && !/[#@]|https?:/.test(x));
        const qp = q && st.find((p) => String(p.text || "").replace(/\s+/g, " ").trim() === q);
        if (q) chs.splice(Math.min(3, chs.length), 0, { type: "quote", ref: qp.author, data: { text: q } });
        const ph = st.find((p) => Album.picOf(p) && !chs.some((c) => c.ref === p.id)); if (ph) chs.push({ type: "photo", ref: ph.id, data: {} });
        const [ar, en] = AUTO_TITLE[t] || [`«${topicName(t)}» هذا الأسبوع`, `${topicName(t, true)} this week`];
        const cid = `xc_${w.key.replace("-", "").toLowerCase()}_${t}`, at = now(), cover = Album.picOf(st[0]);
        const ins = await db.run(`INSERT INTO explore_collections(id,week,kind,status,title,title_en,topic,color,cover,note,note_en,data,created_at,updated_at,published_at)
          VALUES($1,$2,'auto','published',$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$11) ON CONFLICT DO NOTHING`,
          [cid, w.key, ar, en, t, TOPIC_COLOR[t] || COLORS[made % COLORS.length], cover ? (cover.src || cover.key) : Album.TOPIC_IMG[t] || "street",
            `جمعنا لك أقوى ما كُتب هذا الأسبوع في «${topicName(t)}»: قصص، ورائد يلمع فيه، وما يقوله الرواد. نضيف إليه كلما ظهرت قصة قوية.`,
            `We gathered the strongest of “${topicName(t, true)}” this week: stories, a pioneer who shines in it and what pioneers say. We add to it whenever a strong story appears.`, {}, at]);
        if (!ins || ins.changes === 0) continue;
        for (const [i, c] of chs.entries()) await db.run("INSERT INTO explore_collection_chapters(collection_id,idx,type,ref,data,added_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING", [cid, i, c.type, c.ref, c.data, at]);
        made++;
      }
    }
    // growth: new strong stories in an auto collection's topic since it was last touched are added (followers are told)
    for (const c of await db.all("SELECT id, topic, updated_at FROM explore_collections WHERE week=$1 AND kind='auto' AND status='published'", [w.key])) {
      if (!c.topic || isTag(c.topic)) continue;
      const chs = await db.all("SELECT idx, ref FROM explore_collection_chapters WHERE collection_id=$1 ORDER BY idx", [c.id]);
      if (chs.length >= AUTO_MAX_CH) continue;
      const fresh = (await strongStories(c.topic, c.updated_at, chs.map((x) => x.ref).filter(Boolean))).filter((p) => Number(p.likes) + Number(p.comments) >= 2).slice(0, AUTO_MAX_CH - chs.length);
      if (!fresh.length) continue;
      const at = now(); let idx = chs.length ? Math.max(...chs.map((x) => Number(x.idx))) + 1 : 0;
      for (const p of fresh) await db.run("INSERT INTO explore_collection_chapters(collection_id,idx,type,ref,data,added_at) VALUES($1,$2,'story',$3,$4,$5) ON CONFLICT DO NOTHING", [c.id, idx++, p.id, {}, at]);
      await db.run("UPDATE explore_collections SET updated_at=$1 WHERE id=$2", [at, c.id]);
      await notifyFollowers(c.id, fresh.length);
    }
    return made;
  }
  const ensureWeek = (w = weekOf()) => cache.wrap("xcoll:auto:" + w.key + ":" + new Date().toISOString().slice(0, 13), 30 * 60e3, () => buildAuto(w).catch(() => 0));

  /* ---------- the shelf ---------- */
  async function rail(user) {
    const w = weekOf(); await ensureWeek(w);
    const V = await viewer(user.id);
    const rows = await db.all("SELECT * FROM explore_collections WHERE week=$1 AND status='published' ORDER BY published_at", [w.key]);
    const items = (await present(rows, V)).map((x) => ({ ...x, score: (x.c.kind === "editorial" ? 100 : 0) + (x.c.topic && V.pinned.has(x.c.topic) ? 8 : 0) + (liked(x.c, V) ? 3 : 0) + (V.learned[x.c.topic] || 0) + (x.s.following ? 1 : 0) - Date.parse(x.c.published_at || x.c.created_at) / 1e13 }))
      .sort((a, b) => b.score - a.score);
    return { week: w.key, issue: w.issue, from: w.from, to: w.to, items: items.map((x) => x.s), staff: isStaff(user) };
  }

  /* ---------- the archive ---------- */
  async function archive(user, by) {
    by = ["week", "topic", "saved"].includes(by) ? by : "week";
    const w = weekOf(), V = await viewer(user.id);
    const rows = by === "saved" ? await db.all("SELECT c.* FROM explore_collections c JOIN explore_collection_saves s ON s.collection_id=c.id AND s.user_id=$1 WHERE c.status='published' ORDER BY s.at DESC", [user.id])
      : await db.all("SELECT * FROM explore_collections WHERE status='published' AND week<$1 ORDER BY week DESC, published_at LIMIT 120", [w.key]);
    const items = (await present(rows, V, { keepHidden: by === "saved" })).map((x) => x.s);
    if (by === "topic") {
      const g = {}; for (const s of items) { const k = s.topic || "other"; (g[k] ||= { topic: s.topic, name: s.topicName || "منوّعات", nameEn: s.topicNameEn || "Miscellany", items: [] }).items.push(s); }
      return { by, week: w.key, groups: Object.values(g).sort((a, b) => b.items.length - a.items.length || String(a.name).localeCompare(String(b.name))) };
    }
    if (by === "saved") return { by, week: w.key, groups: items.length ? [{ saved: true, items }] : [] };
    const g = {}; for (const s of items) (g[s.week] ||= { week: s.week, issue: s.issue, from: s.from, to: s.to, items: [] }).items.push(s);
    return { by, week: w.key, groups: Object.values(g).sort((a, b) => b.week.localeCompare(a.week)).slice(0, 26) };
  }

  /* ---------- the reader ---------- */
  async function one(user, cid) {
    cid = str(cid, 80, { required: true });
    const c = await db.get("SELECT * FROM explore_collections WHERE id=$1", [cid]);
    if (!c || (c.status !== "published" && !isStaff(user))) throw E.nf("الملف غير موجود");
    const V = await viewer(user.id);
    const pages = await resolve((await chaptersOf([cid]))[cid] || [], V);
    if (!pages.length && !isStaff(user)) throw E.nf("الملف غير موجود");
    const st = await memberState(user.id, [cid]), s = summary(c, pages, V, st);
    const ed = c.editor ? await db.get("SELECT id, name, handle, avatar, badge, color, status FROM users WHERE id=$1", [c.editor]) : null;
    const d = J(c.data);
    const readers = Number((await db.get("SELECT COUNT(*) n FROM explore_collection_reads WHERE collection_id=$1", [cid])).n) || 0;
    const mine = await db.get("SELECT page FROM explore_collection_reads WHERE user_id=$1 AND collection_id=$2", [user.id, cid]);
    if (c.status === "published") await db.run("INSERT INTO explore_collection_reads(user_id,collection_id,page,at) VALUES($1,$2,0,$3) ON CONFLICT (user_id,collection_id) DO UPDATE SET at=$3", [user.id, cid, now()]);
    // the next collection: the following one on this week's shelf (or the newest one of its own week)
    let next = null;
    try { const r = (await rail(user)).items; const i = r.findIndex((x) => x.id === cid); next = r.filter((x) => x.id !== cid)[i < 0 ? 0 : i % Math.max(1, r.length - 1)] || null; } catch { next = null; }
    return { ...s, note: c.note || null, noteEn: c.note_en || null,
      editor: ed && ed.status === "active" ? { id: ed.id, name: ed.name, handle: ed.handle, avatar: ed.avatar || null, color: ed.color || null, role: d.editorRole || ed.badge || null, roleEn: d.editorRoleEn || null, sign: d.sign || String(ed.name || "").split(/\s+/)[0] } : null,
      readers: readers + (mine ? 0 : c.status === "published" ? 1 : 0), page: mine ? Number(mine.page) : 0, pages, next };
  }
  async function readAt(user, cid, page) {
    if (!rl.hit("explore_collect", user.id)) throw E.rate();
    const p = Math.max(0, Math.min(MAX_CH + 2, Math.floor(Number(page) || 0)));
    const c = await db.get("SELECT id FROM explore_collections WHERE id=$1 AND status='published'", [str(cid, 80, { required: true })]); if (!c) throw E.nf("الملف غير موجود");
    await db.run("INSERT INTO explore_collection_reads(user_id,collection_id,page,at) VALUES($1,$2,$3,$4) ON CONFLICT (user_id,collection_id) DO UPDATE SET page=$3, at=$4", [user.id, c.id, p, now()]);
    return { ok: true, page: p };
  }
  async function toggle(user, cid, what, on) {
    if (!rl.hit("explore_collect", user.id)) throw E.rate();
    const c = await db.get("SELECT id FROM explore_collections WHERE id=$1 AND status='published'", [str(cid, 80, { required: true })]); if (!c) throw E.nf("الملف غير موجود");
    const t = what === "follow" ? "explore_collection_follows" : "explore_collection_saves";
    if (on) await db.run(`INSERT INTO ${t}(user_id,collection_id,at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [user.id, c.id, now()]);
    else await db.run(`DELETE FROM ${t} WHERE user_id=$1 AND collection_id=$2`, [user.id, c.id]);
    const st = await memberState(user.id, [c.id]);
    return { ok: true, id: c.id, following: st.f.has(c.id), saved: st.s.has(c.id) };
  }

  /* ---------- the staff editor («منتقى بعناية») ---------- */
  async function cleanChapters(list) {
    if (!Array.isArray(list)) throw E.bad("الفصول غير صالحة");
    if (list.length > MAX_CH) throw E.bad(`اثنا عشر فصلاً على الأكثر`);
    const out = [];
    for (const raw of list) {
      const type = String(raw?.type || ""); if (!CHAPTERS.includes(type)) throw E.bad("نوع فصل غير معروف");
      const d = raw.data && typeof raw.data === "object" ? raw.data : {}, data = {};
      let ref = raw.ref == null || raw.ref === "" ? null : str(String(raw.ref).trim().replace(/^@/, ""), 80);
      for (const k of ["title", "pull", "text", "textEn", "name", "line", "caption", "credit", "role", "place", "blurb"]) if (d[k] != null && String(d[k]).trim()) data[k] = str(String(d[k]).trim(), k === "text" || k === "textEn" || k === "blurb" ? 400 : 140);
      for (const k of ["img", "avatar"]) if (d[k]) { if (!picFrom(String(d[k]))) throw E.bad("صورة غير صالحة"); data[k] = String(d[k]); }
      if (d.pos) { if (!POS.test(String(d.pos))) throw E.bad("موضع الصورة غير صالح"); data.pos = String(d.pos); }
      if (Array.isArray(d.facts)) data.facts = d.facts.slice(0, 3).map((f) => ({ v: Math.max(0, Math.min(1e9, Number(f?.v) || 0)), u: ["years", "months", "posts", "followers", "orders"].includes(f?.u) ? f.u : undefined, l: f?.l ? str(String(f.l), 30) : undefined, plus: !!f?.plus }));
      if (type === "story" || (type === "photo" && ref)) {
        if (!ref) throw E.bad("اختر منشوراً للقصة");
        const p = await db.get("SELECT id FROM posts WHERE id=$1 AND status='published' AND visibility='public'", [ref]); if (!p) throw E.bad("المنشور غير موجود أو غير عام");
      } else if (type === "pioneer" || (type === "quote" && ref)) {
        if (!ref) throw E.bad("اختر رائداً");
        const u = await db.get("SELECT id FROM users WHERE (id=$1 OR handle=$1) AND status='active'", [ref]); if (!u) throw E.bad("الرائد غير موجود"); ref = u.id;
      }
      if (type === "quote" && !data.text) throw E.bad("اكتب نص الاقتباس");
      if (type === "photo" && !ref && !data.img) throw E.bad("اختر صورة");
      out.push({ type, ref, data });
    }
    return out;
  }
  async function cleanHead(b, cur = {}) {
    const title = str(b.title ?? cur.title, 80, { required: true, min: 3 });
    const topic = b.topic === undefined ? cur.topic || null : b.topic ? String(b.topic) : null;
    if (topic && !TOPICS.some((t) => t.slug === topic) && !/^tag:[\p{L}\p{N}_]{1,60}$/u.test(topic)) throw E.bad("الموضوع غير معروف");
    const color = b.color === undefined ? cur.color || COLORS[0] : String(b.color); if (!HEX.test(color)) throw E.bad("لون غير صالح");
    const cover = b.cover === undefined ? cur.cover || null : b.cover ? String(b.cover) : null; if (cover && !picFrom(cover)) throw E.bad("صورة الغلاف غير صالحة");
    const pos = b.pos === undefined ? cur.cover_pos || null : b.pos ? String(b.pos) : null; if (pos && !POS.test(pos)) throw E.bad("موضع الصورة غير صالح");
    const status = b.status === undefined ? cur.status || "draft" : String(b.status); if (!["draft", "published"].includes(status)) throw E.bad("حالة غير صالحة");
    const opt = (k, max, c) => (b[k] === undefined ? c ?? null : b[k] ? str(String(b[k]), max) : null);
    return { title, title_en: opt("titleEn", 80, cur.title_en), topic, color, cover, cover_pos: pos, status, note: opt("note", 500, cur.note), note_en: opt("noteEn", 500, cur.note_en) };
  }
  const adminRow = async (c) => ({ id: c.id, week: c.week, issue: (weekByKey(c.week) || weekOf()).issue, kind: c.kind, state: c.status, title: c.title, titleEn: c.title_en, topic: c.topic, color: c.color, cover: c.cover, pos: c.cover_pos, note: c.note, noteEn: c.note_en,
    chapters: (await db.all("SELECT idx, type, ref, data FROM explore_collection_chapters WHERE collection_id=$1 ORDER BY idx", [c.id])).map((r) => ({ type: r.type, ref: r.ref, data: J(r.data) })), updatedAt: c.updated_at });
  async function adminList() {
    const w = weekOf(), rows = await db.all("SELECT * FROM explore_collections WHERE week>=$1 ORDER BY week DESC, published_at DESC, created_at DESC LIMIT 40", [prevWeek(w, 4).key]);
    return { week: w.key, issue: w.issue, from: w.from, to: w.to, topics: TOPICS.map((t) => ({ slug: t.slug, name: t.name, nameEn: TOPIC_EN[t.slug] || t.slug })), colors: COLORS, keys: [...KEYS].sort(), items: await Promise.all(rows.map(adminRow)) };
  }
  async function save(user, cid, b) {
    if (!rl.hit("explore_edit", user.id)) throw E.rate();
    const cur = cid ? await db.get("SELECT * FROM explore_collections WHERE id=$1", [cid]) : null; if (cid && !cur) throw E.nf("الملف غير موجود");
    const head = await cleanHead(b || {}, cur || {}), chs = b.chapters === undefined && cur ? null : await cleanChapters(b.chapters || []);
    if (head.status === "published" && chs && !chs.length) throw E.bad("أضف فصلاً واحداً على الأقل قبل النشر");
    const at = now(); let added = 0;
    await db.tx(async (t) => {
      if (!cur) {
        cid = id("xc");
        await t.run(`INSERT INTO explore_collections(id,week,kind,status,title,title_en,topic,color,cover,cover_pos,note,note_en,editor,data,created_by,created_at,updated_at,published_at) VALUES($1,$2,'editorial',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$12,$14,$14,$15)`,
          [cid, weekOf().key, head.status, head.title, head.title_en, head.topic, head.color, head.cover, head.cover_pos, head.note, head.note_en, user.id, {}, at, head.status === "published" ? at : null]);
      } else {
        await t.run(`UPDATE explore_collections SET status=$1, title=$2, title_en=$3, topic=$4, color=$5, cover=$6, cover_pos=$7, note=$8, note_en=$9, updated_at=$10, published_at=COALESCE(published_at, $11) WHERE id=$12`,
          [head.status, head.title, head.title_en, head.topic, head.color, head.cover, head.cover_pos, head.note, head.note_en, at, head.status === "published" ? at : null, cid]);
      }
      if (chs) {
        const old = cur ? await t.all("SELECT type, ref FROM explore_collection_chapters WHERE collection_id=$1", [cid]) : [];
        const had = new Set(old.map((r) => r.type + ":" + (r.ref || "")));
        added = chs.filter((c) => c.type === "story" && !had.has("story:" + c.ref)).length;
        await t.run("DELETE FROM explore_collection_chapters WHERE collection_id=$1", [cid]);
        for (const [i, c] of chs.entries()) await t.run("INSERT INTO explore_collection_chapters(collection_id,idx,type,ref,data,added_at) VALUES($1,$2,$3,$4,$5,$6)", [cid, i, c.type, c.ref, c.data, at]);
      }
    });
    if (cur && cur.status === "published" && head.status === "published") await notifyFollowers(cid, added);
    return adminRow(await db.get("SELECT * FROM explore_collections WHERE id=$1", [cid]));
  }

  const r = ctx.router, AU = ctx.requireUser;
  const read = (fn) => AU(async (req) => { if (!rl.hit("explore_read", req.user.id)) throw E.rate(); return fn(req); });
  const staff = (fn) => AU(async (req) => { if (!isStaff(req.user)) throw E.forbid("لفريق التحرير فقط"); return fn(req); });
  r.get("/api/explore/collections", read((req) => rail(req.user)));
  r.get("/api/explore/collections/archive", read((req) => archive(req.user, String((req.query || {}).by || "week"))));
  r.get("/api/explore/collections/:id", read((req) => one(req.user, req.params.id)));
  r.post("/api/explore/collections/:id/read", AU((req) => readAt(req.user, req.params.id, (req.body || {}).page)));
  for (const what of ["follow", "save"]) {
    r.post(`/api/explore/collections/:id/${what}`, AU((req) => toggle(req.user, req.params.id, what, true)));
    r.del(`/api/explore/collections/:id/${what}`, AU((req) => toggle(req.user, req.params.id, what, false)));
  }
  r.get("/api/admin/explore/collections", staff(() => adminList()));
  r.get("/api/admin/explore/collections/:id", staff(async (req) => { const c = await db.get("SELECT * FROM explore_collections WHERE id=$1", [str(req.params.id, 80, { required: true })]); if (!c) throw E.nf("الملف غير موجود"); return adminRow(c); }));
  r.post("/api/admin/explore/collections", staff((req) => save(req.user, null, req.body || {})));
  r.put("/api/admin/explore/collections/:id", staff((req) => save(req.user, String(req.params.id), req.body || {})));
  return { rail, archive, one, toggle, readAt, buildAuto, ensureWeek, save, adminList, weekOf };
};
Object.assign(module.exports, { KEYS, weekOf, weekByKey, picFrom, KINDS, CHAPTERS });
