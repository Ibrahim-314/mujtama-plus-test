/* v2.174 «استكشف — تطبيقات وتجّار + مركز الأمان» (Explore phase 4, mockup A «سوق الثقة»). Migration 098.
 * Explore spotlights Pi apps and verified merchants and links out to them; it is not a listing: no prices of any kind, and the
 * merchant's shop stays in «السوق» («زر المتجر» goes to the seller's page there when they have one, else to the detail page).
 * • GET  /api/explore/trust?cat=all|games|tools|learn|trade|social — the «تطبيقات وتجّار» section: category chips, the app shelf
 *   (duotone tile, «جديد» = listed in the last 45 days / «رائج» = the fastest-growing two, rating, pioneers), the safety banner
 *   (alerts of the last 14 days the member has not read) and the verified merchants (trust %, completed orders, years active).
 * • GET  /api/explore/trust/app/:id, /api/explore/trust/merchant/:id — the detail page: about, photos, «لماذا نثق به» (verified
 *   identity, community reviews, report history, time active — each with its bar), pioneer reviews (blocked / muted members and
 *   hidden reviews are left out), the link out (app) or «زر المتجر» (merchant) and the member's own review.
 *   POST /api/explore/trust/:kind/:id/review {stars, text} — one review per member (edit = overwrite).
 *   Trust % = 35 % identity + 30 % reviews (Bayesian average) + 20 % report history + 15 % time active.
 * • «مركز الأمان»: GET /api/explore/safety (alerts, «درع الرائد», counts) · POST /api/explore/safety/check {q} — «افحص قبل ما تضغط»:
 *   a link or a @username → آمن (ok) / مشبوه (sus) / احتيال معروف (bad) with reasons (server heuristics: lib/linkscan.js — look-
 *   alikes, bait words, shorteners, punycode, risky TLDs… — plus the confirmed scam list and this week's reports) ·
 *   POST /api/explore/safety/shield {item, done} and POST /api/explore/safety/alerts/:id/read («درع الرائد», per member) ·
 *   POST /api/explore/safety/reports — «بلّغ عن احتيال» (type, link / username, note, optional screenshot from /api/media,
 *   hide my name) into the moderation queue.
 * • Staff (admin / moderator, «الإدارة»): GET /api/admin/explore/safety/reports?status=open|confirmed|dismissed and
 *   POST /api/admin/explore/safety/reports/:id {action: confirm|dismiss|reopen} — confirming puts the link / username on the scam
 *   list and tells the reporters (`scam_report_update`, through the notifications service). A hidden name stays hidden here too.
 * Rate limits: explore_read, explore_check, explore_report, explore_collect. */
const { E, str, id, now } = require("../lib/core");
const L = require("../lib/linkscan");
const { picFrom } = require("./explore-collections");

const DAY = 864e5;
const STAFF = ["admin", "moderator"];
const CATS = ["games", "tools", "learn", "trade", "social"];
const TYPES = ["link", "impostor", "doubling", "kyc", "merchant", "other"];
const SHIELD = { offline: 28, noshare: 28, learned: 21, lock: 18 }; // + 5 once the member reported a scam («+٥ لدرع الرائد»)
const SELF = ["offline", "noshare"];
const GLYPHS = ["g-puzzle", "g-note", "g-cap", "g-bag", "g-chat", "g-map"];
const HEX = /^#[0-9a-f]{6}$/i;
const POS = /^\d{1,3}% \d{1,3}%$/;
const MEDIA = /^\/media\/[\w.-]{6,80}$/;
const HANDLE = /^@?[\p{L}\p{N}_.]{2,40}$/u;
/* linkscan codes → the reason codes the client words (Arabic + English) */
const CODE = { known_bad: "listed", shortener: "short", ip_host: "ip", userinfo: "userinfo", punycode: "puny", mixed_script: "mixed", lookalike: "lookalike", brand_bait: "impersonate", risky_tld: "tld", deep_subdomain: "deep", bait_words: "bait", insecure_form: "http", odd_port: "port", mismatch: "mismatch", script: "script", invalid: "invalid" };
const ICON = { listed: "ban", short: "link", ip: "warnq", userinfo: "warnq", puny: "warnq", mixed: "warnq", lookalike: "idcard", impersonate: "idcard", tld: "warnq", deep: "warnq", bait: "lock", http: "lock", port: "warnq", mismatch: "link", script: "ban", invalid: "warnq",
  young: "clock", passphrase: "lock", doubling: "warnq", fakeacct: "idcard", reports: "flag", official: "shieldok", app: "shieldok", merchant: "shieldok", member: "check", banned: "ban", noflags: "shieldok" };
const J = (v, d = {}) => { if (v == null || v === "") return d; if (typeof v === "object") return v; try { return JSON.parse(v); } catch { return d; } };
const r1 = (n) => Math.round(n * 10) / 10;

/** a link or a @username, normalised: { type: "link"|"handle", target, host, raw } (null when it is neither) */
function normalize(q) {
  const s = String(q || "").trim().replace(/[\u200e\u200f\u2066-\u2069]/g, "");
  if (!s || s.length > 300) return null;
  if (HANDLE.test(s) && !/\.[a-z]{2,}$/i.test(s)) return { type: "handle", target: "@" + s.replace(/^@/, "").toLowerCase(), raw: s };
  const p = L.parse(s); if (!p || !p.host || !/\./.test(p.host) && !/^\[/.test(p.host)) return /^(javascript|data|vbscript):/i.test(s) ? { type: "link", target: s.toLowerCase().slice(0, 120), host: "", raw: s, script: true } : null;
  const host = p.host.replace(/^www\./, ""), path = (p.path || "").split(/[?#]/)[0].replace(/\/+$/, "");
  return { type: "link", target: (host + path).slice(0, 200), host, raw: s };
}

module.exports = (ctx) => {
  const { db, rl } = ctx;
  const ph = (a, k = 0) => a.map((_, i) => "$" + (i + 1 + k)).join(",");
  const isStaff = (u) => !!u && STAFF.includes(u.role);
  async function blockedOf(uid) {
    const me = await db.get("SELECT prefs FROM users WHERE id=$1", [uid]); const pr = (me && me.prefs) || {};
    return new Set([...(pr.blocked || []), ...(pr.blockedLinked || []), ...((pr.muted || {}).users || [])]);
  }

  /* ---------- trust ---------- */
  async function tallies(kind, ids) {
    const out = Object.fromEntries(ids.map((i) => [i, { n: 0, sum: 0 }])); if (!ids.length) return out;
    for (const t of await db.all(`SELECT ref, reviews, stars_sum FROM explore_trust_tallies WHERE kind=$1 AND ref IN (${ph(ids, 1)})`, [kind, ...ids])) { out[t.ref].n += Number(t.reviews) || 0; out[t.ref].sum += Number(t.stars_sum) || 0; }
    for (const t of await db.all(`SELECT ref, COUNT(*) n, SUM(stars) s FROM explore_trust_reviews WHERE kind=$1 AND status='shown' AND ref IN (${ph(ids, 1)}) GROUP BY ref`, [kind, ...ids])) { out[t.ref].n += Number(t.n) || 0; out[t.ref].sum += Number(t.s) || 0; }
    return out;
  }
  async function signals(kind, ids) {
    const out = Object.fromEntries(ids.map((i) => [i, {}])); if (!ids.length) return out;
    for (const s of await db.all(`SELECT ref, signal, score, note, note_en FROM explore_trust_signals WHERE kind=$1 AND ref IN (${ph(ids, 1)})`, [kind, ...ids])) out[s.ref][s.signal] = s;
    return out;
  }
  async function reportsOn(kind, ids) {
    const out = Object.fromEntries(ids.map((i) => [i, { confirmed: 0, dismissed: 0, open: 0 }])); if (!ids.length) return out;
    const since = new Date(Date.now() - 365 * DAY).toISOString();
    for (const r of await db.all(`SELECT subject_id, status, COUNT(*) n FROM explore_scam_reports WHERE subject_kind=$1 AND subject_id IN (${ph(ids, 1)}) AND created_at > $${ids.length + 2} GROUP BY subject_id, status`, [kind, ...ids, since])) out[r.subject_id][r.status] = Number(r.n) || 0;
    return out;
  }
  /** the four «لماذا نثق به» rows and the trust % for each subject */
  async function trustOf(kind, rows) {
    const ids = rows.map((r) => r.id);
    const [T, S, R] = await Promise.all([tallies(kind, ids), signals(kind, ids), reportsOn(kind, ids)]);
    const out = {};
    for (const r of rows) {
      const t = T[r.id], s = S[r.id], rp = R[r.id];
      const avg = t.n ? t.sum / t.n : 0;
      const identity = s.identity ? Math.max(0, Math.min(100, Number(s.identity.score) || 0)) : r.verified ? 100 : 0;
      const reviews = Math.round(((avg * t.n + 3 * 5) / (t.n + 5)) / 5 * 100);
      const reports = Math.max(0, 100 - 30 * rp.confirmed - 4 * rp.dismissed - 2 * rp.open);
      const years = r.since ? Math.max(0, (Date.now() - Date.parse(r.since)) / (365.25 * DAY)) : 0;
      const tenure = Math.min(100, Math.round(40 + 10 * Math.floor(years)));
      out[r.id] = { trust: Math.round(0.35 * identity + 0.3 * reviews + 0.2 * reports + 0.15 * tenure), rating: t.n ? r1(avg) : null, reviews: t.n, years: Math.floor(years), months: Math.floor(years * 12),
        why: [{ k: "identity", score: identity, note: s.identity?.note || null, noteEn: s.identity?.note_en || null }, { k: "reviews", score: reviews, rating: t.n ? r1(avg) : null, n: t.n },
          { k: "reports", score: reports, confirmed: rp.confirmed, dismissed: rp.dismissed, open: rp.open }, { k: "tenure", score: tenure, years: Math.floor(years), months: Math.floor(years * 12) }] };
    }
    return out;
  }

  /* ---------- summaries ---------- */
  const photos = (v) => (Array.isArray(J(v, [])) ? J(v, []) : []).map((p) => ({ img: picFrom(p.key || p.src || p), pos: POS.test(p.pos || "") ? p.pos : null, z: Math.max(1, Math.min(3, Number(p.z) || 1)) })).filter((p) => p.img).slice(0, 8);
  async function appRows(where = "", args = []) { return db.all(`SELECT * FROM explore_apps WHERE status='listed'${where} ORDER BY id`, args); }
  async function apps(rows) {
    const tr = await trustOf("app", rows);
    // «رائج»: the two fastest-growing apps this week (at least 5 % new pioneers); «جديد»: listed in the last 45 days
    const isNew = (a) => Date.now() - Date.parse(a.since || a.created_at) < 45 * DAY;
    const hot = new Set(rows.filter((a) => !isNew(a) && a.pioneers > 0 && a.pioneers_week / a.pioneers >= 0.05).sort((a, b) => b.pioneers_week / b.pioneers - a.pioneers_week / a.pioneers).slice(0, 2).map((a) => a.id));
    return rows.map((a) => ({ kind: "app", id: a.id, name: a.name, nameEn: a.name_en || null, cat: a.cat, line: a.line || null, lineEn: a.line_en || null, glyph: GLYPHS.includes(a.glyph) ? a.glyph : "g-puzzle",
      c1: HEX.test(a.c1 || "") ? a.c1 : "#8f55e8", c2: HEX.test(a.c2 || "") ? a.c2 : "#ffd447", verified: !!a.verified, pioneers: Number(a.pioneers) || 0,
      sticker: isNew(a) ? "new" : hot.has(a.id) ? "hot" : null, rating: tr[a.id].rating, reviews: tr[a.id].reviews, trust: tr[a.id].trust }))
      .sort((a, b) => b.trust - a.trust || b.pioneers - a.pioneers || a.id.localeCompare(b.id)); // the most trusted first
  }
  async function storeOf(m) {
    if (!m.user_id) return { href: `#/explore/merchant/${encodeURIComponent(m.id)}`, kind: "detail", handle: null };
    const u = await db.get("SELECT handle, status, avatar FROM users WHERE id=$1", [m.user_id]);
    if (!u || u.status !== "active") return { href: `#/explore/merchant/${encodeURIComponent(m.id)}`, kind: "detail", handle: null };
    const shop = await db.get("SELECT 1 x FROM market_listings WHERE seller_id=$1 AND status='active' LIMIT 1", [m.user_id]).catch(() => null);
    const a = u.avatar, face = !a ? null : typeof a === "string" ? a : a["200"] || a["400"] || a["64"] || null;
    return { ...(shop ? { href: `#/market/seller/${encodeURIComponent(u.handle)}`, kind: "market" } : { href: `#/explore/merchant/${encodeURIComponent(m.id)}`, kind: "detail" }), handle: u.handle, face };
  }
  async function merchants(rows, V) {
    rows = rows.filter((m) => !(m.user_id && V && V.has(m.user_id)));
    const tr = await trustOf("merchant", rows), out = [];
    for (const m of rows) {
      const t = tr[m.id], ord = Number(m.orders) || 0;
      const market = m.user_id ? Number((await db.get("SELECT COUNT(*) n FROM market_orders WHERE seller_id=$1 AND status='completed'", [m.user_id]).catch(() => ({ n: 0 }))).n) || 0 : 0;
      out.push({ kind: "merchant", id: m.id, name: m.name, nameEn: m.name_en || null, owner: m.owner_name || null, ownerEn: m.owner_name_en || null, city: m.city || null, cityEn: m.city_en || null, cat: m.cat, catLabel: m.cat_label || null, catLabelEn: m.cat_label_en || null,
        img: picFrom(m.cover) || { key: "market" }, pos: POS.test(m.cover_pos || "") ? m.cover_pos : null, verified: !!m.verified, trust: t.trust, orders: ord + market, years: t.years, months: t.months, rating: t.rating, reviews: t.reviews, ...(await storeOf(m).then(({ face, ...store }) => ({ store, face }))) });
    }
    return out;
  }

  /* ---------- the section on Explore ---------- */
  async function newAlerts(uid) {
    const since = new Date(Date.now() - 14 * DAY).toISOString();
    return Number((await db.get("SELECT COUNT(*) n FROM explore_scam_alerts a WHERE a.status='published' AND a.created_at > $1 AND NOT EXISTS (SELECT 1 FROM explore_shield s WHERE s.user_id=$2 AND s.item = 'alert:' || a.id)", [since, uid])).n) || 0;
  }
  async function section(user, cat) {
    cat = CATS.includes(cat) ? cat : "all";
    const V = await blockedOf(user.id);
    const where = cat === "all" ? "" : " AND cat=$1", args = cat === "all" ? [] : [cat];
    const A = await apps(await appRows(where, args));
    const M = await merchants(await db.all(`SELECT * FROM explore_merchants WHERE status='listed' AND verified=1${where} ORDER BY updated_at DESC, id`, args), V);
    const total = async (t, w) => Number((await db.get(`SELECT COUNT(*) n FROM ${t} WHERE status='listed'${w}`)).n) || 0;
    return { cat, cats: ["all", ...CATS], apps: A.slice(0, 12), appsTotal: await total("explore_apps", ""), merchants: M.slice(0, 10), merchantsTotal: await total("explore_merchants", " AND verified=1"),
      safety: { newAlerts: await newAlerts(user.id) }, staff: isStaff(user) };
  }

  /* ---------- the detail page ---------- */
  async function reviewsOf(kind, ref, uid, V) {
    const rows = await db.all("SELECT r.user_id, r.stars, r.text, r.created_at, u.name, u.handle, u.avatar, u.color, u.verified, u.badge, u.status FROM explore_trust_reviews r JOIN users u ON u.id=r.user_id WHERE r.kind=$1 AND r.ref=$2 AND r.status='shown' ORDER BY r.created_at DESC LIMIT 40", [kind, ref]);
    const list = rows.filter((r) => r.status === "active" && !V.has(r.user_id)).slice(0, 12).map((r) => ({ user: { id: r.user_id, name: r.name, handle: r.handle, avatar: r.avatar || null, color: r.color || null, verified: !!(r.verified || r.badge) }, stars: Number(r.stars), text: r.text || "", at: r.created_at, mine: r.user_id === uid }));
    const mine = rows.find((r) => r.user_id === uid);
    return { list, mine: mine ? { stars: Number(mine.stars), text: mine.text || "" } : null };
  }
  async function detail(user, kind, ref) {
    ref = str(String(ref || ""), 80, { required: true });
    const V = await blockedOf(user.id);
    const row = await db.get(`SELECT * FROM ${kind === "app" ? "explore_apps" : "explore_merchants"} WHERE id=$1`, [ref]);
    if (!row || (row.status !== "listed" && !isStaff(user)) || (kind === "merchant" && row.user_id && V.has(row.user_id))) throw E.nf(kind === "app" ? "التطبيق غير موجود" : "التاجر غير موجود");
    const base = kind === "app" ? (await apps([row]))[0] : (await merchants([row], new Set()))[0];
    const tr = (await trustOf(kind, [row]))[row.id], rv = await reviewsOf(kind, ref, user.id, V);
    const out = { ...base, about: row.about || null, aboutEn: row.about_en || null, photos: photos(row.photos), why: tr.why, reviewsList: rv.list, myReview: rv.mine };
    if (kind === "app") {
      Object.assign(out, { cover: picFrom(row.cover) || null, developer: row.developer_name || null, developerEn: row.developer_name_en || null, url: /^https:\/\/[^\s"<>]{3,200}$/.test(row.url || "") ? row.url : null });
    } else {
      const u = row.user_id ? await db.get("SELECT id, name, handle, avatar, color, status FROM users WHERE id=$1", [row.user_id]) : null;
      out.member = u && u.status === "active" ? { id: u.id, name: u.name, handle: u.handle, avatar: u.avatar || null } : null;
      out.since = row.since || null;
    }
    return out;
  }
  async function review(user, kind, ref, b) {
    if (!rl.hit("explore_collect", user.id)) throw E.rate();
    const row = await db.get(`SELECT id, ${kind === "merchant" ? "user_id" : "developer"} owner FROM ${kind === "app" ? "explore_apps" : "explore_merchants"} WHERE id=$1 AND status='listed'`, [str(String(ref || ""), 80, { required: true })]);
    if (!row) throw E.nf(kind === "app" ? "التطبيق غير موجود" : "التاجر غير موجود");
    if (row.owner && row.owner === user.id) throw E.forbid("لا يمكنك تقييم ما تملكه");
    const stars = Math.floor(Number((b || {}).stars)); if (!(stars >= 1 && stars <= 5)) throw E.bad("اختر من نجمة إلى خمس");
    const text = str((b || {}).text == null ? null : String(b.text), 400);
    await db.run("INSERT INTO explore_trust_reviews(kind,ref,user_id,stars,text,status,created_at) VALUES($1,$2,$3,$4,$5,'shown',$6) ON CONFLICT (kind,ref,user_id) DO UPDATE SET stars=$4, text=$5, created_at=$6", [kind, row.id, user.id, stars, text, now()]);
    return { ok: true, stars, text };
  }

  /* ---------- «مركز الأمان» ---------- */
  async function alerts(uid) {
    const rows = await db.all("SELECT a.*, (SELECT COUNT(*) FROM explore_shield s WHERE s.user_id=$1 AND s.item='alert:' || a.id) seen FROM explore_scam_alerts a WHERE a.status='published' ORDER BY a.created_at DESC LIMIT 12", [uid]);
    const since = new Date(Date.now() - 7 * DAY).toISOString(), types = {};
    for (const r of await db.all("SELECT type, COUNT(*) n FROM explore_scam_reports WHERE created_at > $1 GROUP BY type", [since])) types[r.type] = Number(r.n) || 0;
    return rows.map((a) => { const d = J(a.tips, {}); return { id: a.id, tag: a.tag, title: a.title, titleEn: a.title_en || null, how: a.how, howEn: a.how_en || null, tips: Array.isArray(d.ar) ? d.ar.slice(0, 4) : [], tipsEn: Array.isArray(d.en) ? d.en.slice(0, 4) : [],
      img: picFrom(a.img), color: HEX.test(a.color || "") ? a.color : "#d0245f", reports: (Number(d.base) || 0) + (types[d.type] || 0), fresh: Date.now() - Date.parse(a.created_at) < 14 * DAY, seen: Number(a.seen) > 0, at: a.created_at }; });
  }
  async function shield(uid) {
    const done = new Set((await db.all("SELECT item FROM explore_shield WHERE user_id=$1", [uid])).map((r) => r.item));
    const learnedN = [...done].filter((x) => x.startsWith("alert:")).length;
    const lock = !!(await db.get("SELECT 1 x FROM passkeys WHERE user_id=$1 LIMIT 1", [uid]).catch(() => null)) || !!(await db.get("SELECT 1 x FROM user_2fa WHERE user_id=$1 AND enabled=1", [uid]).catch(() => null));
    const reported = Number((await db.get("SELECT COUNT(*) n FROM explore_scam_reports WHERE user_id=$1", [uid])).n) > 0;
    const items = [{ id: "offline", done: done.has("offline"), self: true }, { id: "noshare", done: done.has("noshare"), self: true },
      { id: "learned", done: learnedN >= 3, n: Math.min(3, learnedN) }, { id: "lock", done: lock, href: "#/security" }];
    const score = Math.min(100, items.reduce((s, i) => s + (i.done ? SHIELD[i.id] : 0), 0) + (reported ? 5 : 0));
    return { score, done: items.filter((i) => i.done).length, total: items.length, items, reported };
  }
  async function center(user) {
    return { alerts: await alerts(user.id), shield: await shield(user.id), newAlerts: await newAlerts(user.id), types: TYPES };
  }
  async function setShield(user, item, done) {
    if (!rl.hit("explore_collect", user.id)) throw E.rate();
    if (!SELF.includes(item)) throw E.bad("هذه الخطوة تُحسب وحدها");
    if (done) await db.run("INSERT INTO explore_shield(user_id,item,at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [user.id, item, now()]);
    else await db.run("DELETE FROM explore_shield WHERE user_id=$1 AND item=$2", [user.id, item]);
    return shield(user.id);
  }
  async function readAlert(user, aid) {
    if (!rl.hit("explore_collect", user.id)) throw E.rate();
    const a = await db.get("SELECT id FROM explore_scam_alerts WHERE id=$1 AND status='published'", [str(String(aid || ""), 80, { required: true })]); if (!a) throw E.nf("التنبيه غير موجود");
    await db.run("INSERT INTO explore_shield(user_id,item,at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [user.id, "alert:" + a.id, now()]);
    return { ok: true, shield: await shield(user.id), newAlerts: await newAlerts(user.id) };
  }

  /* ---------- «افحص قبل ما تضغط» ---------- */
  let lists = null, listsAt = 0;
  async function getLists() {
    if (lists && Date.now() - listsAt < 60e3) return lists;
    const own = await db.all("SELECT target, type, verdict, reasons FROM explore_scam_list");
    const am = await db.all("SELECT domain, verdict FROM automod_domains").catch(() => []);
    const appHosts = (await db.all("SELECT url FROM explore_apps WHERE status='listed' AND verified=1 AND url IS NOT NULL")).map((a) => { try { return new URL(a.url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; } }).filter(Boolean);
    lists = { own: Object.fromEntries(own.map((r) => [r.target, { ...r, reasons: J(r.reasons, []) }])), bad: [...own.filter((r) => r.type === "link" && r.verdict === "bad" && !r.target.includes("/")).map((r) => r.target), ...am.filter((x) => x.verdict === "bad").map((x) => x.domain)],
      allow: [...am.filter((x) => x.verdict === "ok").map((x) => x.domain)], apps: new Set(appHosts) };
    listsAt = Date.now(); return lists;
  }
  const dropLists = () => { lists = null; };
  const OWN = (Ls, n) => Ls.own[n.target] || (n.type === "link" && (Ls.own[n.host] || Object.values(Ls.own).find((e) => e.type === "link" && !e.target.includes("/") && n.host.endsWith("." + e.target)))) || null;
  async function check(user, q) {
    if (!rl.hit("explore_check", user.id)) throw E.rate();
    const n = normalize(q); if (!n) throw E.bad("الصق رابطاً أو اسم مستخدم");
    const Ls = await getLists(), reasons = [], add = (c, v) => { if (!reasons.some((r) => r.c === c)) reasons.push({ c, i: ICON[c] || "warnq", ...(v != null ? { v } : {}) }); };
    let verdict = "ok", w = 0;
    const listed = OWN(Ls, n); // on the scam list: its own reasons (and this week's reports) tell why — no guessing on top
    if (listed) { for (const r of listed.reasons) add(r.c, r.v); verdict = listed.verdict === "bad" ? "bad" : "sus"; }
    const since = new Date(Date.now() - 7 * DAY).toISOString();
    const keys = n.type === "link" ? [n.target, n.host] : [n.target];
    const reporters = Number((await db.get(`SELECT COUNT(DISTINCT user_id) n FROM explore_scam_reports WHERE target IN (${ph(keys)}) AND status<>'dismissed' AND created_at > $${keys.length + 1}`, [...keys, since])).n) || 0;
    if (n.type === "link" && listed) { /* nothing to add */ } else if (n.type === "link") {
      const official = Object.values(L.BRANDS).flat().some((o) => n.host === o || n.host.endsWith("." + o));
      if (official) { add("official"); }
      else if (Ls.apps.has(n.host)) { add("app"); }
      else {
        const a = n.script ? { codes: ["script"], reasons: [], verdict: "malicious" } : L.analyze({ url: n.raw }, { bad: Ls.bad, allow: Ls.allow });
        a.codes.forEach((c, k) => { if (c === "insecure_form" && !/^http:\/\//i.test(n.raw)) return; const code = CODE[c] || "warnq"; const m = /«([^»]+)»/.exec(a.reasons[k] || ""); add(code, c === "risky_tld" ? n.host.split(".").pop() : m ? m[1] : null); });
        verdict = a.codes.includes("known_bad") ? "bad" : a.verdict === "ok" ? "ok" : "sus";
        w = a.risk;
      }
    } else {
      const h = n.target.slice(1);
      const u = await db.get("SELECT id, status, created_at, verified, badge FROM users WHERE lower(handle)=$1", [h]);
      const m = u ? await db.get("SELECT id FROM explore_merchants WHERE user_id=$1 AND status='listed' AND verified=1", [u.id]) : null;
      if (m && !listed) add("merchant");
      else if (u && (u.status === "banned" || u.status === "suspended")) { add("banned"); if (verdict === "ok") verdict = "sus"; }
      const toks = h.split(/[_.\-0-9]+/), piTok = toks.some((t) => /^(pi|minepi|pinet|pinetwork|pi?network)$/.test(t)) || /^(pi|minepi|pinetwork)(support|team|admin|official|help|kyc|core|staff)/.test(h);
      if (piTok && /(support|team|admin|official|help|kyc|core|mod|staff|verify|دعم)/.test(h)) { add("fakeacct"); if (verdict === "ok") verdict = "sus"; }
      if (/(double|doubl|x2|bonus|gift|airdrop|mainnet|giveaway|ضاعف)/.test(h)) { add("bait"); if (verdict === "ok") verdict = "sus"; }
      if (u && !m && !reasons.length) add("member", Math.max(0, Math.floor((Date.now() - Date.parse(u.created_at)) / (30 * DAY))));
    }
    if (reporters) { add("reports", reporters); if (reporters >= 3 && verdict === "ok") verdict = "sus"; }
    if (!reasons.length) add("noflags");
    return { q: n.raw, target: n.target, type: n.type, verdict, reasons: reasons.slice(0, 6), reporters, risk: w };
  }

  /* ---------- «بلّغ عن احتيال» ---------- */
  async function report(user, b) {
    b = b || {};
    if (!rl.hit("explore_report", user.id)) throw E.rate();
    const type = TYPES.includes(b.type) ? b.type : null; if (!type) throw E.bad("اختر نوع الاحتيال");
    let subj = null;
    if (b.subject && typeof b.subject === "object") {
      const k = b.subject.kind === "app" ? "app" : b.subject.kind === "merchant" ? "merchant" : null;
      const s = k ? await db.get(`SELECT id, name FROM ${k === "app" ? "explore_apps" : "explore_merchants"} WHERE id=$1`, [str(String(b.subject.id || ""), 80, { required: true })]) : null;
      if (!s) throw E.bad("ما نبلّغ عنه غير موجود"); subj = { kind: k, id: s.id, name: s.name };
    }
    const raw = b.target == null || b.target === "" ? null : str(String(b.target), 300);
    const n = raw ? normalize(raw) : null;
    if (raw && !n) throw E.bad("الرابط أو اسم المستخدم غير صالح");
    if (!n && !subj) throw E.bad("أضف الرابط أو اسم المستخدم");
    const shot = b.shot ? String(b.shot) : null; if (shot && !MEDIA.test(shot)) throw E.bad("لقطة الشاشة غير صالحة");
    const note = str(b.note == null ? null : String(b.note), 500);
    const target = n ? n.target : `${subj.kind}:${subj.id}`;
    const dup = await db.get("SELECT id, ref, status FROM explore_scam_reports WHERE user_id=$1 AND target=$2 AND created_at > $3", [user.id, target, new Date(Date.now() - DAY).toISOString()]);
    if (dup) return { id: dup.id, ref: Number(dup.ref), state: dup.status, again: true, shield: await shield(user.id) };
    const rid = id("xr"), ref = 4800 + (Number((await db.get("SELECT COUNT(*) n FROM explore_scam_reports")).n) || 0) + 1;
    await db.run("INSERT INTO explore_scam_reports(id,ref,user_id,type,target,raw,note,shot,anon,subject_kind,subject_id,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'open',$12)",
      [rid, ref, user.id, type, target, raw, note, shot, b.anon ? 1 : 0, subj ? subj.kind : null, subj ? subj.id : null, now()]);
    return { id: rid, ref, state: "open", shield: await shield(user.id) };
  }

  /* ---------- staff queue ---------- */
  async function queue(status) {
    status = ["open", "confirmed", "dismissed"].includes(status) ? status : "open";
    const rows = await db.all("SELECT r.*, u.name, u.handle FROM explore_scam_reports r LEFT JOIN users u ON u.id=r.user_id WHERE r.status=$1 ORDER BY r.created_at DESC LIMIT 100", [status]);
    const same = {}; for (const t of await db.all("SELECT target, COUNT(*) n FROM explore_scam_reports WHERE status<>'dismissed' GROUP BY target")) same[t.target] = Number(t.n) || 0;
    const counts = {}; for (const c of await db.all("SELECT status, COUNT(*) n FROM explore_scam_reports GROUP BY status")) counts[c.status] = Number(c.n) || 0;
    return { filter: status, counts: { open: counts.open || 0, confirmed: counts.confirmed || 0, dismissed: counts.dismissed || 0 },
      items: rows.map((r) => ({ id: r.id, ref: Number(r.ref), type: r.type, target: r.target, raw: r.raw, note: r.note, shot: r.shot, anon: !!r.anon, by: r.anon ? null : { name: r.name, handle: r.handle }, subject: r.subject_kind ? { kind: r.subject_kind, id: r.subject_id } : null, same: same[r.target] || 1, state: r.status, at: r.created_at, handledAt: r.handled_at })) };
  }
  const REASON_OF = { link: [{ c: "impersonate" }], impostor: [{ c: "fakeacct" }], doubling: [{ c: "doubling" }], kyc: [{ c: "passphrase" }], merchant: [], other: [] };
  async function decide(user, rid, action) {
    if (!rl.hit("explore_edit", user.id)) throw E.rate();
    if (!["confirm", "dismiss", "reopen"].includes(action)) throw E.bad("إجراء غير معروف");
    const r = await db.get("SELECT * FROM explore_scam_reports WHERE id=$1", [str(String(rid || ""), 80, { required: true })]); if (!r) throw E.nf("البلاغ غير موجود");
    const status = action === "confirm" ? "confirmed" : action === "dismiss" ? "dismissed" : "open", at = now();
    const ids = action === "confirm" ? (await db.all("SELECT id, user_id, status FROM explore_scam_reports WHERE target=$1 AND status='open'", [r.target])).map((x) => x) : [{ id: r.id, user_id: r.user_id, status: r.status }];
    if (!ids.some((x) => x.id === r.id)) ids.push({ id: r.id, user_id: r.user_id, status: r.status });
    for (const x of ids) await db.run("UPDATE explore_scam_reports SET status=$1, handled_by=$2, handled_at=$3 WHERE id=$4", [status, action === "reopen" ? null : user.id, action === "reopen" ? null : at, x.id]);
    if (action === "confirm" && !r.subject_kind) {
      const isLink = !r.target.startsWith("@"), reasons = [...(REASON_OF[r.type] || [])];
      await db.run("INSERT INTO explore_scam_list(target,type,verdict,reasons,source,added_by,created_at,updated_at) VALUES($1,$2,'bad',$3,'reports',$4,$5,$5) ON CONFLICT (target) DO UPDATE SET verdict='bad', updated_at=$5, added_by=$4",
        [r.target, isLink ? "link" : "handle", reasons, user.id, at]);
      dropLists();
    }
    if (action === "confirm") { const told = new Set(); for (const x of ids) if (!told.has(x.user_id)) { told.add(x.user_id); await ctx.services.notify?.notify(x.user_id, "scam_report_update", { ref: x.id }).catch(() => null); } }
    return { ok: true, id: r.id, state: status, updated: ids.length };
  }

  const r = ctx.router, AU = ctx.requireUser;
  const read = (fn) => AU(async (req) => { if (!rl.hit("explore_read", req.user.id)) throw E.rate(); return fn(req); });
  const staff = (fn) => AU(async (req) => { if (!isStaff(req.user)) throw E.forbid("لفريق الأمان فقط"); return fn(req); });
  r.get("/api/explore/trust", read((req) => section(req.user, String((req.query || {}).cat || "all"))));
  for (const k of ["app", "merchant"]) {
    r.get(`/api/explore/trust/${k}/:id`, read((req) => detail(req.user, k, req.params.id)));
    r.post(`/api/explore/trust/${k}/:id/review`, AU((req) => review(req.user, k, req.params.id, req.body)));
  }
  r.get("/api/explore/safety", read((req) => center(req.user)));
  r.post("/api/explore/safety/check", AU((req) => check(req.user, (req.body || {}).q)));
  r.post("/api/explore/safety/shield", AU((req) => setShield(req.user, String((req.body || {}).item || ""), !!(req.body || {}).done)));
  r.post("/api/explore/safety/alerts/:id/read", AU((req) => readAlert(req.user, req.params.id)));
  r.post("/api/explore/safety/reports", AU((req) => report(req.user, req.body)));
  r.get("/api/admin/explore/safety/reports", staff((req) => queue(String((req.query || {}).status || "open"))));
  r.post("/api/admin/explore/safety/reports/:id", staff((req) => decide(req.user, req.params.id, String((req.body || {}).action || ""))));
  return { section, detail, center, check, report, queue, decide, shield, normalize, dropLists };
};
Object.assign(module.exports, { normalize, CATS, TYPES, SHIELD });
