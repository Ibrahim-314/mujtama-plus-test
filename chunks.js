/* On-demand feature chunks (v2.5, discovery added in v2.6). In production the build splits scripts marked data-chunk into
 * their own hashed files (window.__CHUNKS); routes that need a chunk load it first, then render.
 * In development every script is already on the page, so nothing is fetched. */
(function Chunks() {
  try { const c = localStorage.getItem("mp.ui"); if (c) { const s = document.createElement("style"); s.id = "mp-ui"; s.textContent = c; document.head.append(s); } } catch { } // phase 44: saved theme/density/nav before first render
  const ROUTES = { communities: ["c", "cmod", "cset", "chealth", "wiki", "join", "event", "events", "communities", "feed"],
    discovery: ["search", "explore", "topic", "tag", "library", "collection", "sc", "lists", "list", "digest", "feedprefs"],
    comms: ["messages", "chat", "chatinfo", "newgroup", "safety", "e2ee", "devices", "message-requests"],
    notify: ["notifications", "notifsettings", "nsettings", "emailprefs", "email-prefs", "unsubscribe", "reset"],
    compliance: ["mydata", "my-reports", "account-log", "legal", "transparency", "compliance", "decisions"],
    pi: ["wallet", "receipt", "admin"],
    tips: ["support", "supporting", "creator", "earnings", "admin/tips"],
    paid: ["me/purchases", "me/paid-posts", "admin/paid"], // v2.149.5: these screens drew the profile / admin hub first, then swapped
    market: ["market", "admin/market"],
    ads: ["ads", "admin/ads", "settings/ads"],
    ai: ["ai", "settings/translate"],
    i18n: ["i18n", "admin/i18n", "settings/language"],
    a11y: ["a11y", "accessibility", "admin/a11y", "settings/display"],
    prefs: ["appearance", "settings/appearance"],
    wellbeing: ["wellbeing"],
    transfers: ["transfers", "admin/pi-activation", "admin/activation", "admin/transfers"],
    subs: ["subs", "subscribers"],
    secx: ["security", "status", "admin/security", "privacy", "message-requests", "verify", "trust", "orgs", "org"],
    econ: ["admin/pricing", "admin/revenue"],
    digital: ["digital", "purchases", "admin/digital"],
    beta: ["beta", "admin/beta"],
    points: ["points", "leaderboard", "admin/points"],
    finance: ["statement", "invoice", "annual", "finance-report", "admin/finance"],
    canalytics: ["analytics"],
    nearby: ["nearby", "place", "places", "cities", "city"],
    study: ["study"],
    series: ["scheduled", "drafts", "series"],
    biz: ["biz"],
    courses: ["courses", "course"],
    collabs: ["collabs"],
    hijri: ["hijri", "season", "admin/hijri"],
    certs: ["exams", "exam", "attempt", "certificates", "cert", "verify-cert", "mentor-certs"],
    mentor: ["mentors", "mentor", "msession", "mentoring"],
    vcreators: ["creator-program", "fund", "admin/creator-program"],
    charity: ["giving", "campaign", "organisation", "opportunity", "admin/charity"],
    knowledge: ["knowledge", "kb", "admin/knowledge"],
    work: ["cv", "talent", "jobs", "job", "application", "contracts", "contract", "admin/contracts"]
  };
  ROUTES.feat = ["u", "me"]; // v2.149.1: profile v3 styles ride feat.css — a cold profile waits on the skeleton, never paints the old layout
  ROUTES.membership = ["membership"]; // v2.156: Free / Plus membership page (membership-ui.js)
  ROUTES.mjt = ["mjt", "rewards", "reputation"]; // v2.167: the MJT admin pages (#/admin/mjt, rewards, mjt-services, mjt-safety, mjt-review, mjt-reputation, mjt-economy) were removed — values are fixed in server/config/app-defaults.js
  ROUTES.proreviews = ["reviews"]; // v2.167: #/admin/reviews removed — // v2.46 phase 80: professional reputation (proreviews-ui.js + proreviews.css), loads after the work chunk
  ROUTES.teams = ["teams", "team"]; // v2.45 phase 79: teams & projects (teams-ui.js + teams.css), loads after the work chunk
  ROUTES.creation = ["studio", "rooms", "room"]; // v2.42: studio + live rooms screens (creation-ui.js) with creation.css
  // v2.51: chunks that used to arrive only through the eager preload now also load when their own route opens (guests no longer preload them)
  ROUTES.cadmin = ["cadmin", "cappeal"]; // v2.57: community admin panel (cadmin-ui.js + cadmin.css), after the communities chunk (hosts its screens)
  ROUTES.hubs = ["mjt", "wallet", "transfers", "statement", "earnings", "supporting", "studio", "analytics", "drafts", "scheduled", "series", "collabs", "creator-program", "fund", "jobs", "cv", "talent", "contracts", "teams", "reviews", "biz", "courses", "mentors", "knowledge", "study", "exams", "certificates", "security", "privacy", "protection", "mydata", "my-reports", "account-log", "wellbeing", "help", "faq", "tickets", "policies", "legal", "about", "menu"]; // v2.168: the hub tab row (hubs-ui.js) on every screen of a hub + «المزيد» (loads after the screen's own chunk)
  ROUTES.menu = ["menu"]; // v2.52: «المزيد» hub (menu-ui.js + menu.css), after the feat chunk for its icons
  ROUTES.aihub = ["aihub", "admin/aihub"]; // v2.77: «مركز الذكاء» — link your own AI account (aihub-ui.js + aihub.css), after the feat chunk for its icons
  ROUTES.nabd = ["city"]; // v2.105 «نبض النواة»: the Godot game (nabd/nabd-ui.js) owns bare #/city; #/city/<name> stays nearby
  ROUTES.clips = ["shorts", "clips"]; // v2.71: «لقطات» full-screen view (clips-ui.js + clips.css); core keeps the route + MPPlayer
  ROUTES.v12x = ["series", "events", "event", "lists", "list", "interests", "trends", "admin", "decisions", "owner"]; // v2.167 + «لوحة المالك» #/owner (owner-ui.js) // v2.81: the v1.2 screens (v12-screens.js) left the core bundle
  ROUTES.setx = ["settings"]; // v2.81: the settings hub (settings-hub.js) left the core bundle
  ROUTES.launch = ["faq", "tickets", "ambassadors", "waitlist", "about", "staff"]; ROUTES.pwa = ["share", "app", "versions"];
  const loaded = {}, pending = {}, cssDone = {}, cssPend = {};
  const FEAT = "market nearby study series biz courses collabs hijri certs mentor vcreators charity knowledge work teams proreviews mjt canalytics points creation communities tips transfers ads dev digital subs wellbeing menu cadmin aihub".split(" ");
  const has = (n) => !!((window.__CHUNKS || {})[n] || (window.__CSS || {})[n]);
  /* v2.32 lazy CSS: a chunk's stylesheet (window.__CSS[name]) is fetched with its JS, and the screen renders only after both
   * arrived, so a module never paints unstyled. A failed stylesheet does not block the screen. */
  function css(name) {
    const href = (window.__CSS || {})[name]; if (!href || cssDone[name]) return Promise.resolve();
    return cssPend[name] ||= new Promise((res) => { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; l.onload = () => { cssDone[name] = true; res(); }; l.onerror = () => { delete cssPend[name]; res(); }; document.head.appendChild(l); });
  }
  const failed = {}; // v2.55: chunks whose script failed to load (the not-found guard below then lets the 404 through)
  function load(name) {
    if (name === "paid" && !loaded.tips && has("tips")) return load("tips").then(() => load("paid")); // v2.149.5: paid wraps MPTips (it used to arrive only through the tips chunk)
    if (name === "tips" && !loaded.pi && (window.__CHUNKS || {}).pi) return load("pi").then(() => load("tips")); // phase 37: tips wraps the pi routes + pay flow
    if (name === "comms" && !loaded["comms-core"] && (window.__CHUNKS || {})["comms-core"]) return load("comms-core").then(() => load("comms")); // the screens need MPComms first
    if (FEAT.includes(name) && !loaded.feat && has("feat")) return load("feat").then(() => load(name)); // v2.34: shared icons + module styles first
    if ((name === "teams" || name === "proreviews") && !loaded.work && has("work")) return load("work").then(() => load(name)); // v2.45: reuses the wk-* styles
    if (name === "cadmin" && !loaded.communities && has("communities")) return load("communities").then(() => load("cadmin")); // v2.57: the panel hosts the moderation/health/channels screens
    if (name === "composer" && !loaded.composercore && has("composercore")) return load("composercore").then(() => load("composer")); // v2.50: both editors share the core
    // v2.149.2: the settings hub waits (max 2.5 s) for the chunks that add its rows (age/family, notifications, Pi/tips); v2.149.6: + paid, ai/beta, launch (FAQ, tickets, ambassadors), developers, ads, secx (#/security, the anchor of the privacy/verify/orgs/tour rows) — their rows filled «المساعدة» one by one (CLS 0.24), so it paints once instead of being redrawn three times
    if (name === "setx" && !load.sx && has("setx")) { load.sx = 1; const w = (n) => load(n).catch(() => { }); return Promise.race([Promise.all([w("minorscore").then(() => w("minors")), w("notify"), w("tips").then(() => w("paid")), w("ai").then(() => w("beta")), w("launch"), w("dev"), w("ads"), w("secx")]), new Promise((r) => setTimeout(r, 2500))]).then(() => load("setx")); }
    const src = (window.__CHUNKS || {})[name]; if (loaded[name] || !has(name)) return Promise.resolve();
    // stylesheet first: a chunk may enhance the current screen as soon as its script runs
    return pending[name] ||= css(name).then(() => src && new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.dataset.chunk = name; s.onload = res; s.onerror = () => { delete pending[name]; failed[name] = true; rej(new Error("chunk " + name)); }; document.head.appendChild(s); })).then(() => { loaded[name] = true; });
  }
  window.MPChunks = { load, loaded, reroute: (n) => rerouteAfter([].concat(n)), lang: () => langGate }; // lang(): the saved English catalogue still loading (the sign-in gate waits on it too)
  /* v2.149.2 «ولا ومضة»: a saved English UI fetches its whole catalogue (three parts + the language module) in parallel at boot,
   * and screens wait on the loading skeleton until it is in, so a cold open never paints Arabic text first (it used to for
   * ~1.5 s: language module → catalogue → its two halves → the server's overrides, one after another) */
  let langGate = null;
  { let L = null; try { const k = JSON.parse(localStorage.getItem("mp.shell") || "null"); if (k && k.l) L = k.l; } catch { /* private mode */ }
    if (!L && typeof DB !== "undefined" && DB.settings) L = DB.settings.lang;
    if (L === "en" && has("i18n-en")) { const t = new Promise((res) => setTimeout(res, 4000)); langGate = Promise.race([t, Promise.all(["i18n-en", "i18n-enplus", "i18n-enextra", "i18n"].map((n) => load(n).catch(() => { })))]).then(() => { langGate = null; }); } }
  // v2.52: the hub is one tap away for every signed-in member — warm it (and the feat icons it uses) once the first screen is idle
  if (window.MPSession) MPSession.whenIn(() => (window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 3000 }) : (f) => setTimeout(f, 1500))(() => load("menu").catch(() => { })));
  /* v2.51: guests (auth screen) do not preload feature chunks — a guest only downloads what its screen needs (the route's own
   * chunk, accessibility, the age field + invite code of the sign-up form, the app-install helper, and Pi sign-in when Pi is enabled).
   * Everything else warms up exactly as before, right after sign-in (MPSession "in"; offline demo mode counts as signed in). */
  const whenIn = (fn) => (window.MPSession ? MPSession.whenIn(fn) : fn());
  const idle = (timeout, ms) => (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout }) : setTimeout(f, ms));
  /* v2.81: one re-route per landing chunk — the route() wrapper and the hashchange ensure() both asked for one, so the
   * first visit to every lazy screen rendered it twice */
  const rr = {};
  // the operations row comes from /ops-ui.js (served by the API, injected by the pi chunk for admins): the hub waits for it too
  const admOps = () => (window.MPOps ? Promise.resolve() : new Promise((res) => { let s = document.getElementById("ops-js"); if (!s) { s = Object.assign(document.createElement("script"), { id: "ops-js", src: "/ops-ui.js" }); document.head.appendChild(s); } s.addEventListener("load", res); s.addEventListener("error", res); }));
  const ADM_HUB = ["pi", "tips", "paid", "ads", "ai", "aihub", "i18n", "launch", "market", "transfers", "discovery"]; let admGate = null, admDone = false;
  const POST_DECOR = ["protcore", "protection", "ai", "assistant", "tips", "series", "discovery"]; let postGate = null, postDone = false; // v2.149.6: modules that decorate a post page // v2.149.5: modules that add a row to the #/admin hub
  /* v2.188.1 «شاشة المركز ترسم مرة»: «hubs» only DECORATES a screen in place (its MutationObserver adds the hub's tab row whenever
   * #view changes) — but as one more ROUTES entry it counted as a landing chunk, so the first visit to a hub screen (#/mjt, #/wallet,
   * #/transfers, #/jobs …) rendered the screen when its own chunk landed and AGAIN when hubs landed. The second render put the
   * skeleton back, refetched, lost the scroll position and threw away whatever the first one was showing (jobs-nav,
   * mjt-services-v2161 and transfers failed intermittently in the full E2E run). Now a route waits for ALL its missing chunks
   * together and renders once; a decorator that is all a screen already on show lacks just loads (it paints in place). */
  const DECOR = new Set(["hubs"]);
  const rerouteAfter = (names) => { const k = names.join("+"); return (rr[k] ||= Promise.all(names.map((n) => (DECOR.has(n) ? load(n).catch(() => { }) : load(n)))).then(() => { delete rr[k]; route(); }, (e) => { delete rr[k]; throw e; })); };
  const _route = route;
  route = function () {
    const self = this, args = arguments;
    /* v2.149.2: a chunk that lands before the account has loaded (/api/bootstrap) re-routed with an empty store, so a cold
     * #/shorts showed the welcome/onboarding screen (and hid the bottom bar) for ~150 ms. Until the session is known the
     * skeleton stays; sync.js start() routes once the account is in. */
    if (window.__deferRoute && window.MPSession && MPSession.state === "unknown") return;
    if (langGate) { if (typeof view !== "undefined" && view && !view.querySelector(".skel")) view.innerHTML = `<div class="wrap" aria-busy="true" aria-label="Loading…"><div class="skel"></div><div class="skel"></div></div>`; if (!langGate.r) langGate.r = langGate.then(() => route()); return; }
    /* v2.149.5 «الإدارة ترسم مرة»: ten modules add their shortcut to the #/admin hub from their own route hook. A cold #/admin drew the
     * hub before they landed, so their rows popped in one by one (CLS 0.54) or never appeared at all until the next visit. The
     * hub waits (max 3 s, once) on the loading skeleton until those modules are in, then draws once with every row. */
    if (!admDone && /^#\/admin\/?$/.test(location.hash.split("?")[0]) && typeof DB !== "undefined" && DB.isAdmin && ADM_HUB.some((n) => has(n) && !loaded[n] && !failed[n])) {
      if (typeof view !== "undefined" && view && !view.querySelector(".skel")) view.innerHTML = `<div class="wrap" aria-busy="true" aria-label="جارٍ التحميل…"><div class="skel"></div><div class="skel"></div></div>`;
      admGate ||= Promise.race([Promise.all([...ADM_HUB.map((n) => load(n).catch(() => { })), admOps(), load("launch").then(() => window.MPLaunch?.config?.()).catch(() => { })]), new Promise((r) => setTimeout(r, 3000))]).then(() => { admDone = true; admGate = null; route(); });
      return;
    }
    /* v2.149.6 «المنشور يرسم مرة»: a cold post page drew the post before the modules that decorate it (the safety 🛡 button from
     * protection, the translate button from ai, tip/series rows) had landed; ~0.4–0.9 s later the «⋯» slot was taken by the
     * shield and the author line shrank (220 → 173 px). The post waits (max 1.5 s, once) on the skeleton until they are in. */
    if (!postDone && /^#\/post\//.test(location.hash) && !(window.MPSession && !MPSession.signedIn()) && POST_DECOR.some((n) => has(n) && !loaded[n] && !failed[n])) {
      if (typeof view !== "undefined" && view && !view.querySelector(".skel")) view.innerHTML = `<div class="wrap" aria-busy="true" aria-label="جارٍ التحميل…"><div class="skel"></div><div class="skel"></div></div>`;
      const w = (n) => load(n).catch(() => { });
      postGate ||= Promise.race([Promise.all([w("protcore").then(() => w("protection")), w("ai").then(() => w("assistant")), w("tips"), w("series"), w("discovery").then(() => w("post"))]), new Promise((r) => setTimeout(r, 1500))]).then(() => { postDone = true; postGate = null; route(); });
      return;
    }
    const all = needAll();
    /* v2.81 («first clip opens twice»): a chunk ends with its own «if this is my route, route()» for development. In
     * production that call ran while the chunk was still executing, so it painted the skeleton and queued a second render
     * beside the loader's own re-route: the screen (the clips viewer, its first video) was built twice. While a chunk this
     * route needs is executing, its self-route is a no-op — the loader re-routes exactly once when they have all landed. */
    const cs = document.currentScript; if (all.length && cs && cs.dataset && all.includes(cs.dataset.chunk)) return;
    if (!all.length) return _route.apply(self, args);
    // v2.188.1: only a decorator is missing and this screen is already on show (a re-render): draw it now, the decorator paints in place
    if (all.every((n) => DECOR.has(n)) && typeof view !== "undefined" && view && view._route === (location.hash.replace(/^#\/?/, "").split("?")[0] || "home")) { all.forEach((n) => load(n).catch(() => { })); return _route.apply(self, args); }
    if (typeof view !== "undefined" && view) view.innerHTML = `<div class="wrap" aria-busy="true" aria-label="جارٍ التحميل…"><div class="skel"></div><div class="skel"></div></div>`;
    rerouteAfter(all).then(null, () => _route.apply(self, args));
  };
  // the app's own hashchange listener and first render may hold the original route(): make sure a
  // route that needs a chunk re-renders once the chunk arrives
  // a two-segment route ("admin/market") wins over its first segment ("admin")
  const needAll = () => { const s = location.hash.slice(2).split("?")[0].split("/"), r = [s[0] + "/" + s[1], s[0] || "home"].find(x => Object.values(ROUTES).some(l => l.includes(x))); return Object.keys(ROUTES).filter(n => ROUTES[n].includes(r) && has(n) && !loaded[n]); };
  const needFor = () => needAll()[0];
  // on a hashchange the app's own listener has already drawn the screen when only a decorator is missing: load it, no second render
  const ensure = () => { const all = needAll(); if (!all.length) return; if (all.every((n) => DECOR.has(n))) all.forEach((n) => load(n).catch(() => { })); else rerouteAfter(all).catch(() => { }); };
  /* v2.55: the app's own hashchange listener runs the original route() first; for a screen whose chunk is still on its way
   * that drew «الصفحة غير موجودة» until the chunk arrived (a 404 flash, and a race in nav-routes.e2e). Show the loading
   * skeleton instead while a chunk for this route is pending; ensure() re-renders once it lands. */
  /* v2.149.2: the trust & safety, minors and calls screens load through their own chains (below), not ROUTES; a cold open of
   * #/integrity or #/calls drew «الصفحة غير موجودة» for ~0.5 s before the screen. While their chunk is on its way: skeleton. */
  const LATE = { integrity: ["help", "policies", "protection", "integrity", "investigation", "investigations", "inv-user"], minors: ["age", "family", "urgent", "safety-cases"], callsui: ["calls"] };
  const lateRoute = () => { const r = (location.hash.split("/")[1] || "").split("?")[0]; return Object.keys(LATE).some((n) => LATE[n].includes(r) && has(n === "integrity" ? "protection" : n) && !loaded[n] && !failed[n]); };
  if (typeof Views !== "undefined" && Views.notFound) { const _nf = Views.notFound; Views.notFound = function () { const n = needFor(); if (((n && !failed[n]) || lateRoute()) && typeof view !== "undefined" && view) { view.innerHTML = `<div class="wrap" aria-busy="true" aria-label="جارٍ التحميل…"><div class="skel"></div><div class="skel"></div></div>`; return; } return _nf.apply(this, arguments); }; }
  addEventListener("hashchange", ensure); ensure();
  // v2.155: the Home hub (homehub-ui.js) loads as soon as the account is in; if it fails, its reserved slot goes away
  whenIn(() => load("homehub").catch(() => { window.MPHubFailed = 1; document.getElementById("hub-slot")?.remove(); }));
  // warm both chunks when the browser is idle so the first tap is instant; the discovery chunk also
  // enhances Home (feed tabs, caught-up marker, digest) and post pages (summary card) in place once loaded
  whenIn(() => (window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(() => load("composer").catch(() => { }).then(() => load("discovery")).catch(() => { }).then(() => load("communities")).catch(() => { }).then(() => load("comms")).catch(() => { }).then(() => load("notify")).catch(() => { }).then(() => load("compliance")).catch(() => { }))); // notify-ui also shows in-app toasts
  // v2.61: page help «؟» (help-ui.js + help.css, registry help-content.js) — tiny, warmed once the first screen is idle
  // v2.149.2: on a signed-in device (html.mp-me) it loads at boot, so the «i» is there with the screen's first paint instead of popping in ~1 s later on every inner page
  (document.documentElement.classList.contains("mp-me") ? (f) => f() : (f) => whenIn(() => idle(2000, 400)(f)))(() => { load("help").catch(() => { }); if (document.documentElement.classList.contains("mp-me")) load("helpcontent").catch(() => { }); });
  whenIn(() => idle(4000, 2000)(() => load("v12x").catch(() => { }).then(() => load("setx")).catch(() => { }))); // v2.81: the v1.2 screens (lists, events, admin…) warm once idle, so the first tap stays instant
  /* v2.149.3: a late chain (safety, minors, calls) re-routes when it lands so a screen that waited for it gets drawn. A screen its
   * own chunk already drew (#/security comes from secx, long before the safety chain lands ~1 s later) was redrawn from its
   * skeleton — the whole page flashed back to grey bars and rebuilt (en 390 cold). Re-route only while the view is still the
   * loader's skeleton or the 404 page. */
  const waiting = () => typeof view === "undefined" || !view || !!view.querySelector(':scope > .wrap[aria-busy="true"], :scope > .nf-page') || !view.firstElementChild;
  // calls (phase 30): the engine ("calls", calls-core.js) must be listening before the first ring, so it loads
  // early, then the call screens ("callsui"); #/calls (history) waits for both
  // phase 32/33: trust & safety screens + post safety menu load right after first paint (kept out of the core budget)
  (function safetyChunks() {
    const R = ["help", "policies", "protection", "integrity", "investigation", "investigations", "inv-user", "security"];
    const want = () => R.includes((location.hash.split("/")[1] || "").split("?")[0]);
    const go = () => load("protcore").then(() => load("protection")).then(() => load("integrity")).then(() => { if (want() && waiting()) route(); }).catch(() => { });
    addEventListener("hashchange", () => { if (want() && (window.__CHUNKS || {}).protection && !loaded.integrity) go(); });
    whenIn(() => (window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 600 }) : (f) => setTimeout(f, 200))(go));
  })();
  // phase 35: minors-core (rules) then minors-ui (cover, age gate field, #/age #/family #/urgent #/safety-cases)
  (function minorsChunks() {
    const R = ["age", "family", "urgent", "safety-cases"];
    const want = () => R.includes((location.hash.split("/")[1] || "").split("?")[0]);
    const go = () => load("minorscore").then(() => load("minors")).then(() => { if (want() && waiting()) route(); }).catch(() => { });
    addEventListener("hashchange", () => { if (want() && (window.__CHUNKS || {}).minors && !loaded.minors) go(); });
    (window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 800 }) : (f) => setTimeout(f, 300))(go);
  })();
  // phase 36: Pi screens + sign-in/settings/pay button load right after first paint (auth screen needs it early); phase 45: wellbeing first (usage tracker, count hiding)
  (window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 400 }) : (f) => setTimeout(f, 100))(() => load("a11y").catch(() => { })); // phase 43: keyboard/screen-reader fixes for everyone
  whenIn(() => (window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 700 }) : (f) => setTimeout(f, 250))(() => load("wellbeing").catch(() => { }).then(() => load("tips")).catch(() => { }).then(() => load("ads")).catch(() => { }).then(() => load("i18n")).catch(() => { }).then(() => load("ai")).catch(() => { }).then(() => load("prefs")).catch(() => { }).then(() => load("transfers")).catch(() => { }).then(() => load("attn")).catch(() => { })));
  // v2.149.13 «بوابة Pi»: a device not signed in last time fetches the sign-in screen chunk right away (it renders after /api/bootstrap answers 401)
  if (!document.documentElement.classList.contains("mp-me")) load("gate").catch(() => { });
  // guests: the sign-up helpers (launch: invite/referral code carried into sign-up, about/waitlist/help landings), the app-install
  // helper (was riding on the notify chunk) and, only when Pi sign-in/payments are on, the Pi chunk (its button on the auth screen)
  idle(1200, 600)(() => { if (window.MPSession && MPSession.signedIn()) return; load("launch").catch(() => { }); load("pwa").catch(() => { }); if (typeof PiAdapter !== "undefined") PiAdapter.config().then((c) => { if (c && (c.authEnabled ?? c.enabled) && !(window.MPSession && MPSession.signedIn())) load("pi").catch(() => { }); }).catch(() => { }); });
  if (location.pathname === "/about" && !location.hash) load("launch").catch(() => { }); // /about landing (launch-ui rewrites it to #/about)
  { const sp = () => { if (/^#\/post\//.test(location.hash)) load("series").catch(() => { }); }; addEventListener("hashchange", sp); sp(); } // phase 62: series nav on post pages // phase 61: attention beacon
  if (typeof DB !== "undefined" && DB.settings && DB.settings.lang && DB.settings.lang !== "ar") load("i18n").catch(() => { }); if (typeof DB !== "undefined" && DB.settings && DB.settings.hijri) (window.requestIdleCallback || setTimeout)(() => load("hijri").catch(() => { })); // phase 68: Hijri labels with sighting overrides // phase 41: non-Arabic UI right away // phase 37: "tips" pulls "pi" first (tip buttons, #/me/supporting, #/admin/tips)
  (function callsChunks() {
    const want = () => (location.hash.split("/")[1] || "").split("?")[0] === "calls";
    const go = () => load("calls").then(() => load("callsui")).then(() => { if (want() && waiting()) route(); }).catch(() => { });
    addEventListener("hashchange", () => { if (want() && (window.__CHUNKS || {}).callsui && !loaded.callsui) go(); });
    whenIn(() => (window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 800))(go));
  })();
})();
