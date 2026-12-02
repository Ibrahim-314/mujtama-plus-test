/* =====================================================================
 * مجتمع بلس — v2.170 «استكشف — المجلة الحية» (explore-ui.js + explore.css), the lazy sub-chunk «explore» of «discovery».
 * Its URLs are registered by the discovery chunk (tools/build.mjs data-parent), so it costs 0 bytes in the core bundle; it reuses
 * the discovery helpers (MPDiscovery.kit). Layout (mockup B, «المجلة الذكية»):
 *   sticky top: inline search (instant suggestions + recent searches on this device) · location · tabs لك · رائج · فيديو · مواضيع · مجتمعات
 *   «الآن في …» ticker · shortcut chips (فيديوتك، غرف صوتية، فاتك اليوم، السوق)
 *   لك (magazine): rotating hero (top 3, AI summary, «ما الذي يدور؟») · «يصعد الآن» (velocity + sparkline) · فيديوتك + تابع المشاهدة ·
 *     مقالات تستحق القراءة · مجتمعات نشطة (انضم / عضو) · «لك» posts, endless (GET /api/explore/foryou)
 *   رائج: full ranked list + rising · فيديو: clips grid · مواضيع: follow in one tap · مجتمعات: join in one tap
 * Live: GET /api/explore/pulse every 30 s while the page is visible (sooner when the realtime stream says something changed).
 * Motion: transform / opacity only (Web Animations + CSS), paused offscreen (IntersectionObserver) and when the tab is hidden;
 * «تقليل الحركة» gives a static page where everything still works. Offline: the device-only Views.explore().
 * ===================================================================== */
(function ExploreLive() {
  const K = window.MPDiscovery && MPDiscovery.kit;
  if (!K || window.MPExplore) return;
  const { ic, h, enc, nf, api, live } = K;
  const RM = () => !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const saveData = () => !!(navigator.connection && navigator.connection.saveData) || !!(window.MP && MP.dataSaver && MP.dataSaver());
  const EASE = "cubic-bezier(.2,.8,.2,1)";
  const anim = (el, kf, o) => { try { return el && el.animate ? el.animate(kf, { easing: EASE, ...o }) : null; } catch { return null; } };
  const isHere = () => /^#\/explore(\?|$|\/)/.test(location.hash || "") || (location.hash || "") === "#/explore";
  const ls = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };
  /* icons this screen needs that the shared sprite may not have yet (Lucide, 24×24) */
  (function addIcons() {
    const sp = document.querySelector("svg[aria-hidden] symbol")?.parentNode; if (!sp) return;
    const I = { play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>', radio: '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/>' };
    sp.insertAdjacentHTML("beforeend", Object.entries(I).filter(([k]) => !document.getElementById("i-" + k)).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join(""));
  })();

  const TABS = [["mag", "لك"], ["trend", "رائج"], ["video", "فيديو"], ["topics", "مواضيع"], ["comms", "مجتمعات"]];
  const X = { tab: "mag", scope: null, key: null, d: null, at: 0, root: null, off: [], io: [], fy: null, order: {}, seen: new Set(), pulseAt: 0 };
  const qs = () => (X.scope ? `?scope=${X.scope}&key=${enc(X.key || "")}` : "");
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); X.off.push(() => t.removeEventListener(ev, fn, o)); };
  const every = (ms, fn) => { const i = setInterval(fn, ms); X.off.push(() => clearInterval(i)); };
  const observe = (els, fn, o) => { if (!("IntersectionObserver" in window)) { els.forEach((e) => fn({ isIntersecting: true, target: e })); return null; } const io = new IntersectionObserver((es) => es.forEach(fn), o); els.forEach((e) => e && io.observe(e)); X.io.push(io); return io; };
  const visible = () => !document.hidden && isHere() && !!X.root?.isConnected;

  /* ---------- small pieces ---------- */
  const mono = (u, cls = "") => `<span class="xl-av ${cls}" data-c="${h(u.color || "")}" aria-hidden="true">${u.avatar && (u.avatar["64"] || u.avatar["200"]) ? `<img src="${h(u.avatar["64"] || u.avatar["200"])}" alt="" loading="lazy" decoding="async">` : h((u.name || "?").trim()[0] || "?")}</span>`;
  const unit = (n, w) => `<span class="xl-u" data-i18n-n="${+n || 0}"> ${w}</span>`;
  const num = (n, k) => `<span class="xl-n" data-n="${+n || 0}"${k ? ` data-k="${k}"` : ""}>${nf(+n || 0)}</span>`;
  function spark(pts) {
    const a = Array.isArray(pts) && pts.length > 1 ? pts : null; if (!a) return "";
    const mx = Math.max(1, ...a), W = 56, H = 18, st = W / (a.length - 1);
    const p = a.map((v, i) => `${(i * st).toFixed(1)},${(H - 2 - (v / mx) * (H - 4)).toFixed(1)}`).join(" ");
    return `<span class="xl-sw" aria-hidden="true"><svg class="xl-spk" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline points="${p}"/></svg><i class="xl-cov"></i></span>`;
  }
  const velOf = (t) => Math.max(+t.velocity || 0, +t.momentum || 0);
  const velTxt = (t) => { const v = velOf(t); return v >= 10 ? "×9+" : "×" + Math.round(v * 10) / 10; }; // a brand-new tag (nothing the day before) reads ×9+, not ×40
  const vel = (t) => velOf(t) > 1 ? `<span class="xl-vb">${ic("arrowUp", "xs")}<bdi dir="ltr">${velTxt(t)}</bdi></span>` : "";
  const move = (mv, isNew) => isNew ? `<span class="xl-new">جديد</span>` : mv ? `<span class="xl-mv ${mv > 0 ? "up" : "down"}" aria-label="${mv > 0 ? "صعد" : "نزل"} ${Math.abs(mv)}">${ic("arrowUp", "xs")}<bdi>${Math.abs(mv)}</bdi></span>` : "";
  const sec = (id, icon, title, link, body, cls = "") => `<section class="xl-sec ${cls}" id="${id}" aria-labelledby="${id}-h"><div class="x-h"><h2 id="${id}-h">${ic(icon, "sm")}<span>${title}</span></h2>${link || ""}</div>${body}</section>`;
  const paintColors = (root) => root.querySelectorAll("[data-c]").forEach((e) => { if (e.dataset.c) e.style.setProperty("--c", e.dataset.c); });

  /* ---------- skeleton (shimmer while loading) ---------- */
  const skeleton = () => `<div class="wrap xl xl-skel" aria-busy="true" aria-label="جارٍ التحميل…"><div class="xl-top"><div class="xl-row"><span class="xl-sk xl-sk-in"></span><span class="xl-sk xl-sk-loc"></span></div><div class="xl-tabs">${TABS.map(() => `<span class="xl-sk xl-sk-tab"></span>`).join("")}</div></div>
    <div class="xl-pad"><span class="xl-sk xl-sk-chips"></span><span class="xl-sk xl-sk-hero"></span><span class="xl-sk xl-sk-h"></span><div class="xl-rail">${'<span class="xl-sk xl-sk-card"></span>'.repeat(3)}</div></div></div>`;

  /* ---------- header: search, location, tabs ---------- */
  function header(d) {
    const cur = d.location, locs = [{ scope: "global", key: "", label: "العالم العربي" }, ...d.places.filter((p) => p.scope === "country"), ...d.places.filter((p) => p.scope === "city")];
    const sel = (l) => cur.scope === l.scope && (cur.key || "") === (l.key || "");
    return `<header class="xl-top" id="xl-top"><div class="xl-row">
        <form class="x-search" id="xl-sf" role="search" aria-label="بحث"><span class="xl-si">${ic("search", "sm")}</span><input id="xl-q" type="search" enterkeyhint="search" autocomplete="off" maxlength="120" placeholder="ابحث في مجتمع بلس…" aria-label="ابحث في مجتمع بلس" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="xl-sg">
          <div class="xl-sg" id="xl-sg" role="listbox" aria-label="اقتراحات البحث" hidden></div></form>
        <button class="xl-loc" id="xl-loc" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="xl-locs">${ic("mapPin", "sm")}<span class="xl-loc-t">${h(cur.label)}</span></button></div>
      <div class="x-locs xl-locs" id="xl-locs" role="group" aria-label="الرائج حسب المكان" hidden>${locs.map((l) => `<button class="tab ${sel(l) ? "on" : ""}" type="button" data-sc="${h(l.scope)}" data-k="${h(l.key)}" aria-pressed="${sel(l)}">${l.scope === "city" ? ic("mapPin", "xs") : ""}${h(l.label)}</button>`).join("")}</div>
      <div class="xl-tabs" role="tablist" aria-label="أقسام الاستكشاف">${TABS.map(([k, l]) => `<button class="xl-tab" type="button" role="tab" id="xl-t-${k}" data-tab="${k}" aria-selected="${X.tab === k}" aria-controls="xl-body" tabindex="${X.tab === k ? 0 : -1}">${l}</button>`).join("")}</div></header>`;
  }
  const RECENT = "mp.xrecent";
  const recent = () => (ls(RECENT) || []).filter((x) => typeof x === "string").slice(0, 8);
  const remember = (q) => { q = q.trim(); if (!q) return; ls(RECENT, [q, ...recent().filter((x) => x !== q)].slice(0, 8)); };
  function bindSearch() {
    const f = X.root.querySelector("#xl-sf"), inp = f.querySelector("#xl-q"), box = f.querySelector("#xl-sg");
    let seq = 0, tm = 0, act = -1;
    const opts = () => [...box.querySelectorAll("[role=option]")];
    const close = () => { box.hidden = true; inp.setAttribute("aria-expanded", "false"); inp.removeAttribute("aria-activedescendant"); act = -1; };
    const show = (html) => { box.innerHTML = html; box.hidden = !html; inp.setAttribute("aria-expanded", String(!!html)); act = -1; };
    const opt = (i, href, icon, label, sub, q) => `<a class="xl-opt" role="option" id="xl-o${i}" href="${href}"${q ? ` data-q="${h(q)}"` : ""} aria-selected="false">${ic(icon, "sm")}<span class="u-mw0"><bdi>${h(label)}</bdi>${sub ? `<small>${sub}</small>` : ""}</span></a>`;
    const paintRecent = () => { const r = recent(); show(r.length ? `<div class="xl-sg-h"><b>عمليات بحثك الأخيرة</b><button type="button" class="xl-sg-x" id="xl-sg-x">مسح</button></div>${r.map((q, i) => opt(i, "#/search/" + enc(q), "clock", q, "", q)).join("")}` : ""); };
    const paint = (s) => {
      let i = 0; const rows = [];
      for (const t of (s.hashtags || []).slice(0, 3)) rows.push(opt(i++, "#/tag/" + enc(t.tag), "hash", "#" + t.tag, t.posts ? `${nf(t.posts)} منشور` : "", "#" + t.tag));
      for (const u of (s.people || []).slice(0, 3)) rows.push(opt(i++, "#/u/" + enc(u.handle), "user", u.name, "@" + h(u.handle), u.name));
      for (const c of (s.communities || []).slice(0, 2)) rows.push(opt(i++, "#/c/" + enc(c.id), "users", c.name, "مجتمع", c.name));
      for (const t of (s.terms || []).slice(0, 3)) rows.push(opt(i++, "#/search/" + enc(t), "search", t, "", t));
      show(rows.length ? rows.join("") + `<a class="xl-opt xl-all" role="option" id="xl-o${i}" href="#/search/${enc(inp.value.trim())}" data-q="${h(inp.value.trim())}" aria-selected="false">${ic("search", "sm")}<span>كل النتائج لـ «<bdi>${h(inp.value.trim())}</bdi>»</span></a>` : "");
    };
    on(inp, "focus", () => { if (!inp.value.trim()) paintRecent(); });
    on(inp, "input", () => {
      clearTimeout(tm); const v = inp.value.trim(); if (!v) return paintRecent();
      const my = ++seq; tm = setTimeout(async () => { try { const s = await api("GET", "/api/search/suggest?q=" + enc(v)); if (my === seq && inp.value.trim() === v) paint(s); } catch { close(); } }, 140);
    });
    on(inp, "keydown", (e) => {
      const o = opts(); if (e.key === "Escape") return close();
      if (!o.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
      e.preventDefault(); act = (act + (e.key === "ArrowDown" ? 1 : -1) + o.length) % o.length;
      o.forEach((x, i) => x.setAttribute("aria-selected", String(i === act))); inp.setAttribute("aria-activedescendant", o[act].id); o[act].scrollIntoView({ block: "nearest" });
    });
    on(f, "submit", (e) => { e.preventDefault(); const o = opts()[act]; if (o) { if (o.dataset.q) remember(o.dataset.q); location.hash = o.getAttribute("href"); return; } const v = inp.value.trim(); remember(v); location.hash = v ? "#/search/" + enc(v) : "#/search"; });
    on(box, "click", (e) => { if (e.target.closest("#xl-sg-x")) { e.preventDefault(); ls(RECENT, []); close(); inp.focus(); return; } const a = e.target.closest("a[data-q]"); if (a) remember(a.dataset.q); });
    on(document, "pointerdown", (e) => { if (!f.contains(e.target)) close(); });
  }
  function bindLocs() {
    const b = X.root.querySelector("#xl-loc"), pop = X.root.querySelector("#xl-locs");
    const set = (open) => { pop.hidden = !open; b.setAttribute("aria-expanded", String(open)); if (open) { anim(pop, [{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: RM() ? 0 : 200 }); pop.querySelector('[aria-pressed="true"]')?.focus(); } };
    on(b, "click", () => set(pop.hidden));
    on(pop, "keydown", (e) => { if (e.key === "Escape") { set(false); b.focus(); } });
    on(document, "pointerdown", (e) => { if (!pop.hidden && !pop.contains(e.target) && !b.contains(e.target)) set(false); });
    pop.querySelectorAll("[data-sc]").forEach((x) => (x.onclick = () => { X.scope = x.dataset.sc === "global" ? null : x.dataset.sc; X.key = x.dataset.k; X.d = null; set(false); reload(); }));
  }
  function bindTabs() {
    const list = X.root.querySelector(".xl-tabs"), tabs = [...list.querySelectorAll("[role=tab]")];
    const go = (k, focus) => {
      if (k === X.tab) return; X.tab = k;
      tabs.forEach((t) => { const onT = t.dataset.tab === k; t.setAttribute("aria-selected", String(onT)); t.tabIndex = onT ? 0 : -1; if (onT && focus) t.focus(); });
      X.root.dataset.tab = k; paintBody(true);
      const top = X.root.querySelector("#xl-body").getBoundingClientRect().top + scrollY - (X.root.querySelector("#xl-top").offsetHeight + 60);
      if (scrollY > top) scrollTo({ top: Math.max(0, top), behavior: RM() ? "auto" : "smooth" });
    };
    tabs.forEach((t) => (t.onclick = () => go(t.dataset.tab)));
    on(list, "keydown", (e) => { const i = tabs.findIndex((t) => t.dataset.tab === X.tab), rtl = document.documentElement.dir !== "ltr";
      const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, Home: -99, End: 99 }[e.key]; if (step === undefined) return; e.preventDefault();
      const j = step === -99 ? 0 : step === 99 ? tabs.length - 1 : (i + step + tabs.length) % tabs.length; go(tabs[j].dataset.tab, true); });
    X.goTab = go;
  }

  /* ---------- «الآن في …» ticker + shortcut chips ---------- */
  function tickerItems(d) {
    const out = [], lv = d.live || {}, r = (d.rising || [])[0] || (d.trends || [])[0];
    if (r) out.push(`<a class="xl-ti" href="#/tag/${enc(r.tag)}"><span class="xl-tl up">${ic("trendUp", "xs")}<span>يصعد</span></span><bdi>#${h(r.tag)}</bdi></a>`);
    if (lv.room) out.push(`<a class="xl-ti" href="#/room/${enc(lv.room.id)}"><span class="xl-tl live"><i class="xl-dot" aria-hidden="true"></i><span>مباشر</span></span><bdi>${h(lv.room.title)}</bdi></a>`);
    else if (lv.rooms) out.push(`<a class="xl-ti" href="#/rooms"><span class="xl-tl live"><i class="xl-dot" aria-hidden="true"></i><span>مباشر</span></span><span>${num(lv.rooms, "rooms")}<span> غرف صوتية الآن</span></span></a>`);
    if (lv.article) out.push(`<a class="xl-ti" href="#/post/${enc(lv.article.id)}"><span class="xl-tl">${ic("book", "xs")}<span>مقال جديد</span></span><bdi>${h(lv.article.title)}</bdi></a>`);
    return out;
  }
  const ticker = (d) => { const it = tickerItems(d), place = h(d.location.label); return it.length ? `<div class="xl-tick${RM() ? " rm" : ""}" id="xl-tick" role="region" aria-label="الآن في ${place}"><span class="xl-tk-h"><i class="xl-dot" aria-hidden="true"></i><span>الآن في ${place}</span></span><div class="xl-tk-v">${it.map((x, i) => x.replace('class="xl-ti"', `class="xl-ti${i ? "" : " on"}"${i && !RM() ? ' aria-hidden="true" tabindex="-1"' : ""}`)).join("")}</div></div>` : ""; };
  function runTicker() {
    const v = X.root.querySelector("#xl-tick .xl-tk-v"); if (!v || RM()) return; const items = () => [...v.querySelectorAll(".xl-ti")]; let shown = true;
    observe([v], (e) => (shown = e.isIntersecting));
    every(4200, () => {
      const it = items(); if (it.length < 2 || !shown || !visible() || v.contains(document.activeElement)) return;
      const i = it.findIndex((x) => x.classList.contains("on")), a = it[i], b = it[(i + 1) % it.length];
      const out = anim(a, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-100%)" }], { duration: 380 });
      const done = () => { a.classList.remove("on"); a.setAttribute("aria-hidden", "true"); a.tabIndex = -1; };
      if (out) out.onfinish = done; else done();
      b.classList.add("on"); b.removeAttribute("aria-hidden"); b.removeAttribute("tabindex");
      anim(b, [{ opacity: 0, transform: "translateY(100%)" }, { opacity: 1, transform: "none" }], { duration: 380 });
    });
  }
  const chips = (d) => `<nav class="explore-shortcuts xl-chips" aria-label="اختصارات"><a href="#/shorts">${ic("play", "sm")} فيديوتك</a><a href="#/rooms" id="xl-rooms">${ic("mic", "sm")}<span>غرف صوتية</span>${roomsBadge(d.live?.rooms)}</a><a href="#/digest">${ic("sparkle", "sm")} فاتك اليوم</a><a href="#/market" id="mk-ex">${ic("bag", "sm")} السوق</a></nav>`;
  const roomsBadge = (n) => n ? `<span class="xl-live" data-live><i class="xl-dot" aria-hidden="true"></i>${num(n, "rooms")}<span class="d-sr"> مباشر</span></span>` : "";

  /* ---------- hero: the top 3, story-style ---------- */
  const HERO = { i: 0, list: [], a: null, user: false, vis: true, cyc: 0 };
  function heroSlide(t, label) {
    const s = t.summary;
    return `<div class="xl-hs" data-tag="${h(t.tag)}"><span class="xl-kick">${ic("fire", "xs")}<span>الأكثر تداولاً · ${h(label)}</span></span>
      <h2 id="x-hero-t"><bdi>#${h(t.tag)}</bdi></h2>
      <div class="x-meta"><span>${num(t.posts, "posts")}${unit(t.posts, "منشور")}</span><span aria-hidden="true">·</span><span>${num(t.unique, "unique")}${unit(t.unique, "مشارك")}</span>${velOf(t) > 1 ? `<span class="xl-hv">${ic("arrowUp", "xs")}<span>يتسارع</span> <bdi dir="ltr">${velTxt(t)}</bdi></span>` : ""}</div>
      ${s?.points?.length ? `<div class="xl-sum">${K.aiLabel(s)}${K.points({ points: s.points.slice(0, 3) })}</div>` : ""}
      <div class="xl-hf">${(t.voices || []).length ? `<div class="xl-talk"><span class="xl-avs" aria-hidden="true">${t.voices.slice(0, 3).map((u) => mono(u)).join("")}</span><span>${num(t.unique, "unique")}<span> يتحدثون الآن</span></span></div>` : "<span></span>"}
        <a class="x-go" href="#/tag/${enc(t.tag)}">ما الذي يدور؟ ←</a></div></div>`;
  }
  function hero(d) {
    HERO.list = (d.heroes && d.heroes.length ? d.heroes : d.hero ? [d.hero] : []).slice(0, 3); HERO.i = Math.min(HERO.i, Math.max(0, HERO.list.length - 1));
    if (!HERO.list.length) return `<div class="card discover xl-empty"><b>${ic("fire", "sm")}<span>لا رائج هنا بعد</span></b><p class="u-m0 u-mt6 muted">عندما يتحدث الناس عن وسم واحد من أماكن مختلفة سيظهر هنا، مع ملخص لما يدور.</p></div>`;
    const n = HERO.list.length;
    return `<section class="x-hero${RM() ? " rm" : ""}" id="xl-hero" aria-roledescription="شرائح" aria-label="الأكثر تداولاً">
      ${n > 1 ? `<div class="xl-bars">${HERO.list.map((t, i) => `<button type="button" class="xl-bar${i < HERO.i ? " done" : ""}" data-go="${i}" aria-label="الوسم ${i + 1}: #${h(t.tag)}" aria-current="${i === HERO.i}"><i></i></button>`).join("")}${RM() ? "" : `<button type="button" class="xl-pp" id="xl-pp" aria-pressed="false" aria-label="إيقاف التقليب مؤقتاً">${ic("pause", "xs")}</button>`}</div>` : ""}
      <div class="xl-hc" id="xl-hc">${heroSlide(HERO.list[HERO.i], d.location.label)}</div></section>`;
  }
  function heroBind() {
    const el = X.root.querySelector("#xl-hero"); if (!el || !HERO.list.length) return;
    paintColors(el); citeBind(el); revealPoints(el);
    if (HERO.list.length < 2) return;
    el.querySelectorAll("[data-go]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); heroGo(+b.dataset.go); }));
    const pp = el.querySelector("#xl-pp"); if (pp) pp.onclick = (e) => { e.stopPropagation(); HERO.user = !HERO.user; heroSync(); };
    // swipe = next / previous; a plain tap on the card (not on a link or button) pauses / resumes
    let x0 = null, y0 = 0, moved = false;
    on(el, "pointerdown", (e) => { if (e.target.closest("a,button")) return (x0 = null); x0 = e.clientX; y0 = e.clientY; moved = false; });
    on(el, "pointermove", (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 8) moved = true; });
    on(el, "pointerup", (e) => {
      if (x0 === null) return; const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { const fwd = document.documentElement.dir === "ltr" ? dx < 0 : dx > 0; heroGo(HERO.i + (fwd ? 1 : -1), fwd ? 1 : -1); }
      else if (!moved && Math.abs(dy) < 10) { HERO.user = !HERO.user; heroSync(); }
    });
    observe([el], (e) => { HERO.vis = e.isIntersecting; heroSync(); }, { threshold: 0.35 });
    heroRun();
    HERO.cyc = 0; every(2600, () => { if (RM() || !HERO.vis || !visible() || HERO.user) return; cycleVoices(el); });
  }
  function heroRun() {
    const el = X.root?.querySelector("#xl-hero"); HERO.a?.cancel(); HERO.a = null; if (!el || RM() || HERO.list.length < 2) return;
    const bar = el.querySelector(`.xl-bar[data-go="${HERO.i}"] i`); if (!bar) return;
    HERO.a = anim(bar, [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 6000, easing: "linear", fill: "forwards" });
    if (HERO.a) HERO.a.onfinish = () => heroGo(HERO.i + 1, 1);
    heroSync();
  }
  function heroSync() {
    const el = X.root?.querySelector("#xl-hero"); if (!el) return;
    const stop = HERO.user || !HERO.vis || !visible();
    el.classList.toggle("paused", stop);
    const pp = el.querySelector("#xl-pp"); if (pp) { pp.setAttribute("aria-pressed", String(HERO.user)); pp.setAttribute("aria-label", HERO.user ? "متابعة التقليب" : "إيقاف التقليب مؤقتاً"); pp.innerHTML = ic(HERO.user ? "play" : "pause", "xs"); }
    if (HERO.a) stop ? HERO.a.pause() : HERO.a.play();
  }
  function heroGo(i, dir = 1) {
    const el = X.root?.querySelector("#xl-hero"), n = HERO.list.length; if (!el || n < 2) return;
    i = (i + n) % n; if (i === HERO.i && HERO.a) return heroRun(); HERO.i = i;
    el.querySelectorAll(".xl-bar").forEach((b, k) => { b.classList.toggle("done", k < i); b.setAttribute("aria-current", String(k === i)); const bi = b.querySelector("i"); bi.getAnimations?.().forEach((a) => a.cancel()); });
    const box = el.querySelector("#xl-hc"), rtl = document.documentElement.dir !== "ltr", sx = (dir > 0 ? 1 : -1) * (rtl ? -1 : 1) * 24;
    const swap = () => { box.innerHTML = heroSlide(HERO.list[i], X.d.location.label); paintColors(box); citeBind(box); revealPoints(box); anim(box, [{ opacity: 0, transform: `translateX(${sx}px)` }, { opacity: 1, transform: "none" }], { duration: RM() ? 0 : 340 }); };
    const out = RM() ? null : anim(box, [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-sx}px)` }], { duration: 200, fill: "forwards" });
    if (out) out.onfinish = () => { swap(); out.cancel(); }; else swap();
    heroRun();
  }
  function revealPoints(root) { // the AI summary points arrive one by one — the first time a tag is shown only
    const s = root.querySelector(".xl-hs"); if (!s || RM()) return; const tag = s.dataset.tag; if (X.seen.has(tag)) return; X.seen.add(tag);
    s.querySelectorAll(".d-points li").forEach((li, i) => anim(li, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: 260 + i * 240, fill: "backwards" }));
  }
  function cycleVoices(el) { // «يتحدثون الآن»: the avatars take turns
    const t = HERO.list[HERO.i], vs = t?.voices || [], box = el.querySelector(".xl-avs"); if (!box || vs.length < 2) return;
    HERO.cyc = (HERO.cyc + 1) % vs.length; const shown = [0, 1, 2].slice(0, Math.min(3, vs.length)).map((k) => vs[(HERO.cyc + k) % vs.length]);
    box.innerHTML = shown.map((u) => mono(u)).join(""); paintColors(box);
    anim(box.firstElementChild, [{ opacity: 0, transform: "scale(.4)" }, { opacity: 1, transform: "none" }], { duration: 360 });
  }
  const citeBind = (root) => root.querySelectorAll("[data-cite]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); location.hash = "#/post/" + b.dataset.cite; }));

  /* ---------- «يصعد الآن» + the ranked list ---------- */
  const risingList = (d) => { const r = (d.rising || []).slice(0, 6); if (r.length >= 3) return r; const seen = new Set(r.map((t) => t.tag)); return [...r, ...(d.trends || []).filter((t) => !seen.has(t.tag)).sort((a, b) => velOf(b) - velOf(a))].slice(0, 6); };
  const mvOf = (key, t, i) => { const was = X.order[key]?.[t.tag]; return was !== undefined && was !== i ? was - i : t.delta || 0; };
  const riRow = (t, i, key) => `<li><a class="xl-ri" data-tag="${h(t.tag)}" href="#/tag/${enc(t.tag)}"><span class="xl-rn" aria-hidden="true">${i + 1}</span><span class="xl-rt"><b><bdi>#${h(t.tag)}</bdi></b><small>${num(t.posts, "posts")}${unit(t.posts, "منشور")}</small></span><span class="xl-rv"><span class="xl-bd">${move(mvOf(key, t, i), t.isNew)}${vel(t)}</span>${spark(t.spark)}</span></a></li>`;
  function risingRail(d) {
    const list = risingList(d); if (!list.length) return "";
    const pages = []; for (let i = 0; i < list.length; i += 3) pages.push(list.slice(i, i + 3));
    return `<div class="xl-rail xl-rk-rail" id="xl-rk" data-key="rise">${pages.map((p, k) => `<ol class="xl-rk card" start="${k * 3 + 1}">${p.map((t, j) => riRow(t, k * 3 + j, "rise")).join("")}</ol>`).join("")}</div>`;
  }
  const trRow = (t, i) => `<li><a class="x-tr" data-tag="${h(t.tag)}" href="#/tag/${enc(t.tag)}"><span class="x-rank" aria-hidden="true">${i + 1}</span><span class="u-mw0 xl-rt"><span class="x-tag"><bdi>#${h(t.tag)}</bdi></span><span class="x-sub">${num(t.posts, "posts")}${unit(t.posts, "منشور")} · ${num(t.unique, "unique")}${unit(t.unique, "مشارك")}</span></span><span class="xl-rv"><span class="xl-bd">${move(mvOf("list", t, i), t.isNew)}${vel(t)}</span>${spark(t.spark)}</span></a></li>`;
  const fullList = (d) => d.trends.length ? `<ol class="x-list" id="xl-list" data-key="list">${d.trends.map(trRow).join("")}</ol>` : `<div class="card discover xl-empty"><b>${ic("fire", "sm")}<span>لا رائج هنا بعد</span></b></div>`;
  const remember_order = (key, list) => { X.order[key] = Object.fromEntries(list.map((t, i) => [t.tag, i])); };
  /** FLIP: re-render a ranked box, then slide every row from where it was to where it is now; new rows pop in */
  function flip(box, html) {
    if (!box) return; const before = new Map([...box.querySelectorAll("[data-tag]")].map((e) => [e.dataset.tag, e.getBoundingClientRect()]));
    const tmp = document.createElement("div"); tmp.innerHTML = html; const nb = tmp.firstElementChild; if (!nb) return; box.replaceWith(nb); paintColors(nb);
    if (RM()) return;
    nb.querySelectorAll("[data-tag]").forEach((e) => {
      const r0 = before.get(e.dataset.tag), r1 = e.getBoundingClientRect();
      if (!r0) { anim(e, [{ opacity: 0, transform: "scale(.92)" }, { opacity: 1, transform: "none" }], { duration: 420 }); return; }
      const dx = r0.left - r1.left, dy = r0.top - r1.top; if (Math.abs(dx) + Math.abs(dy) < 1) return;
      anim(e, [{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: 560 });
    });
    drawSparks(nb, true);
  }
  function drawSparks(root, now) { // the sparkline draws itself (a card-coloured cover slides away) when its row enters
    if (RM()) return; const covs = [...root.querySelectorAll(".xl-cov")]; if (!covs.length) return;
    const go = (c, i) => anim(c, [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: 900, delay: 120 + i * 90, fill: "backwards" });
    if (now) return covs.forEach(go);
    const io = observe(covs, (e) => { if (!e.isIntersecting) return; io?.unobserve(e.target); go(e.target, covs.indexOf(e.target) % 3); }, { threshold: 0.6 });
  }

  /* ---------- فيديوتك + تابع المشاهدة (same rows and endpoint as v2.71/v2.73) ---------- */
  const CL = { items: null, at: 0 };
  const clDur = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.round(s || 0) % 60).padStart(2, "0")}`;
  const clTile = (c) => { const v = c.video || {}, po = MPVideoSources.poster(v), cap = K.postText(c).slice(0, 60), d = +v.duration || 0;
    return `<a class="x-clip" href="#/clips?start=${enc(c.id)}" data-clip="${h(c.id)}">${po ? `<img src="${h(po)}" alt="" loading="lazy" decoding="async" width="180" height="320">` : `<span class="x-clip-ph" aria-hidden="true">${ic("play", "lg")}</span>`}
      <span class="d-sr">لقطة</span>${cap ? `<span class="x-clip-cap"><bdi>${h(cap)}</bdi></span>` : ""}${d > 0 ? `<span class="x-clip-dur"><bdi>${clDur(d)}</bdi></span>` : ""}${c.views > 0 ? `<span class="x-clip-v">${ic("eye", "xs")}<bdi>${nf(c.views)}</bdi> <span>مشاهدة</span></span>` : ""}</a>`; };
  const clipsSec = (grid) => CL.items && !CL.items.length ? "" : `<section class="x-clips xl-sec${grid ? " xl-grid" : ""}" id="x-clips" aria-labelledby="x-clips-h"${CL.items ? "" : ` aria-busy="true"`}><div class="x-h"><h2 id="x-clips-h">${ic("film", "sm")}<span>فيديوتك</span></h2><a href="#/clips">عرض الكل</a></div>
      <div class="x-clip-row">${CL.items ? CL.items.map(clTile).join("") : `<span class="x-clip skel" aria-hidden="true"></span>`.repeat(4)}</div></section>`;
  const resumeSec = () => {
    const list = (window.MPResume?.list?.() || []).map((r) => ({ r, p: S.post(r.id) })).filter((x) => x.p && x.p.type === "video" && x.p.status === "published").slice(0, 6);
    if (!list.length) return "";
    return `<section class="x-clips x-res xl-sec" id="x-res" aria-labelledby="x-res-h"><div class="x-h"><h2 id="x-res-h">${ic("play", "sm")}<span>تابع المشاهدة</span></h2></div><div class="x-clip-row">${list.map(({ r, p }) => {
      const v = p.video || {}, po = MPVideoSources.poster(v), cap = K.postText(p).slice(0, 60), pct = Math.max(2, Math.min(100, Math.round(r.t / (r.d || 1) * 100)));
      return `<a class="x-clip" href="${v.short ? "#/clips?start=" + enc(p.id) : "#/post/" + enc(p.id)}">${po ? `<img src="${h(po)}" alt="" loading="lazy" decoding="async" width="180" height="320">` : `<span class="x-clip-ph" aria-hidden="true">${ic("play", "lg")}</span>`}<span class="d-sr">تابع المشاهدة</span>${cap ? `<span class="x-clip-cap"><bdi>${h(cap)}</bdi></span>` : ""}<span class="x-clip-dur"><bdi>${clDur(r.t)} / ${clDur(r.d)}</bdi></span><span class="x-res-bar" aria-hidden="true"><i data-w="${pct}"></i></span></a>`;
    }).join("")}</div></section>`;
  };
  async function fillClips() {
    const sec = X.root?.querySelector("#x-clips"); if (!sec) return;
    if (!CL.items || Date.now() - CL.at > 120e3) {
      try { const r = await api("GET", "/api/clips/feed?tab=foryou&limit=6"); CL.items = (r.items || []).slice(0, 6); CL.at = Date.now(); }
      catch { if (!CL.items) { sec.remove(); return; } }
    }
    const cur = X.root?.querySelector("#x-clips"); if (!cur) return;
    if (!CL.items.length) { cur.remove(); return; }
    const grid = cur.classList.contains("xl-grid"); cur.outerHTML = clipsSec(grid); autoplay();
  }
  /** the clip nearest the middle of the screen plays muted, one at a time; never with data saver or reduced motion */
  function autoplay() {
    const sec = X.root?.querySelector("#x-clips"); if (!sec || RM() || saveData() || !window.MPVideoSources) return;
    const row = sec.querySelector(".x-clip-row"); let inView = false, raf = 0, cur = null;
    const stop = () => { if (!cur) return; const v = cur.querySelector("video.xl-pv"); if (v) { v.pause(); v.remove(); } cur.classList.remove("playing"); cur = null; };
    const srcOf = (id) => { const c = (CL.items || []).find((x) => x.id === id), v = c?.video || {}; try { const p = MPVideoSources.pick(v.variants || v); return p.srcs.find((u) => !/\.m3u8(\?|$)/.test(u)) || null; } catch { return null; } };
    const pick = () => {
      raf = 0; if (!inView || !visible()) return stop();
      const mid = innerWidth / 2, midY = innerHeight / 2; let best = null, bd = 1e9;
      row.querySelectorAll("a.x-clip[data-clip]").forEach((a) => { const r = a.getBoundingClientRect(); if (r.right < 0 || r.left > innerWidth) return; const dd = Math.abs((r.left + r.right) / 2 - mid) + Math.abs((r.top + r.bottom) / 2 - midY) * 0.2; if (dd < bd) { bd = dd; best = a; } });
      if (best === cur) return; stop(); if (!best) return; const src = srcOf(best.dataset.clip); if (!src) return;
      cur = best; const v = document.createElement("video"); Object.assign(v, { muted: true, loop: true, playsInline: true, preload: "metadata", src }); v.className = "xl-pv"; v.setAttribute("aria-hidden", "true"); v.tabIndex = -1; v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
      v.addEventListener("playing", () => best.classList.add("playing"), { once: true }); best.appendChild(v); v.play().catch(() => stop());
    };
    const ask = () => { if (!raf) raf = requestAnimationFrame(pick); };
    observe([sec], (e) => { inView = e.isIntersecting && e.intersectionRatio > 0.5; ask(); }, { threshold: [0, 0.5, 0.8] });
    on(row, "scroll", ask, { passive: true }); on(window, "scroll", ask, { passive: true });
    X.off.push(stop); X.stopClip = stop;
  }

  /* ---------- articles, communities, topics ---------- */
  function articles(d) {
    if (!d.articles.length) return "";
    const tn = Object.fromEntries((d.topics || []).map((t) => [t.slug, t.title]));
    return sec("xl-arts", "book", "مقالات تستحق القراءة", "", `<div class="xl-rail">${d.articles.map((a) => { const cov = K.thumbBg(a.cover || a.media), u = S.user(a.author);
      return `<a class="x-art" href="#/post/${h(a.id)}"><span class="x-cover"${cov ? ` data-bg="${h(cov)}"` : ""} aria-hidden="true"></span><span class="x-body">${a.topic && tn[a.topic] ? `<span class="xl-ak">${h(tn[a.topic])}</span>` : ""}<b>${h(a.title || K.postText(a).slice(0, 80))}</b><small>${u ? mono(u, "sm") : ""}<span>${h(u?.name || "")}${u ? " · " : ""}${h(K.ago(a.createdAt))}</span></small></span></a>`; }).join("")}</div>`);
  }
  const role = (c) => (window.S && S.membership ? S.membership(c.id)?.role : null) || null;
  const joinBtn = (c) => { const r = role(c), mem = r && r !== "pending";
    return `<button type="button" class="xl-join${mem ? " on" : ""}" data-join="${h(c.id)}" aria-pressed="${!!mem}" aria-label="${mem ? "عضو في" : r === "pending" ? "بانتظار الموافقة على" : "انضم إلى"} ${h(c.name)}">${mem ? `${ic("check", "xs")}<span>عضو</span>` : r === "pending" ? `<span>بانتظار الموافقة</span>` : `${ic("plus", "xs")}<span>انضم</span>`}</button>`; };
  const commCard = (c) => `<div class="xl-cm" data-c="${h(c.accent || c.color || "")}"><span class="xl-cv" aria-hidden="true"></span><span class="xl-ct" aria-hidden="true">${h((c.icon || c.name || "?").trim()[0] || "?")}</span>
    <a class="xl-cl" href="#/c/${h(c.id)}"><b>${h(c.name)}</b></a><small>${num(c.members, "members")}${unit(c.members, "عضو")}</small>${c.active ? `<span class="xl-act"><i class="xl-dot" aria-hidden="true"></i>${num(c.active)}<span> نشط اليوم</span></span>` : ""}${joinBtn(c)}</div>`;
  const comms = (d, grid) => d.communities.length ? sec("xl-comms", "users", "مجتمعات نشطة", `<a href="#/communities">الدليل</a>`, `<div class="${grid ? "xl-cgrid" : "xl-rail"}">${d.communities.map(commCard).join("")}</div>`) : "";
  function joinBind(root) {
    root.querySelectorAll("[data-join]").forEach((b) => (b.onclick = async () => {
      const id = b.dataset.join, c = X.d.communities.find((x) => x.id === id), r = role(c || { id });
      if (r) { location.hash = "#/c/" + id; return; }
      if (c && c.rulesRequired && (c.rules || []).length) { location.hash = "#/c/" + id; return; } // the community page asks to accept its rules first
      b.disabled = true;
      try {
        const res = await api("POST", `/api/communities/${enc(id)}/join`, { acceptRules: true });
        const ok = res.role && res.role !== "pending";
        b.classList.toggle("on", ok); b.setAttribute("aria-pressed", String(ok)); b.setAttribute("aria-label", `${ok ? "عضو في" : "بانتظار الموافقة على"} ${c?.name || ""}`);
        b.innerHTML = ok ? `${ic("check", "xs")}<span>عضو</span>` : `<span>بانتظار الموافقة</span>`;
        anim(b, [{ transform: "scale(.86)" }, { transform: "scale(1.06)" }, { transform: "none" }], { duration: RM() ? 0 : 420 });
        try { navigator.vibrate && navigator.vibrate(10); } catch { /* no haptics */ }
        live(ok ? "انضممت إلى المجتمع" : "أُرسل طلبك إلى المشرفين");
        if (typeof refresh === "function") refresh().catch?.(() => { });
      } catch (e) { toast(e.message); } finally { b.disabled = false; }
    }));
  }
  const topicCard = (t, i) => `<div class="x-topic ${i === 0 ? "wide" : ""}" data-c="${h(t.color)}"><span class="x-emo" aria-hidden="true">${K.topicGlyph(t.slug, t.emoji)}</span>
      <a class="xl-tlk" href="#/topic/${h(t.slug)}"><b>${h(t.title)}</b><small>${t.posts7d ? nf(t.posts7d) + " منشور هذا الأسبوع" : h(t.descr)}</small></a>
      <button type="button" class="x-follow" data-ft="${h(t.slug)}" aria-pressed="${!!t.following}" aria-label="${t.following ? "إلغاء متابعة" : "متابعة"} ${h(t.title)}">${t.following ? "✓ تتابعه" : "+ تابع"}</button></div>`;
  function topicsBind(root) {
    root.querySelectorAll("[data-ft]").forEach((b) => (b.onclick = async (e) => {
      e.preventDefault(); const onF = b.getAttribute("aria-pressed") !== "true", t = X.d.topics.find((x) => x.slug === b.dataset.ft);
      try {
        await api(onF ? "PUT" : "DELETE", "/api/follows/topic/" + b.dataset.ft);
        if (t) t.following = onF; b.setAttribute("aria-pressed", String(onF)); b.textContent = onF ? "✓ تتابعه" : "+ تابع"; b.setAttribute("aria-label", `${onF ? "إلغاء متابعة" : "متابعة"} ${t?.title || ""}`);
        anim(b, [{ transform: "scale(.86)" }, { transform: "scale(1.06)" }, { transform: "none" }], { duration: RM() ? 0 : 380 });
        try { onF && navigator.vibrate && navigator.vibrate(10); } catch { /* no haptics */ }
        live(onF ? "تمت المتابعة" : "أُلغيت المتابعة"); K.loadFollows(); K.resetRanked(); X.fy = null;
      } catch (er) { toast(er.message); }
    }));
  }

  /* ---------- «لك»: endless cards from GET /api/explore/foryou ---------- */
  const fySec = () => `<section class="xl-sec xl-fy" id="xl-fy" aria-labelledby="xl-fy-h"><div class="x-h"><h2 id="xl-fy-h">${ic("sparkle", "sm")}<span>لك</span></h2></div><div class="xl-fy-l" id="xl-fy-l"></div><div class="xl-fy-s" id="xl-fy-s"><span class="xl-sk xl-sk-post" aria-hidden="true"></span></div></section>`;
  async function fyMore() {
    const F = (X.fy ||= { cursor: "0", done: false, busy: false, posts: [] }); const l = X.root?.querySelector("#xl-fy-l"); if (!l || F.busy || F.done) return;
    if (F.posts.length && !l.childElementCount) { l.innerHTML = F.posts.map(K.card).join(""); return; } // came back to the tab
    F.busy = true;
    try {
      const r = await api("GET", `/api/explore/foryou?limit=8&cursor=${enc(F.cursor)}`); K.ensureUsers(r.users);
      const cur = X.root?.querySelector("#xl-fy-l"); if (!cur) return;
      const html = r.posts.map(K.card).join(""); F.posts.push(...r.posts); F.cursor = r.nextCursor; F.done = !r.nextCursor;
      const n0 = cur.childElementCount; cur.insertAdjacentHTML("beforeend", html);
      if (!RM()) [...cur.children].slice(n0, n0 + 4).forEach((c, i) => anim(c, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: i * 70, fill: "backwards" }));
      if (F.done) { const s = X.root.querySelector("#xl-fy-s"); if (s) s.innerHTML = F.posts.length ? `<p class="xl-end muted"><span>وصلت للنهاية</span> · <a href="#/home">الرئيسية</a></p>` : `<p class="xl-end muted">تابع مواضيع ووسوماً لتمتلئ «لك».</p>`; }
    } catch { const s = X.root?.querySelector("#xl-fy-s"); if (s) s.innerHTML = `<button type="button" class="btn ghost sm" id="xl-fy-r">${ic("refresh", "sm")} إعادة المحاولة</button>`; X.root?.querySelector("#xl-fy-r")?.addEventListener("click", () => { s.innerHTML = '<span class="xl-sk xl-sk-post" aria-hidden="true"></span>'; fyMore(); }); }
    finally { F.busy = false; }
  }
  function fyBind() { const s = X.root.querySelector("#xl-fy-s"); if (!s) return; observe([s], (e) => { if (e.isIntersecting) fyMore().then(() => { const r = s.getBoundingClientRect(); if (!X.fy?.done && r.top < innerHeight + 600) fyMore(); }); }, { rootMargin: "0px 0px 700px 0px" }); }

  /* ---------- body per tab ---------- */
  function bodyHtml(d) {
    switch (X.tab) {
      case "trend": return `${sec("xl-all", "fire", `الرائج في ${h(d.location.label)}`, "", fullList(d))}${sec("xl-rise", "trendUp", "يصعد الآن", "", risingRail(d))}`;
      case "video": return `${clipsSec(true)}${resumeSec()}`;
      case "topics": return sec("xl-topics", "compass", "مواضيع لك", `<a href="#/search">كل المواضيع</a>`, `<div class="x-topics">${d.topics.map(topicCard).join("")}</div>`);
      case "comms": return comms(d, true) || `<div class="empty"><span>لا مجتمعات عامة بعد</span> · <a href="#/communities">الدليل</a></div>`;
      default: return `${hero(d)}${risingList(d).length ? sec("xl-rise", "trendUp", "يصعد الآن", `<button type="button" class="xl-link" data-to="trend">الرائج كله</button>`, risingRail(d)) : ""}${clipsSec()}${resumeSec()}${articles(d)}${comms(d)}${fySec()}`;
    }
  }
  function paintBody(fade) {
    const b = X.root?.querySelector("#xl-body"); if (!b) return;
    HERO.a?.cancel(); HERO.a = null; X.stopClip?.(); X.stopClip = null;
    b.setAttribute("aria-labelledby", "xl-t-" + X.tab); b.innerHTML = bodyHtml(X.d); paintColors(b);
    b.querySelectorAll("[data-bg]").forEach((e) => (e.style.background = e.dataset.bg)); b.querySelectorAll(".x-res-bar i[data-w]").forEach((e) => (e.style.width = e.dataset.w + "%"));
    remember_order("rise", risingList(X.d)); remember_order("list", X.d.trends);
    heroBind(); joinBind(b); topicsBind(b); drawSparks(b);
    b.querySelectorAll("[data-to]").forEach((x) => (x.onclick = () => X.goTab?.(x.dataset.to)));
    if (b.querySelector("#x-clips")) fillClips().then(autoplay); 
    if (b.querySelector("#xl-fy")) { if (X.fy && X.fy.posts.length) { b.querySelector("#xl-fy-l").innerHTML = X.fy.posts.map(K.card).join(""); } fyBind(); }
    stagger(b);
    if (fade && !RM()) anim(b, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 260 });
  }
  /** rails and sections ease in, item by item, the first time they scroll into view */
  function stagger(b) {
    if (RM()) return; const secs = [...b.querySelectorAll(".xl-sec")];
    const io = observe(secs, (e) => {
      if (!e.isIntersecting) return; io?.unobserve(e.target);
      const items = [...e.target.querySelectorAll(":scope .xl-rail > *, :scope .x-clip-row > *, :scope .x-topics > *, :scope .xl-cgrid > *, :scope .x-list > li")].slice(0, 8);
      items.forEach((it, i) => anim(it, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 460, delay: i * 70, fill: "backwards" }));
    }, { threshold: 0.12 });
  }

  /* ---------- live pulse ---------- */
  function tickNum(el, to) {
    const from = +el.dataset.n || 0; to = +to || 0; if (from === to) return; el.dataset.n = to;
    if (RM() || !visible()) { el.textContent = nf(to); return; }
    const t0 = performance.now(), D = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = nf(Math.round(from + (to - from) * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step); anim(el.parentElement, [{ transform: "none" }, { transform: "scale(1.06)" }, { transform: "none" }], { duration: 500 });
  }
  async function pulseNow() {
    if (!visible() || !X.d) return; X.pulseAt = Date.now();
    let p; try { p = await api("GET", "/api/explore/pulse" + qs()); } catch { return; }
    if (!visible() || !X.d) return; const d = X.d;
    const byTag = Object.fromEntries(p.trends.map((t) => [t.tag, t]));
    const merge = (t) => Object.assign(t, byTag[t.tag] ? { posts: byTag[t.tag].posts, unique: byTag[t.tag].unique, velocity: byTag[t.tag].velocity, momentum: byTag[t.tag].momentum, spark: byTag[t.tag].spark, delta: byTag[t.tag].delta, isNew: byTag[t.tag].isNew } : {}, p.counters[t.tag] || {});
    (d.heroes || []).forEach(merge); d.hero && merge(d.hero);
    const keep = new Map(d.trends.map((t) => [t.tag, t]));
    d.trends = p.trends.map((t) => Object.assign(keep.get(t.tag) || {}, t));
    d.rising = p.rising.map((t) => Object.assign(keep.get(t.tag) || {}, t)); d.live = p.live;
    // the hero on screen: its numbers tick to the new values
    const hs = X.root.querySelector("#xl-hero .xl-hs"); if (hs) { const t = HERO.list.find((x) => x.tag === hs.dataset.tag); if (t) hs.querySelectorAll(".xl-n[data-k]").forEach((e) => tickNum(e, t[e.dataset.k])); }
    // ranked boxes slide to their new order (FLIP)
    const rk = X.root.querySelector("#xl-rk"); if (rk) { flip(rk, risingRail(d)); remember_order("rise", risingList(d)); }
    const ls_ = X.root.querySelector("#xl-list"); if (ls_) { flip(ls_, fullList(d)); remember_order("list", d.trends); }
    // rooms badge + ticker
    const rb = X.root.querySelector("#xl-rooms"); if (rb) { const cur = rb.querySelector(".xl-n"); if (cur && p.live.rooms) tickNum(cur, p.live.rooms); else if (!!cur !== !!p.live.rooms) { rb.querySelector(".xl-live")?.remove(); if (p.live.rooms) rb.insertAdjacentHTML("beforeend", roomsBadge(p.live.rooms)); } }
    const tk = X.root.querySelector("#xl-tick"); if (tk && !tk.contains(document.activeElement)) { const tmp = document.createElement("div"); tmp.innerHTML = ticker(d); const nt = tmp.firstElementChild; if (nt) { tk.replaceWith(nt); runTicker(); } }
  }
  function startPulse() {
    every(30e3, () => { if (visible()) pulseNow(); });
    on(document, "visibilitychange", () => { heroSync(); if (!document.hidden && Date.now() - X.pulseAt > 25e3) pulseNow(); if (document.hidden) X.stopClip?.(); });
    // the realtime stream (SSE) already tells every page when something was published: pulse sooner then (at most every 10 s)
    const es = window.Remote && Remote.es; let deb = 0;
    if (es && es.addEventListener) on(es, "changed", () => { clearTimeout(deb); deb = setTimeout(() => { if (Date.now() - X.pulseAt > 10e3) pulseNow(); }, 1500); });
  }

  /* ---------- scroll: header shrinks; custom pull-to-refresh ---------- */
  function bindScroll() {
    const top = X.root.querySelector("#xl-top"); let raf = 0;
    on(window, "scroll", () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; top.classList.toggle("sm", scrollY > 24); }); }, { passive: true });
    const ptr = X.root.querySelector(".xl-ptr"); let y0 = null, pulled = 0;
    on(window, "touchstart", (e) => { y0 = scrollY <= 0 && !document.body.classList.contains("ob") && e.touches.length === 1 && !e.target.closest(".xl-rail,.x-clip-row,#xl-hero") ? e.touches[0].clientY : null; pulled = 0; }, { passive: true });
    on(window, "touchmove", (e) => { if (y0 === null) return; pulled = Math.min(130, Math.max(0, e.touches[0].clientY - y0)); if (pulled > 6) { ptr.style.opacity = Math.min(1, pulled / 80); ptr.style.transform = `translateY(${pulled * 0.55}px) rotate(${pulled * 3}deg)`; } }, { passive: true });
    on(window, "touchend", async () => {
      if (y0 === null) return; y0 = null; const go = pulled > 80; pulled = 0;
      if (!go) { anim(ptr, [{ opacity: ptr.style.opacity || 0 }, { opacity: 0 }], { duration: 160 }); ptr.style.opacity = 0; ptr.style.transform = ""; return; }
      ptr.classList.add("spin"); try { navigator.vibrate && navigator.vibrate(10); } catch { /* no haptics */ }
      try { await reload(true); } finally { ptr.classList.remove("spin"); ptr.style.opacity = 0; ptr.style.transform = ""; }
    }, { passive: true });
  }

  /* ---------- lifecycle ---------- */
  function teardown() {
    X.off.splice(0).forEach((f) => { try { f(); } catch { /* gone */ } }); X.io.splice(0).forEach((o) => o.disconnect());
    HERO.a?.cancel(); HERO.a = null; X.stopClip = null; document.documentElement.classList.remove("xl-on");
  }
  addEventListener("hashchange", () => { if (!isHere() && X.root) { teardown(); X.root = null; } });
  async function reload(keepTab) {
    let d; try { d = await api("GET", "/api/explore" + qs()); } catch (e) { if (!keepTab) toast(e.message); return; }
    if (!isHere()) return; X.d = d; X.at = Date.now(); K.ensureUsers(d.users); X.fy = null; CL.at = 0; render(false);
  }
  function render(first) {
    teardown(); const d = X.d;
    view.innerHTML = `<div class="wrap xl" data-tab="${X.tab}"><div class="xl-ptr" aria-hidden="true">${ic("refresh")}</div>${header(d)}<div class="xl-pad">${ticker(d)}${chips(d)}<div id="xl-body" role="tabpanel" aria-labelledby="xl-t-${X.tab}"></div></div></div>`;
    X.root = view.firstElementChild; document.documentElement.classList.add("xl-on");
    bindSearch(); bindLocs(); bindTabs(); paintBody(false); runTicker(); bindScroll(); startPulse();
    if (first && !RM()) anim(X.root.querySelector(".xl-pad"), [{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
  }
  async function view_() {
    if (!K.online()) return Views.explore();
    // the same page re-rendered by a store refresh (realtime «changed», the core pull-to-refresh): keep the live page, pulse it
    if (X.root && X.root.isConnected && view.contains(X.root) && X.d) { pulseNow(); return; }
    if (X.d && Date.now() - X.at < 90e3) { render(false); if (Date.now() - X.pulseAt > 15e3) pulseNow(); return; } // back from a tag / post: instant
    view.innerHTML = skeleton();
    let d; try { d = await api("GET", "/api/explore" + qs()); } catch (e) { if (!isHere()) return; view.innerHTML = `<div class="wrap">${K.errBox(e.message, true)}</div>`; return K.bindRetry(view_); }
    if (!isHere()) return;
    X.d = d; X.at = Date.now(); X.pulseAt = Date.now(); K.ensureUsers(d.users); render(true);
  }

  MPRoutes.extend(() => ({ explore: () => view_() }));
  window.MPExplore = { view: view_, state: () => ({ tab: X.tab, scope: X.scope, data: X.d, hero: HERO.i }), pulse: () => pulseNow(), tab: (k) => X.goTab?.(k) };
})();
