/* v2.232.0 «الرئيسية ٣ — المحتوى» (approved mockup home3): Home is the hub only. Order: search · welcome (shorter, time of day, MJT
 * only when the account already has it, the whole card opens the profile) · 4 shortcuts · «أكمل من حيث توقفت» (real course
 * progress, synced drafts, pages visited from «المزيد»; hidden when there is nothing) · «من مجتمعك» (2 newest real posts →
 * Communities › «المنشورات») · 6 centres as a compact 3×2 grid (descriptions in the «الكل» sheet) · «فرص مختارة لك» (newest real
 * jobs / freelance / teams with a type tag; hidden when there are none) · «فاتك اليوم» (discovery-ui.js paints it into #hb-dig).
 * The posts feed and its editor MOVED to Communities › «المنشورات» (app.js); nothing was removed: «يستحق اهتمامك», suggested
 * communities, studio, learning and AI stay in «تخصيص صفحتي الرئيسية», hidden by default.
 * v2.155.0 «الرئيسية المتكاملة» (phase 1a) — lazy chunk `homehub` (homehub-ui.js + homehub.css), loaded right after sign-in.
 * Layout (order + hidden) is saved in the existing prefs store (namespace `home`, key `layout`: PUT /api/prefs), cached in
 * localStorage for the first paint; no new table. Layouts saved before v2.232 (no `v: 3`) start from the new default once.
 * Each section loads its own data (local DB for posts/communities; API for MJT, drafts, jobs, teams, studio, courses, only when
 * the section is near the screen), cached in memory with a TTL. A soft re-render re-inserts the same hub node: no refetch, no
 * redraw. Creates no data, shows no sample numbers. */
(function HomeHub() {
  if (window.MPHub || typeof HomeHooks === "undefined") return;
  const api = (m, p, b) => Remote.api(m, p, b);
  const online = () => typeof Remote !== "undefined" && !!Remote.on;
  const ic = (n, c = "sm") => (window.UI && UI.icon ? UI.icon(n, c) : "");
  const h = (s) => esc(String(s == null ? "" : s));
  const enc = encodeURIComponent;
  const rel = (iso) => (typeof relTime === "function" && iso ? relTime(iso) : "");
  const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

  /* ---------- layout (order + hidden) ---------- */
  const SECTIONS = { quick: "اختصاراتك", continue: "أكمل من حيث توقفت", community: "من مجتمعك", centers: "مراكز مجتمع بلس", opps: "فرص مختارة لك", attention: "يستحق اهتمامك", communities: "اكتشف مجتمعات تهمك", studio: "استوديو المنشئ", learn: "تعلّم وطوّر مهاراتك", ai: "مساعدك الذكي" };
  const DEF = { v: 3, order: ["quick", "continue", "community", "centers", "opps", "attention", "communities", "studio", "learn", "ai"], hidden: ["attention", "communities", "studio", "learn", "ai"] };
  const clean = (l) => {
    if (!l || l.v !== 3) l = DEF; /* v2.232: a layout saved for the old Home (feed below the hub) starts from the approved order once */
    const keys = Object.keys(SECTIONS), order = (Array.isArray(l.order) ? l.order : []).filter((k, i, a) => keys.includes(k) && a.indexOf(k) === i);
    for (const k of DEF.order) if (!order.includes(k)) order.splice(Math.min(DEF.order.indexOf(k), order.length), 0, k); /* a section added later lands at its default place */
    const hidden = Array.isArray(l.hidden) ? l.hidden.filter((k) => keys.includes(k)) : DEF.hidden.slice();
    return { v: 3, order, hidden };
  };
  let layout = null, prefsAt = 0;
  const myLayout = () => { if (!layout) { const c = ls.get("mp_home_layout"); layout = clean(c && c.me === DB.me ? c.l : DEF); } return layout; };
  const visible = () => myLayout().order.filter((k) => !myLayout().hidden.includes(k));
  const on = (k) => visible().includes(k);
  async function pullPrefs(force) {
    if (!online() || (!force && Date.now() - prefsAt < 10 * 60e3)) return;
    prefsAt = Date.now();
    try {
      const r = await api("GET", "/api/prefs?ns=home"), l = r && r.prefs && r.prefs.home && r.prefs.home.layout;
      const next = clean(l || DEF);
      if (JSON.stringify(next) !== JSON.stringify(myLayout())) { layout = next; ls.set("mp_home_layout", { me: DB.me, l: next }); remount(); }
    } catch { prefsAt = 0; }
  }
  async function saveLayout(next) {
    layout = clean(next); ls.set("mp_home_layout", { me: DB.me, l: layout }); remount(true);
    if (!online()) return true;
    try { await api("PUT", "/api/prefs", { ns: "home", values: { layout } }); prefsAt = Date.now(); return true; } catch { toast("حُفظ على هذا الجهاز، وتعذّرت مزامنته الآن"); return false; }
  }

  /* ---------- per-section data, cached (TTL), fetched only when needed ---------- */
  const C = {};
  const TTL = 5 * 60e3;
  function want(key, url, ttl = TTL) {
    const c = C[key] ||= { st: "idle" };
    if (!online()) { if (c.st === "idle") { c.st = "off"; setTimeout(() => paintSection(owner(key)), 0); } return; }
    if (c.st === "loading" || (c.at && Date.now() - c.at < ttl && c.st !== "error")) return;
    if (c.st !== "ok") c.st = "loading";
    api("GET", url).then((d) => { C[key] = { st: "ok", d, at: Date.now() }; }, (e) => { C[key] = { st: e && e.status === 404 ? "none" : "error", at: Date.now() }; }).then(() => owners(key).forEach(paintSection));
  }
  /* the sections one request feeds (courses feed both «أكمل من حيث توقفت» and the optional learning card) */
  const owners = (key) => (key === "mjt" ? ["welcome"] : key.startsWith("opps:") ? ["opps"] : key === "drafts" ? ["continue"] : key === "learn" ? ["learn", "continue"] : [key]);
  const owner = (key) => owners(key)[0];

  /* ---------- «يستحق اهتمامك»: picked once, kept stable, never repeated in the feed ---------- */
  let picks = null, picksAt = 0, picksMe = null;
  function pickPosts() {
    if (picks && picksMe === DB.me && (window.__softRender || Date.now() - picksAt < 10 * 60e3)) return picks;
    const since = Date.now() - 7 * 864e5, me = DB.me;
    const pool = S.visiblePosts().filter((p) => p.author !== me && p.type !== "story" && !p.locked && !p.paid && !p.lock && /* v2.156.1: paid posts stay in the feed, where their lock card renders */ (!p.community || S.community(p.community)?.type === "public" || S.membership(p.community)) && new Date(p.createdAt) > since && !DB.muted.posts.includes(p.id) && !DB.muted.users.includes(p.author) && !DB.muted.topics.includes(p.topic))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 200);
    const scored = pool.map((p) => {
      const rx = S.reactionsOf(p.id).length, cm = S.commentsOf(p.id).length, ageH = (Date.now() - new Date(p.createdAt)) / 3600e3;
      const interest = DB.interests.includes(p.topic) ? 3 : 0, follow = S.follows(me, p.author) ? 2.5 : 0, eng = Math.log2(1 + rx + 2 * cm), fresh = 4 / (1 + ageH / 12);
      const quality = (p.type === "article" ? 1 : 0) + ((p.text || "").length > 80 ? 0.5 : 0);
      return { p, s: interest + follow + eng + fresh + quality, rx, cm, why: follow ? "ممن تتابع" : interest ? "من اهتماماتك" : eng >= 2 ? "يتفاعل معه المجتمع" : "" };
    }).filter((x) => x.rx + x.cm > 0 || x.why).sort((a, b) => b.s - a.s);
    const out = [];
    for (const x of scored) { if (out.length >= 2) break; if (!out.some((o) => o.p.author === x.p.author)) out.push(x); }
    /* one discovery pick outside the member's interests and circle, so recommendations do not only echo past activity */
    const disc = scored.find((x) => !out.includes(x) && !DB.interests.includes(x.p.topic) && !S.follows(me, x.p.author) && x.rx + x.cm > 0 && !out.some((o) => o.p.author === x.p.author));
    if (disc) out.push({ ...disc, why: "اكتشف شيئًا جديدًا" });
    picks = out; picksAt = Date.now(); picksMe = DB.me;
    return picks;
  }
  /* v2.232: the feed lives in Communities now, so «يستحق اهتمامك» (optional on Home) no longer hides its picks from it */

  /* ---------- «من مجتمعك»: the 2 newest real posts (my communities and people I follow first), stable between soft re-renders ---------- */
  let late = null, lateAt = 0, lateMe = null;
  function latestPosts() {
    if (late && lateMe === DB.me && (window.__softRender || Date.now() - lateAt < 2 * 60e3)) return late;
    const me = DB.me, ok = (p) => p.status !== "deleted" && (!p.status || p.status === "published") && p.type !== "story" && !p.locked && !p.paid && !p.lock && (!p.community || S.community(p.community)?.type === "public" || S.membership(p.community)) && !DB.muted.posts.includes(p.id) && !DB.muted.users.includes(p.author) && !DB.blocked.includes(p.author) && !DB.muted.topics.includes(p.topic);
    const pool = S.visiblePosts().filter((p) => p.author !== me && ok(p)).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const near = pool.filter((p) => (p.community && S.membership(p.community)) || S.follows(me, p.author));
    late = [...near, ...pool.filter((p) => !near.includes(p))].slice(0, 2); lateAt = Date.now(); lateMe = me;
    return late;
  }
  /* ---------- section renderers (each returns one <section>) ---------- */
  const sh = (title, href, more) => `<div class="hb-sh"><h2>${h(title)}</h2>${href ? `<a class="hb-more" href="${href}"><span>${h(more || "عرض الكل")}</span><i class="hb-chev" aria-hidden="true"></i></a>` : ""}</div>`;
  const avData = (u) => /* no link inside a card link; the colour is painted after insertion (no inline style in source) */ av(u, "sm").replace(/^<a [^>]*?style="background:([^"]*)"[^>]*>/, '<span class="av sm" aria-hidden="true" data-bg="$1">').replace(/<\/a>$/, "</span>");
  const state = (c, empty) => !c || c.st === "idle" || c.st === "loading" ? `<div class="hb-load hb-list" aria-busy="true"><span class="hb-sr">جارٍ التحميل…</span>${'<span class="hb-k" aria-hidden="true"><i class="hb-kb hb-k1"></i><i class="hb-kb hb-k2"></i></span>'.repeat(3)}</div>`
    : c.st === "off" ? `<p class="hb-note">يظهر هذا القسم عند الاتصال بالإنترنت.</p>`
    : c.st === "error" ? `<p class="hb-note">تعذّر تحميل هذا القسم. <button type="button" class="hb-link" data-hb="retry">إعادة المحاولة</button></p>` : `<p class="hb-note">${h(empty)}</p>`;
  const greet = () => { const hr = new Date().getHours(); return hr >= 4 && hr < 12 ? "صباح الخير،" : hr >= 12 && hr < 17 ? "نهارك سعيد،" : "مساء الخير،"; };
  const num = (v) => v;
  const tag = (t) => `<span class="hb-tag">${h(t)}</span>`;
  const skelRow = (n) => `<div class="hb-load hb-row" aria-busy="true"><span class="hb-sr">جارٍ التحميل…</span>${'<span class="hb-k hb-kc" aria-hidden="true"><i class="hb-kb hb-k1"></i><i class="hb-kb hb-k2"></i></span>'.repeat(n)}</div>`;
  const CENTERS = [
    ["#/communities", "المجتمع والتواصل", "users", "مساحة للنقاش والتعارف والمشاركة"],
    ["#/aihub", "الذكاء والإنتاج", "sparkle", "أدوات تساعدك على التفكير والإنتاج"],
    ["#/jobs", "الأعمال والخدمات", "brief", "وظائف وخدمات وعقود ومشاريع"],
    ["#/market", "السوق التجاري", "coin", "منتجات ومتاجر وفرص تجارية"],
    ["#/cv", "المسار المهني", "user", "ملفك المهني وخبراتك ومهاراتك"],
    ["#/courses", "التعلم والتطوير", "book", "معرفة ودورات تساعدك على النمو"]
  ];

  /* «أكمل من حيث توقفت»: only what the member really left open — a course with a next lesson, synced drafts, and the «المزيد»
   * pages they opened lately (menu-ui.js keeps that list on this device). Nothing → the section is not shown. */
  function contItems() {
    const out = [], L = C.learn, D = C.drafts;
    if (L && L.st === "ok") for (const x of (L.d.learning || []).filter((x) => x.resume && !x.completed).slice(0, 2)) {
      const pct = Math.max(0, Math.min(100, Math.round(Number(x.progress) || 0)));
      out.push(`<a class="hb-ct" href="#/course/${enc(x.id)}/learn/${enc(x.resume.id)}"><span class="hb-ct-i">${ic("book")}</span><span class="hb-ct-t"><b data-noi18n dir="auto">${h(x.title)}</b><small><span>تابع الدرس</span> <bdi data-noi18n dir="auto">${h(x.resume.title)}</bdi></small>${pct ? `<span class="hb-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="التقدّم"><i data-w="${pct}"></i></span>` : ""}</span></a>`);
    }
    if (D && D.st === "ok") for (const d of (D.d.drafts || []).filter((d) => d && d.data && d.device !== "schedule").slice(0, 2)) {
      const t = (d.data.title || String(d.data.markdown || d.data.text || "").replace(/[#*_>`-]/g, " ").replace(/\s+/g, " ").trim()).slice(0, 70);
      out.push(`<button type="button" class="hb-ct" data-hb="draft" data-id="${h(d.id)}"><span class="hb-ct-i">${ic("pen")}</span><span class="hb-ct-t"><b${t ? ' data-noi18n dir="auto"' : ""}>${h(t || "مسودة بلا عنوان")}</b><small><span>مسودة</span> · <span>${h(rel(d.updatedAt))}</span></small></span></button>`);
    }
    const find = window.MPMenu && MPMenu.find;
    if (find) for (const hs of (ls.get("mp.menu.recent") || []).filter((x) => typeof x === "string").slice(0, 3)) {
      const it = find(hs); if (!it || (it.staff && !DB.isAdmin)) continue;
      out.push(`<a class="hb-ct" href="${h(it.h)}"><span class="hb-ct-i">${ic(it.i || "clock")}</span><span class="hb-ct-t"><b>${h(it.t)}</b><small>زرتها مؤخراً</small></span></a>`);
    }
    return out;
  }
  const contWaiting = () => online() && ["learn", "drafts"].some((k) => !C[k] || C[k].st === "idle" || C[k].st === "loading");

  const R = {
    welcome() {
      const me = S.me(), m = C.mjt;
      const coin = m && m.st === "ok" && m.d && m.d.balance && !m.d.frozen ? `<a class="hb-coin" href="#/mjt"><small>MJT</small><b data-noi18n dir="ltr">${h(m.d.balance.mjt)}</b><span class="hb-sr">رصيد مجتمع كوين</span></a>` : "";
      return `<section class="hb-hero hb-hero3" id="hb-s-welcome" aria-label="الترحيب">
        <a class="hb-hero-link" href="#/me"><span class="hb-sr">ملفي الشخصي</span></a>
        <span class="hb-hero-av" aria-hidden="true">${avData(me)}</span>
        <div class="hb-hero-copy">
          <p class="hb-hero-g"><span>${greet()}</span><b data-noi18n>${h(me.name)}</b></p>
          <p class="hb-hero-s">أفكارك وعملك وتطورك… تبدأ من هنا.</p>
        </div>${coin}
      </section>`;
    },
    quick() {
      const Q = [
        ["#/home", "أنشئ", "pen", "compose"],
        ["#/studio", "أنتج", "clapper"],
        ["#/jobs", "اعمل", "brief"],
        ["#/explore", "اكتشف", "search"]
      ];
      return `<section class="hb-sec hb-quick" id="hb-s-quick" aria-label="اختصاراتك">
        <div class="hb-action-grid hb-q4">${Q.map(([href, title, icon, act]) => `<a class="hb-action" href="${href}"${act ? ` data-hb="${act}" role="button"` : ""}>
          <span class="hb-action-icon">${ic(icon)}</span><b>${title}</b></a>`).join("")}</div>
      </section>`;
    },
    continue() {
      const items = contItems();
      if (!items.length) return `<section class="hb-sec" id="hb-s-continue" data-lazy="continue" hidden aria-hidden="true"${contWaiting() ? ' aria-busy="true"' : ""}></section>`;
      return `<section class="hb-sec" id="hb-s-continue" data-lazy="continue" aria-labelledby="hb-ct-h">${sh("أكمل من حيث توقفت", null).replace("<h2>", '<h2 id="hb-ct-h">')}<div class="hb-row hb-ctr">${items.join("")}</div></section>`;
    },
    community() {
      const list = latestPosts();
      const card = (p) => { const u = S.user(p.author); if (!u) return ""; const t = (p.title || p.text || "").replace(/\s+/g, " ").trim(), c = p.community && S.community(p.community);
        return `<a class="hb-pc hb-pc3" href="#/post/${enc(p.id)}"><span class="hb-pa">${avData(u)}<span><b data-noi18n>${h(u.name)}</b><small>${c ? `<bdi data-noi18n>${h(c.name)}</bdi> · ` : ""}${h(rel(p.createdAt))}</small></span></span><p class="hb-pt" data-noi18n dir="auto">${h(t.slice(0, 160))}${t.length > 160 ? "…" : ""}</p>
          <span class="hb-pm"><span class="hb-n">${ic("heart", "xs")}<b>${S.reactionsOf(p.id).length}</b><span class="hb-sr">إعجاب</span></span><span class="hb-n">${ic("comment", "xs")}<b>${S.commentsOf(p.id).length}</b><span class="hb-sr">تعليق</span></span></span></a>`; };
      return `<section class="hb-sec" id="hb-s-community">${sh("من مجتمعك", "#/communities/posts", "عرض الكل")}${list.length ? `<div class="hb-plist">${list.map(card).join("")}</div>` : `<p class="hb-note">لا منشورات جديدة بعد. <a href="#/communities/posts">افتح المنشورات وشارك أول منشور</a></p>`}</section>`;
    },
    centers() {
      return `<section class="hb-sec hb-centers-section" id="hb-s-centers"><div class="hb-sh"><h2>المراكز</h2><button type="button" class="hb-more" data-hb="centers" aria-haspopup="dialog"><span>الكل</span><i class="hb-chev" aria-hidden="true"></i></button></div><div class="hb-centers hb-c6">${CENTERS.map(([href, title, icon], i) => `<a class="hb-center" href="${href}" data-center="${i + 1}"><span class="hb-center-i">${ic(icon)}</span><b>${title}</b></a>`).join("")}</div></section>`;
    },
    attention() {
      const list = pickPosts();
      const card = ({ p, rx, cm, why }) => { const u = S.user(p.author); if (!u) return ""; const t = (p.title || p.text || "").replace(/\s+/g, " ").trim();
        return `<a class="hb-pc" href="#/post/${enc(p.id)}"><span class="hb-pa">${avData(u)}<span><b data-noi18n>${h(u.name)}</b><small>${h(rel(p.createdAt))}</small></span></span><p class="hb-pt" data-noi18n dir="auto">${h(t.slice(0, 140))}${t.length > 140 ? "…" : ""}</p>
          <span class="hb-pm"><span class="hb-n">${ic("heart", "xs")}<b>${rx}</b></span><span class="hb-n">${ic("comment", "xs")}<b>${cm}</b></span>${why ? `<span class="hb-why">${h(why)}</span>` : ""}</span></a>`; };
      return `<section class="hb-sec" id="hb-s-attention">${sh("يستحق اهتمامك", "#/explore", "المزيد")}${list.length ? `<div class="hb-row">${list.map(card).join("")}</div>` : `<p class="hb-note">لا يوجد ما نرشحه الآن. تابع أشخاصًا واختر اهتماماتك ليصبح هذا القسم أذكى.</p>`}</section>`;
    },
    communities() {
      const list = DB.communities.filter((c) => c.type === "public" && !S.membership(c.id)).map((c) => ({ c, n: S.members(c.id).length, s: (DB.interests.includes(c.topic) ? 5 : 0) + Math.log2(1 + S.members(c.id).length) })).sort((a, b) => b.s - a.s).slice(0, 6);
      const card = ({ c, n }) => `<a class="hb-cc" href="#/c/${enc(c.id)}"><span class="hb-ci" data-bg="${h(c.color || "")}">${ic("users")}</span><b data-noi18n>${h(c.name)}</b>${c.desc ? `<small class="hb-cd" data-noi18n dir="auto">${h(c.desc)}</small>` : ""}${n ? `<small class="hb-cm">${n} عضو</small>` : ""}<span class="hb-go">زيارة</span></a>`;
      return `<section class="hb-sec" id="hb-s-communities">${sh("اكتشف مجتمعات تهمك", "#/communities")}${list.length ? `<div class="hb-row">${list.map(card).join("")}</div>` : `<p class="hb-note">انضممت إلى كل المجتمعات المقترحة لك. <a href="#/communities">تصفّح المجتمعات</a></p>`}</section>`;
    },
    opps() {
      const J = C["opps:jobs"], T = C["opps:teams"], done = (c) => c && ["ok", "none", "error", "off"].includes(c.st);
      const items = [];
      if (J && J.st === "ok") for (const j of (J.d.jobs || []).slice(0, 6)) items.push({ at: Date.parse(j.publishedAt || j.createdAt || 0) || 0, html: `<a class="hb-op" href="#/job/${enc(j.id)}">${tag(j.kind?.label || "وظيفة")}<b data-noi18n dir="auto">${h(j.title)}</b><small>${j.mode?.label ? `<span>${h(j.mode.label)}</span> · ` : ""}<span>${h(rel(j.publishedAt))}</span></small></a>` });
      if (T && T.st === "ok") for (const t of (T.d.teams || []).slice(0, 3)) items.push({ at: Date.parse(t.createdAt || t.updatedAt || 0) || 0, html: `<a class="hb-op" href="#/team/${enc(t.id)}">${tag("مشروع وفريق")}<b data-noi18n dir="auto">${h(t.name)}</b><small>${t.kind?.label ? `<span>${h(t.kind.label)}</span>` : ""}${t.members ? `${t.kind?.label ? " · " : ""}<span>${num(t.members)} عضو</span>` : ""}</small></a>` });
      items.sort((a, b) => b.at - a.at);
      let body;
      if (items.length) body = `<div class="hb-row hb-opr">${items.slice(0, 8).map((x) => x.html).join("")}</div>`;
      else if (!done(J) || !done(T)) body = J?.st === "off" ? `<p class="hb-note">يظهر هذا القسم عند الاتصال بالإنترنت.</p>` : skelRow(2);
      else if (J.st === "error" && T.st === "error") body = state(J, "");
      else return `<section class="hb-sec" id="hb-s-opps" data-lazy="opps" hidden aria-hidden="true"></section>`; /* nothing published: no empty box on Home */
      return `<section class="hb-sec" id="hb-s-opps" data-lazy="opps">${sh("فرص مختارة لك", "#/jobs", "المزيد")}${body}</section>`;
    },
    studio() {
      const c = C.studio, mine = DB.posts.filter((p) => p.author === DB.me && p.status === "published").length;
      const t = c && c.st === "ok" && c.d && c.d.totals;
      const stats = `<div class="hb-stats"><span><b>${mine}</b><small>منشور</small></span>${t ? `<span><b>${t.views}</b><small>مشاهدة (٢٨ يومًا)</small></span><span><b>${t.engagement}</b><small>تفاعل (٢٨ يومًا)</small></span>` : ""}</div>`;
      return `<section class="hb-sec hb-card" id="hb-s-studio" data-lazy="studio">${sh("استوديو المنشئ")}<p class="hb-sub">أدواتك لصناعة المحتوى وإدارة إبداعك.</p>${stats}<a class="btn" href="#/studio">افتح الاستوديو</a></section>`;
    },
    learn() {
      const c = C.learn; let body = "";
      if (c && c.st === "ok") {
        const go = (c.d.learning || []).find((x) => x.resume);
        const list = (c.d.courses || []).filter((x) => !go || x.id !== go.id).slice(0, 2);
        body = (go ? `<a class="hb-resume" href="#/course/${enc(go.id)}/learn/${enc(go.resume.id)}"><span class="hb-qi">${ic("book")}</span><span><small>تابع التعلّم</small><b data-noi18n dir="auto">${h(go.title)}</b><small data-noi18n dir="auto">${h(go.resume.title)}</small></span></a>` : "") +
          (list.length ? `<ul class="hb-list">${list.map((x) => `<li><a href="#/course/${enc(x.id)}"><b data-noi18n dir="auto">${h(x.title)}</b><small>${x.lessons ? `<span>${num(x.lessons)} درس</span>` : ""}${x.group ? ` · <bdi data-noi18n>${h(x.group.name)}</bdi>` : ""}</small></a></li>`).join("")}</ul>` : go ? "" : state({ st: "empty" }, "لا توجد دورات منشورة بعد."));
      } else body = state(c, "");
      return `<section class="hb-sec hb-card" id="hb-s-learn" data-lazy="learn">${sh("تعلّم وطوّر مهاراتك", "#/courses", "كل الدورات")}${body}<div class="hb-acts"><a class="btn ghost" href="#/courses">استكشف الدورات</a><a class="btn ghost" href="#/knowledge">المكتبة المعرفية</a></div></section>`;
    },
    ai() {
      return `<section class="hb-sec hb-card" id="hb-s-ai">${sh("مساعدك الذكي في مجتمع بلس")}<p class="hb-sub">ساعدني في التعلّم والكتابة والعمل وتطوير أفكاري.</p><div class="hb-acts"><a class="btn" href="#/aihub">${ic("sparkle")} مركز الذكاء</a><button type="button" class="btn ghost" data-hb="aiwrite">ساعدني في الكتابة</button></div></section>`;
    }
  };
  const LAZY = { opps: () => { want("opps:jobs", "/api/jobs"); want("opps:teams", "/api/teams/directory"); }, continue: () => { want("learn", "/api/courses"); want("drafts", "/api/drafts", 60e3); }, studio: () => want("studio", "/api/studio/overview?days=28"), learn: () => want("learn", "/api/courses") };

  /* ---------- mount ---------- */
  let hubEl = null, hubSig = "", io = null;
  const isHome = () => (location.hash.replace(/^#\/?/, "").split(/[/?]/)[0] || "home") === "home";
  const sig = () => JSON.stringify([DB.me, myLayout(), (window.MPI18n && MPI18n.current && MPI18n.current()) || "ar", on("attention") ? pickPosts().map((x) => x.p.id) : 0, on("community") ? latestPosts().map((p) => p.id) : 0, Object.entries(C).map(([k, v]) => k + v.st + (v.at || 0)), DB.communities.length, DB.memberships.length, !!window.MPMenu, localStorage.getItem("mp.menu.recent")]);
  function build() {
    const el = document.createElement("div");
    el.id = "hub"; el.className = "hub"; el.dataset.me = DB.me;
    el.innerHTML = `<div class="hb-top"><form class="hb-search" role="search" action="#/search"><input type="search" name="q" enterkeyhint="search" autocomplete="off" placeholder="ابحث في مجتمع بلس..." aria-label="ابحث في مجتمع بلس"><button type="submit" class="hb-sb" aria-label="بحث">${ic("search")}</button></form></div>
      ${R.welcome()}${visible().map((k) => { try { return R[k](); } catch (e) { console.warn("hub " + k, e); return ""; } }).join("")}
      <section class="hb-sec hb-dig" id="hb-dig" aria-labelledby="d-dig-h" hidden></section>
      <button type="button" class="hb-cust" data-hb="customize">${ic("list")}<span>تخصيص صفحتي الرئيسية</span></button>`;
    paintBg(el); paintBars(el); bind(el);
    return el;
  }
  const tr = (el) => { try { if (window.MPI18n && MPI18n.current() !== "ar") MPI18n.apply(el); } catch { /* i18n is optional */ } }; /* a repainted section is never shown in Arabic first */
  const paintBg = (root) => root.querySelectorAll("[data-bg]").forEach((n) => { if (n.dataset.bg) n.style.background = n.dataset.bg; });
  const paintBars = (root) => root.querySelectorAll(".hb-bar > i[data-w]").forEach((n) => { n.style.inlineSize = n.dataset.w + "%"; }); /* course progress, no inline style in source */
  /* «فاتك اليوم» (discovery-ui.js) keeps its node across section repaints and layout changes */
  const keepDig = (from, to) => { const d = from && from.querySelector("#hb-dig"); const slot = to.querySelector("#hb-dig"); if (d && slot && d !== slot) slot.replaceWith(d); };
  function paintSection(k) {
    if (!hubEl || !hubEl.isConnected) return;
    const cur = hubEl.querySelector("#hb-s-" + k); if (!cur || !R[k]) return;
    const t = document.createElement("div"); t.innerHTML = R[k](); const n = t.firstElementChild; if (!n) return;
    /* keep a horizontal row where the member scrolled it */
    const row = cur.querySelector(".hb-row"), x = row ? row.scrollLeft : 0;
    cur.replaceWith(n); paintBg(n); paintBars(n); tr(n); const r2 = n.querySelector(".hb-row"); if (r2) r2.scrollLeft = x;
    observe(n); hubSig = sig();
  }
  function observe(root) {
    if (!("IntersectionObserver" in window)) { root.querySelectorAll("[data-lazy]").forEach((s) => LAZY[s.dataset.lazy]?.()); return; }
    io ||= new IntersectionObserver((en) => en.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); LAZY[e.target.dataset.lazy]?.(); } }), { rootMargin: "400px 0px" });
    (root.matches?.("[data-lazy]") ? [root] : root.querySelectorAll("[data-lazy]")).forEach((s) => io.observe(s));
  }
  /* v2.232: old feed links (#/home/<tab>, #/home?feed=<tab>; #/feed is in community-ui.js) open the feed in Communities */
  window.MPFeedLink = (m) => { if (m && /^[\w:.-]{2,60}$/.test(m) && m !== "feed") { feedMode = m; feedLimit = 10; } location.replace("#/communities/posts"); };
  function mount() {
    if (!isHome() || !DB.me || !DB.onboarded || typeof view === "undefined") return;
    { const s = location.hash.split("?"), a = s[0].split("/")[2], q = /(?:^|&)feed=([\w:.-]+)/.exec(s[1] || ""); if (a || q) return MPFeedLink(a || q[1]); }
    const wrap = view.querySelector(".wrap.hb-home"); if (!wrap) return;
    const soft = !!window.__softRender, s = sig();
    let node = hubEl && hubEl.dataset.me === DB.me && hubSig === s ? hubEl : null;
    if (!node) { node = build(); keepDig(hubEl, node); hubSig = s; }
    const slot = wrap.querySelector("#hub-slot");
    if (slot) slot.replaceWith(node); else if (node.parentNode !== wrap) wrap.append(node);
    view.querySelectorAll(".hub").forEach((x) => { if (x !== node) x.remove(); });
    hubEl = node; observe(node); window.MPDigestHome?.(); window.MPCh?.(); /* first-week challenges (identity-ui.js) under the shortcuts */
    if (on("continue")) { LAZY.continue(); if (!window.MPMenu && window.MPChunks) MPChunks.load("menu").then(() => paintSection("continue"), () => { }); } /* hidden until it has something, so no IntersectionObserver */
    if (!soft) { if (online()) want("mjt", "/api/mjt/me"); pullPrefs(); }
    requestAnimationFrame(() => { if (node.isConnected) try { localStorage.setItem("mp_hub_h", String(Math.round(node.offsetHeight))); } catch { /* */ } });
  }
  /* v2.185: the feed tabs are a labelled toggle group (aria-pressed), sticky under the bar; .hb-stuck draws their glass edge only
   * once they stick (one passive scroll listener, read in a frame — no layout work while the page scrolls otherwise).
   * v2.232: the feed (and its tabs) moved to Communities › «المنشورات». */
  let tick = 0;
  const stuck = () => { tick = 0; const t = window.MPFeedOn?.() && view.querySelector(".wrap > .tabs"); if (!t) return; const top = parseFloat(getComputedStyle(t).top) || 0; t.classList.toggle("hb-stuck", t.getBoundingClientRect().top <= top + 1 && scrollY > 0); };
  function tabsUp() {
    const t = view.querySelector(".wrap > .tabs"); if (!t) return;
    if (!t.getAttribute("role")) t.setAttribute("role", "group");
    if (!t.getAttribute("aria-label")) t.setAttribute("aria-label", "تبويبات الخلاصة");
    stuck();
  }
  addEventListener("scroll", () => { if (!tick) tick = requestAnimationFrame(stuck); }, { passive: true });
  function remount(force) {
    if (!hubEl || !hubEl.isConnected) return;
    const n = build(); keepDig(hubEl, n); hubEl.replaceWith(n); hubEl = n; hubSig = sig(); observe(n); window.MPCh?.();
  }

  /* ---------- actions ---------- */
  function bind(el) {
    el.querySelector(".hb-search").addEventListener("submit", (e) => { e.preventDefault(); const q = e.target.q.value.trim(); location.hash = q ? "#/search/" + enc(q) : "#/search"; });
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-hb]"); if (!b) return;
      const a = b.dataset.hb;
      if (a === "compose") { e.preventDefault(); openComposer(); }
      else if (a === "aiwrite") { e.preventDefault(); typeof homeCompose === "function" ? homeCompose("ai") : openComposer(); }
      else if (a === "customize") customize(b);
      else if (a === "centers") centersSheet(b);
      else if (a === "draft") { const d = C.drafts?.d?.drafts?.find((x) => x.id === b.dataset.id); if (d) openComposer({ draftId: d.id, type: d.data.type, data: { ...d.data, updatedAt: d.updatedAt } }); }
      else if (a === "retry") { const s = b.closest("[data-lazy]"); if (s) { const k = s.dataset.lazy, keys = k === "opps" ? ["opps:jobs", "opps:teams"] : k === "continue" ? ["learn", "drafts"] : [k]; keys.forEach((x) => delete C[x]); paintSection(k); LAZY[k](); } }
    });
  }

  /* ---------- «الكل»: the six centres with their descriptions ---------- */
  function centersSheet(ret) {
    const s = sheet(`<div class="hb-cz" role="dialog" aria-modal="true" aria-labelledby="hb-cs-t"><h2 id="hb-cs-t" tabindex="-1">مراكز مجتمع بلس</h2><ul class="hb-csl">${CENTERS.map(([href, title, icon, desc]) => `<li><a href="${href}" class="hb-csa"><span class="hb-center-i">${ic(icon)}</span><span><b>${title}</b><small>${desc}</small></span></a></li>`).join("")}</ul></div>`);
    s._onclose = () => { if (ret && ret.isConnected) ret.focus(); };
    s.querySelectorAll(".hb-csa").forEach((a) => a.addEventListener("click", () => closeSheet()));
    setTimeout(() => s.querySelector("#hb-cs-t")?.focus(), 30);
  }

  /* ---------- «تخصيص صفحتي الرئيسية» ---------- */
  function customize(ret) {
    let draft = { v: 3, order: myLayout().order.slice(), hidden: myLayout().hidden.slice() };
    const s = sheet(`<div class="hb-cz" role="dialog" aria-modal="true" aria-labelledby="hb-cz-t"></div>`);
    const box = s.querySelector(".hb-cz");
    s._onclose = () => { if (ret && ret.isConnected) ret.focus(); };
    const draw = (focusSel) => {
      box.innerHTML = `<h2 id="hb-cz-t">تخصيص صفحتي الرئيسية</h2><p class="hb-sub">اختر الأقسام التي تظهر لك ورتّبها كما تحب.</p>
        <ul class="hb-czl">
          <li class="hb-lock"><span>البحث والترحيب</span><small>ثابت في الأعلى</small></li>
          ${draft.order.map((k, i) => { const shown = !draft.hidden.includes(k); return `<li><label class="hb-czn"><input type="checkbox" data-k="${k}" ${shown ? "checked" : ""}> <span>${SECTIONS[k]}</span></label>
            <span class="hb-czm"><button type="button" class="hb-ib" data-up="${i}" aria-label="تحريك «${SECTIONS[k]}» للأعلى" ${i ? "" : "disabled"}>${ic("arrowUp")}</button><button type="button" class="hb-ib hb-dn" data-dn="${i}" aria-label="تحريك «${SECTIONS[k]}» للأسفل" ${i < draft.order.length - 1 ? "" : "disabled"}>${ic("arrowUp")}</button></span></li>`; }).join("")}
          <li class="hb-lock"><span>فاتك اليوم</span><small>دائمًا في الأخير</small></li>
        </ul>
        <div class="hb-acts"><button type="button" class="btn ghost" data-cz="reset">استعادة الافتراضي</button><button type="button" class="btn" data-cz="save">حفظ</button></div>`;
      const f = focusSel && box.querySelector(focusSel); (f && !f.disabled ? f : box.querySelector("input"))?.focus();
    };
    box.addEventListener("change", (e) => { const k = e.target.dataset.k; if (!k) return; draft.hidden = e.target.checked ? draft.hidden.filter((x) => x !== k) : [...draft.hidden, k]; });
    box.addEventListener("click", async (e) => {
      const up = e.target.closest("[data-up]"), dn = e.target.closest("[data-dn]"), cz = e.target.closest("[data-cz]");
      if (up || dn) { const i = +(up ? up.dataset.up : dn.dataset.dn), j = up ? i - 1 : i + 1; if (j < 0 || j >= draft.order.length) return; [draft.order[i], draft.order[j]] = [draft.order[j], draft.order[i]]; draw(up ? `[data-up="${j}"]` : `[data-dn="${j}"]`); }
      else if (cz && cz.dataset.cz === "reset") { draft = { v: 3, order: DEF.order.slice(), hidden: DEF.hidden.slice() }; draw(); }
      else if (cz && cz.dataset.cz === "save") { cz.disabled = true; const ok = await saveLayout(draft); closeSheet(); if (ok) toast("تم حفظ ترتيب صفحتك الرئيسية"); }
    });
    draw();
  }

  /* ---------- wiring ---------- */
  HomeHooks.after("hub-tabs", 6, tabsUp); /* the feed tabs in Communities › «المنشورات» */
  /* another device saved a new layout: the prefs stream ping re-reads it (the hub only, nothing else redraws) */
  let esBound = null;
  const bindStream = () => { const es = typeof Remote !== "undefined" && Remote.es; if (es && es !== esBound) { esBound = es; es.addEventListener("prefs", () => { prefsAt = 0; if (isHome()) pullPrefs(true); }); } };
  setInterval(bindStream, 5000); bindStream();
  window.MPHub = { on, layout: () => myLayout(), mount, sections: () => Object.keys(SECTIONS), _picks: () => pickPosts().map((x) => x.p.id) };
  /* the chunk usually lands after the first Home paint: put the hub in place now (no full re-render) */
  if (isHome() && typeof view !== "undefined" && view.querySelector(".wrap.hb-home")) mount();
  else if (window.MPFeedOn?.()) tabsUp();
})();
