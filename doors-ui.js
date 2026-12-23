/* =====================================================================
 * v2.178: six doors (+ «أدوات وشفافية»), shown in the feed as one segmented directory (الكل = door rows, a door = its pages as an
 *   icon grid); the hub is a hero band, the door switcher and a grid of page cards.
 * مجتمع بلس — v2.176 «أبواب الاكتشاف» (doors-ui.js + doors.css), the lazy sub-chunk «doors» of «explore»: 0 bytes in the core
 * bundle and in the explore chunk. Layout = Explore phase-6 mockup A. Information architecture: the discovery pages that sat in
 * «المزيد» now live in five Explore doors — the pages and their routes are unchanged; a door only links to them.
 *   • the section «أبواب الاكتشاف» in the Explore feed, right under «يحدث الآن» (MPDoors.html — inside «نبض الآن» when it is
 *     shown, on its own otherwise): five arched photo doors, each with the icons of its pages and a live hint read from
 *     GET /api/explore/doors (real counts only; no count → no hint);
 *   • #/explore/door/<theme> — the door's hub in the album style: back arrow + breadcrumb, the door's cover, big page cards (icon,
 *     the «المزيد» catalogue's name and description, the hint) that open each page's EXISTING route, and a row of the other doors;
 *   • #/explore/doors — Explore, scrolled to the doors (the «انتقل إلى استكشف» row of «المزيد» opens it);
 *   • MPDoors.match(q) — the Explore search bar also finds these pages by name (Arabic-normalised, English names too).
 * Names and descriptions are the menu catalogue's own (menu-ui.js CATS). No prices of any kind. Motion: transform only;
 * «تقليل الحركة» (system or a11y) turns it off.
 * ===================================================================== */
(function Doors() {
  if (window.MPDoors) return;
  const DK = () => window.MPDiscovery && MPDiscovery.kit, XK = () => window.MPExplore && MPExplore.kit;
  const h = (s) => DK().h(s), api = (...a) => DK().api(...a);
  const EN = () => XK().EN(), T = (a, e) => XK().T(a, e), RM = () => XK().RM();
  const xic = (n, c) => XK().ic(n, c);
  const ic = (n, c = "") => `<svg class="xbi${c ? " " + c : ""}" aria-hidden="true" focusable="false"><use href="#xdi-${n}"/></svg>`;
  const tr = (x) => (window.MPI18n && MPI18n.t ? MPI18n.t(x) : x);
  const G = { hints: null, at: 0, key: null, prev: null };

  (function sprite() {
    if (document.getElementById("xdi-sprite")) return;
    const s = `<symbol id="xdi-brief" viewBox="0 0 24 24"><path d="M3.5 8h17v10.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" class="xf xf35"/><path d="M5 7.5h14a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 5 7.5zM9 7.5V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5v2M3.5 12.5h17" class="xs"/><circle cx="12" cy="12.6" r="1.3" class="xg"/></symbol><symbol id="xdi-cap" viewBox="0 0 24 24"><path d="M12 4.5 2.5 9 12 13.5 21.5 9z" class="xf"/><path d="M12 4.5 2.5 9 12 13.5 21.5 9zM6.5 11v4.5c1.5 1.6 3.4 2.4 5.5 2.4s4-.8 5.5-2.4V11M21.5 9v5.5" class="xs"/></symbol><symbol id="xdi-bulb" viewBox="0 0 24 24"><path d="M12 3.5a6 6 0 0 1 3.6 10.8c-.7.6-1.1 1.4-1.1 2.2v.5h-5v-.5c0-.8-.4-1.6-1.1-2.2A6 6 0 0 1 12 3.5z" class="xf"/><path d="M12 3.5a6 6 0 0 1 3.6 10.8c-.7.6-1.1 1.4-1.1 2.2v.5h-5v-.5c0-.8-.4-1.6-1.1-2.2A6 6 0 0 1 12 3.5zM9.8 19.5h4.4M10.6 21.5h2.8" class="xs"/></symbol><symbol id="xdi-book" viewBox="0 0 24 24"><path d="M5 4.5h11.5a1.5 1.5 0 0 1 1.5 1.5v14H6.5A1.5 1.5 0 0 1 5 18.5z" class="xf xf35"/><path d="M5 18.5v-13A1 1 0 0 1 6 4.5h11a1 1 0 0 1 1 1V17H6.5A1.5 1.5 0 0 0 5 18.5 1.5 1.5 0 0 0 6.5 20H18M9 8.5h5.5M9 11.5h3.5" class="xs"/></symbol><symbol id="xdi-users" viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.2" class="xf"/><circle cx="9" cy="8.5" r="3.2" class="xs"/><path d="M3 19.5c.5-3.2 3-5 6-5s5.5 1.8 6 5M15.5 5.5a3 3 0 0 1 0 6M17.5 14.6c2 .6 3.2 2.3 3.5 4.9" class="xs"/></symbol><symbol id="xdi-doc" viewBox="0 0 24 24"><path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20z" class="xf xf35"/><path d="M7 3.5h7l4 4V19.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1zM14 3.5v4h4M9 12h6M9 15.5h4.5" class="xs"/></symbol><symbol id="xdi-cal" viewBox="0 0 24 24"><path d="M4 9.5h16v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" class="xf"/><path d="M6 5h12a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 9.5h16M8.5 3v4M15.5 3v4" class="xs"/><circle cx="8.5" cy="14" r="1.1" class="xg"/><circle cx="12" cy="14" r="1.1" class="xg"/></symbol><symbol id="xdi-mic" viewBox="0 0 24 24"><path d="M9 4.5a3 3 0 0 1 6 0v6.5a3 3 0 0 1-6 0z" class="xf"/><path d="M9 4.5a3 3 0 0 1 6 0v6.5a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" class="xs"/></symbol><symbol id="xdi-hand" viewBox="0 0 24 24"><path d="M7 13V7.5a1.5 1.5 0 0 1 3 0V12V5.5a1.5 1.5 0 0 1 3 0V12V6.5a1.5 1.5 0 0 1 3 0V13l.6-1.4a1.5 1.5 0 0 1 2.7 1.3L17 18.5a4 4 0 0 1-3.7 2.5h-2.6A4 4 0 0 1 7 17z" class="xf"/><path d="M7 13V7.5a1.5 1.5 0 0 1 3 0V12V5.5a1.5 1.5 0 0 1 3 0V12V6.5a1.5 1.5 0 0 1 3 0V13l.6-1.4a1.5 1.5 0 0 1 2.7 1.3L17 18.5a4 4 0 0 1-3.7 2.5h-2.6A4 4 0 0 1 7 17z" class="xs"/></symbol><symbol id="xdi-medal" viewBox="0 0 24 24"><path d="M8 3.5l3 6M16 3.5l-3 6" class="xs"/><circle cx="12" cy="15" r="5.2" class="xf"/><circle cx="12" cy="15" r="5.2" class="xs"/><path d="M9.60 13.88Q12.00 13.33 14.40 13.71M10.99 13.66L10.61 17.24M12.86 13.57V16.21Q12.86 17.26 13.97 16.83" class="xs xs16"/></symbol><symbol id="xdi-trophy" viewBox="0 0 24 24"><path d="M7 4.5h10v4.5a5 5 0 0 1-10 0z" class="xf"/><path d="M7 4.5h10v4.5a5 5 0 0 1-10 0zM7 6.5H4.6a3 3 0 0 0 3 3.6M17 6.5h2.4a3 3 0 0 1-3 3.6M12 14v3.2M9.3 17.2h5.4l.6 3H8.7z" class="xs"/><circle cx="12" cy="8.6" r="1.3" class="xg"/></symbol><symbol id="xdi-mapPin" viewBox="0 0 24 24"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" class="xf"/><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" class="xs"/><circle cx="12" cy="10" r="2.4" class="xs"/></symbol><symbol id="xdi-building" viewBox="0 0 24 24"><path d="M5 20V6.5L12 3.5v16.5z" class="xf"/><path d="M5 20V6.5L12 3.5V20M12 9h6.5a.5.5 0 0 1 .5.5V20M3 20h18M8 8.5v.01M8 11.5v.01M8 14.5v.01M15 12.5h1.5M15 15.5h1.5" class="xs"/></symbol><symbol id="xdi-pin" viewBox="0 0 24 24"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" class="xf"/><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" class="xs"/><path d="M9.80 8.99Q12.00 8.48 14.20 8.84M11.08 8.79L10.72 12.07M12.79 8.70V11.12Q12.79 12.09 13.80 11.70" class="xs xs16"/></symbol><symbol id="xdi-moon" viewBox="0 0 24 24"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" class="xf"/><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" class="xs"/></symbol><symbol id="xdi-game" viewBox="0 0 24 24"><path d="M7 8h10a4 4 0 0 1 4 4v1.5a3.5 3.5 0 0 1-6.3 2.1L14 14.5h-4l-.7 1.1A3.5 3.5 0 0 1 3 13.5V12a4 4 0 0 1 4-4z" class="xf"/><path d="M7 8h10a4 4 0 0 1 4 4v1.5a3.5 3.5 0 0 1-6.3 2.1L14 14.5h-4l-.7 1.1A3.5 3.5 0 0 1 3 13.5V12a4 4 0 0 1 4-4zM7.5 10.5v3M6 12h3" class="xs"/><circle cx="15.5" cy="11" r="1" class="xg"/><circle cx="17.5" cy="13" r="1" class="xg"/></symbol><symbol id="xdi-film" viewBox="0 0 24 24"><path d="M4 5h16v14H4z" class="xf xf35"/><path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-11A1.5 1.5 0 0 1 5.5 5zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4" class="xs"/><path d="M10.6 10v4l3.2-2z" class="xg"/></symbol><symbol id="xdi-fire" viewBox="0 0 24 24"><path d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6.5-4.5-11-2.5 1.8-4.2 4.5-4 7.5-1.2-.8-1.8-2-2-3.3C6.6 9.4 5.5 11.6 5.5 14.5A6.5 6.5 0 0 0 12 21z" class="xf"/><path d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6.5-4.5-11-2.5 1.8-4.2 4.5-4 7.5-1.2-.8-1.8-2-2-3.3C6.6 9.4 5.5 11.6 5.5 14.5A6.5 6.5 0 0 0 12 21z" class="xs"/><path d="M10.00 14.50Q12.00 14.04 14.00 14.36M11.16 14.32L10.84 17.30M12.72 14.24V16.44Q12.72 17.32 13.64 16.96" class="xs xs16"/></symbol><symbol id="xdi-sparkle" viewBox="0 0 24 24"><path d="M12 3c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7z" class="xf"/><path d="M12 3c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7z" class="xs"/><path d="M18.6 16.4v4M16.6 18.4h4" class="xs"/><circle cx="5.2" cy="18.6" r="1.1" class="xg"/></symbol><symbol id="xdi-verified" viewBox="0 0 24 24"><path d="M12 2.6l2.3 1.7 2.8-.3 1.1 2.6 2.6 1.1-.3 2.8 1.8 2.3-1.8 2.3.3 2.8-2.6 1.1-1.1 2.6-2.8-.3L12 21.4l-2.3-1.7-2.8.3-1.1-2.6-2.6-1.1.3-2.8L1.7 12l1.8-2.3-.3-2.8 2.6-1.1 1.1-2.6 2.8.3z" class="xf xf1"/><path d="M8.70 10.49Q12.00 9.73 15.30 10.25M10.61 10.19L10.09 15.11M13.19 10.06V13.69Q13.19 15.14 14.71 14.54" class="xs xs19"/></symbol><symbol id="xdi-shield" viewBox="0 0 24 24"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" class="xf"/><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6zM8.8 12.2l2.2 2.2 4.3-4.4" class="xs"/></symbol><symbol id="xdi-gift" viewBox="0 0 24 24"><path d="M4 9h16v4H4z" class="xf"/><path d="M4 9h16v4H4zM5.5 13v7h13v-7M12 9v11M12 9c-1.6-3.6-5.6-4-5.6-1.6S10 9 12 9zM12 9c1.6-3.6 5.6-4 5.6-1.6S14 9 12 9z" class="xs"/></symbol><symbol id="xdi-bag" viewBox="0 0 24 24"><path d="M5 8h14l-1 12H6z" class="xf"/><path d="M5 8h14l-1 11.5a1 1 0 0 1-1 .5H7a1 1 0 0 1-1-.5zM9 10V7a3 3 0 0 1 6 0v3" class="xs"/></symbol><symbol id="xdi-box" viewBox="0 0 24 24"><path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9z" class="xf xf35"/><path d="M12 3.5 20 7.5v9L12 20.5 4 16.5v-9zM4 7.5l8 4 8-4M12 11.5v9M8 5.5l8 4" class="xs"/></symbol><symbol id="xdi-store" viewBox="0 0 24 24"><path d="M4 4h16l1.2 5H2.8z" class="xf"/><path d="M4 4h16l1.2 5H2.8zM8.6 4l-.8 5M15.4 4l.8 5M5 11v8.5h14V11M10 19.5V15h4v4.5" class="xs"/><path d="M2.8 9a2.5 2.5 0 0 0 5 0 2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0 2.5 2.5 0 0 0 5 0" class="xs"/></symbol><symbol id="xdi-door" viewBox="0 0 24 24"><path d="M6 21V9a6 6 0 0 1 12 0v12z" class="xf"/><path d="M6 21V9a6 6 0 0 1 12 0v12M3.5 21h17" class="xs"/><circle cx="14.6" cy="14" r="1.1" class="xg"/></symbol><symbol id="xdi-compass" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.7" class="xf"/><circle cx="12" cy="12" r="8.7" class="xs"/><path d="M15.8 8.2 13.4 13.4 8.2 15.8 10.6 10.6z" class="xs"/><circle cx="12" cy="12" r="1.2" class="xg"/></symbol><symbol id="xdi-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" class="xf"/><circle cx="10.5" cy="10.5" r="6.5" class="xs"/><path d="M15.4 15.4 20 20" class="xs"/><path d="M8.00 9.43Q10.50 8.85 13.00 9.25M9.45 9.20L9.05 12.93M11.40 9.10V11.85Q11.40 12.95 12.55 12.50" class="xs xs16"/></symbol><symbol id="xdi-code" viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="15" rx="2" class="xf xf35"/><rect x="3" y="4.5" width="18" height="15" rx="2" class="xs"/><path d="m9 10-2.5 2.5L9 15M15 10l2.5 2.5L15 15M13 9.5l-2 6" class="xs"/></symbol><symbol id="xdi-chart" viewBox="0 0 24 24"><path d="M5 20V12h3.5v8zM10.25 20V6h3.5v14zM15.5 20v-10H19v10z" class="xf"/><path d="M5 20V12h3.5v8M10.25 20V6h3.5v14M15.5 20v-10H19v10M3.5 20.5h17" class="xs"/></symbol><symbol id="xdi-tools" viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0 5 5L12 19a2.1 2.1 0 0 1-3-3z" class="xf"/><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.4-3.4a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" class="xs"/></symbol><symbol id="xdi-grid" viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="2" class="xf"/><path d="M6 4h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM15 4h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM6 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zM15 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z" class="xs"/></symbol><symbol id="xdi-arrow" viewBox="0 0 24 24"><path d="M19 12H5.5M10.8 6.5 5.3 12l5.5 5.5" class="xs"/><circle cx="19.5" cy="12" r="1.4" class="xg"/></symbol>`;
    document.body.insertAdjacentHTML("afterbegin", `<svg id="xdi-sprite" class="xb-sprite" width="0" height="0" aria-hidden="true" focusable="false">${s}</svg>`);
  })();

  /* ---------- the pages (route: the «المزيد» catalogue's name, its icon here, its description, an album photo) ---------- */
  const PG = {
    jobs: ["الوظائف والعمل الحر", "brief", "فرص ومشاريع", "cafe"],
    courses: ["الدورات", "cap", "تعلّم بخطوتك", "kitchen"],
    mentors: ["الإرشاد", "bulb", "جلسات مع أصحاب الخبرة", "mentor"],
    knowledge: ["المكتبة المعرفية", "book", "معرفة مفتوحة بمراجعة", "dev"],
    talent: ["دليل المواهب", "users", "ابحث بمهارة أو مدينة", "design"],
    study: ["مجموعات الدراسة والحلقات", "users", "مجموعات وحلقات قرآن", "khobar"],
    exams: ["الاختبارات", "doc", "تُصحَّح على الخادم", "phone"],
    events: ["الأحداث", "cal", "الفعاليات القادمة", "crowd"],
    rooms: ["الغرف الصوتية", "mic", "نقاشات صوتية مباشرة", "host"],
    giving: ["التطوّع والخير", "hand", "حملات وفرص تطوّع موثّقة", "khobar"],
    ambassadors: ["سفراء المجتمع", "medal", "يرحّبون بالقادمين الجدد", "meetup"],
    leaderboard: ["لوحة الصدارة", "trophy", "الأكثر مساهمة", "founder"],
    nearby: ["بالقرب منك", "mapPin", "ما حولك بمنطقة تقريبية", "street"],
    cities: ["المدن", "building", "أماكن كل مدينة", "balad"],
    places: ["أماكني", "pin", "الأماكن التي أضفتها", "picafe"],
    hijri: ["التقويم الهجري", "moon", "أم القرى والمواسم", "camp"],
    city: ["نبض النواة", "game", "لعبة ثلاثية الأبعاد: أنقذ مدينة 2077", "games"],
    shorts: ["فيديوتك", "film", "مقاطع فيديو عمودية قصيرة", "photographer"],
    "clips/challenges": ["تحديات فيديوتك", "trophy", "تحدٍّ أسبوعي بوسم — صوّر لقطتك وتنافس", "picafe"],
    trends: ["الترند", "fire", "عالمي وحسب اللغة والموضوع", "phone"],
    digest: ["فاتك اليوم", "sparkle", "خلاصة آخر ٢٤ ساعة", "desert"],
    "creator-program": ["الصنّاع الموثّقون", "verified", "برنامج التوثيق والدعم", "baker"],
    fund: ["صندوق دعم الصنّاع", "gift", "منح بأرقام معلنة", "oud"],
    aihub: ["مركز الذكاء", "sparkle", "اربط حسابك في الذكاء الاصطناعي واستخدمه هنا", "ai"],
    market: ["السوق", "bag", "منتجات وطلبات", "market"],
    digital: ["المنتجات الرقمية", "box", "كتب وقوالب ودورات", "piapp"],
    biz: ["أعمال محلية", "store", "أنشطة تقبل Pi", "founder"],
    /* v2.178: the tools that left «الملف الشخصي» (not personal: anyone checks a certificate, reads the platform's numbers, builds on its API) */
    "verify-cert": ["التحقق من شهادة", "verified", "برمز أو QR", "workshop"],
    transparency: ["تقارير الشفافية", "chart", "أرقام شهرية مجمّعة", "phone"],
    "finance-report": ["الشفافية المالية", "chart", "أرقام المنصة المجمّعة", "founder"],
    developers: ["بوابة المطورين", "code", "REST وOAuth وWebhooks", "dev"]
  };
  /* the six doors (v2.178: + «أدوات وشفافية») (theme → pages, exactly as the phase-6 kit groups them); hint = the pages whose live hint speaks for the door */
  const TH = [
    { id: "learn", t: "تعلّم واشتغل", te: "Learn & work", i: "cap", img: "workshop", sub: "فرص ودورات وإرشاد ومعرفة", pages: ["jobs", "courses", "mentors", "knowledge", "talent", "study", "exams"], hint: ["courses", "jobs", "mentors", "knowledge"] },
    { id: "connect", t: "تواصل وشارك", te: "Connect & join", i: "users", img: "crowd", sub: "فعاليات وغرف وتطوّع", pages: ["events", "rooms", "giving", "ambassadors", "leaderboard"], hint: ["rooms", "events", "giving"] },
    { id: "places", t: "أماكن ومواسم", te: "Places & seasons", i: "mapPin", img: "street", sub: "ما حولك والمدن والمواسم", pages: ["nearby", "cities", "places", "hijri", "city"], hint: ["cities", "places", "hijri"] },
    { id: "create", t: "صناعة ومحتوى", te: "Make & create", i: "film", img: "photographer", sub: "فيديو وترند وبرامج الصنّاع", pages: ["shorts", "clips/challenges", "trends", "digest", "creator-program", "fund", "aihub"], hint: ["clips/challenges", "fund"] },
    { id: "market", t: "سوق", te: "Market", i: "bag", img: "market", sub: "منتجات ورقمي وأعمال قريبة", pages: ["market", "digital", "biz"], hint: ["market", "digital", "biz"] },
    { id: "tools", t: "أدوات وشفافية", te: "Tools & transparency", i: "tools", img: "dev", sub: "تحقّق وأرقام المنصة وأدوات المطورين", pages: ["verify-cert", "transparency", "finance-report", "developers"], hint: [] }
  ];
  const byId = (id) => TH.find((t) => t.id === id);
  const themeOf = (r) => TH.find((t) => t.pages.includes(r));

  /* ---------- numbers and the live hints (real counts only) ---------- */
  const NF = {}; const n0 = (n) => { const l = EN() ? "en-US" : "ar-SA-u-nu-arab"; try { return (NF[l] ||= new Intl.NumberFormat(l, { maximumFractionDigits: 0 })).format(+n || 0); } catch { return String(n); } };
  /* Arabic count words: [1, 2, 3–10, 11+] */
  const W = {
    jobs: [["فرصة جديدة", "فرصتان جديدتان", "فرص جديدة", "فرصة جديدة"], ["new job", "new jobs"]],
    courses: [["دورة جديدة", "دورتان جديدتان", "دورات جديدة", "دورة جديدة"], ["new course", "new courses"]],
    mentors: [["مرشد متاح", "مرشدان متاحان", "مرشدين متاحين", "مرشداً متاحاً"], ["mentor available", "mentors available"]],
    knowledge: [["مقالة جديدة", "مقالتان جديدتان", "مقالات جديدة", "مقالة جديدة"], ["new article", "new articles"]],
    exams: [["اختبار جديد", "اختباران جديدان", "اختبارات جديدة", "اختباراً جديداً"], ["new exam", "new exams"]],
    study: [["جلسة قريبة", "جلستان قريبتان", "جلسات قريبة", "جلسة قريبة"], ["session soon", "sessions soon"]],
    rooms: [["غرفة مباشرة الآن", "غرفتان مباشرتان الآن", "غرف مباشرة الآن", "غرفة مباشرة الآن"], ["room live now", "rooms live now"]],
    events: [["فعالية هذا الأسبوع", "فعاليتان هذا الأسبوع", "فعاليات هذا الأسبوع", "فعالية هذا الأسبوع"], ["event this week", "events this week"]],
    giving: [["حملة قائمة", "حملتان قائمتان", "حملات قائمة", "حملة قائمة"], ["live campaign", "live campaigns"]],
    cities: [["مكان جديد هذا الأسبوع", "مكانان جديدان هذا الأسبوع", "أماكن جديدة هذا الأسبوع", "مكاناً جديداً هذا الأسبوع"], ["new place this week", "new places this week"]],
    places: [["مكان أضفته", "مكانان أضفتهما", "أماكن أضفتها", "مكاناً أضفته"], ["place you added", "places you added"]],
    fund: [["دورة منح مفتوحة", "دورتا منح مفتوحتان", "دورات منح مفتوحة", "دورة منح مفتوحة"], ["open grant round", "open grant rounds"]],
    market: [["منتج جديد", "منتجان جديدان", "منتجات جديدة", "منتجاً جديداً"], ["new listing", "new listings"]],
    digital: [["منتج رقمي جديد", "منتجان رقميان جديدان", "منتجات رقمية جديدة", "منتجاً رقمياً جديداً"], ["new digital product", "new digital products"]],
    biz: [["نشاط محلي", "نشاطان محليان", "أنشطة محلية", "نشاطاً محلياً"], ["local business", "local businesses"]]
  };
  const counted = (k, n) => { const [a, e] = W[k]; if (EN()) return `${n} ${n === 1 ? e[0] : e[1]}`; return n === 1 ? a[0] : n === 2 ? a[1] : `${n0(n)} ${n <= 10 ? a[2] : a[3]}`; };
  const hijriMonth = () => { try { return new Intl.DateTimeFormat(EN() ? "en-u-ca-islamic-umalqura" : "ar-SA-u-ca-islamic-umalqura-nu-arab", { month: "long", year: "numeric" }).format(new Date()); } catch { return ""; } };
  function hint(r) {
    const x = G.hints && G.hints[r];
    if (r === "hijri") return hijriMonth();
    if (!x) return "";
    if (r === "clips/challenges") return x.tag ? `${T("تحدّي الأسبوع:", "This week's challenge:")} #${x.tag}` : "";
    return W[r] && x.n > 0 ? counted(r, x.n) : "";
  }
  const doorHint = (t) => { for (const r of t.hint) { const s = r === "hijri" ? "" : hint(r); if (s) return s; } return ""; };
  const pill = (s, cls = "dh") => (s ? `<span class="${cls}" data-noi18n><i aria-hidden="true"></i>${h(s)}</span>` : "");
  const pages = (n) => T(n === 1 ? "صفحة واحدة" : n === 2 ? "صفحتان" : `${n0(n)} صفحات`, `${n} ${n === 1 ? "page" : "pages"}`);
  const pic = (key, size, eager) => XK().pic({ key }, size, "", !!eager);
  const tname = (t) => T(t.t, t.te);

  async function data() {
    try { const r = await api("GET", "/api/explore/doors"); G.hints = (r && r.hints) || {}; G.at = Date.now(); } catch { G.hints = G.hints || null; }
    return G.hints;
  }

  /* =================== the section in the Explore feed =================== */
  /* v2.178 «دليل الصفحات»: one segmented control (الكل + the six doors) over one pane. «الكل» lists the doors as rows (icon tile in the
   * door's colour · name · what is inside · live hint · chevron); a door's tab shows its pages as a compact icon grid (Pi-Browser-like)
   * and a link to its hub. The chosen tab is kept for this session. Tabs follow the ARIA tabs pattern (arrow keys, Home / End). */
  const TK = "mp.xd.tab";
  const tabNow = () => { try { const t = sessionStorage.getItem(TK); return t && (t === "all" || byId(t)) ? t : "all"; } catch { return "all"; } };
  function row(t) {
    return `<a class="dr xu-row dr-${t.id}" href="#/explore/door/${t.id}" data-door="${t.id}"><span class="di xu-ri" aria-hidden="true">${ic(t.i)}</span>
      <span class="tx xu-rt"><b>${h(tname(t))}</b><small data-noi18n>${pages(t.pages.length)} · ${h(tr(t.sub))}</small>${pill(doorHint(t))}</span>${xic("arrow", "chev")}</a>`;
  }
  const app = (r, t) => `<a class="xn-app xu-tile dr-${t.id}" href="#/${r}" data-r="${h(r)}"><span class="ai xu-ti" aria-hidden="true">${ic(PG[r][1])}</span><span class="al xu-tl">${h(tr(PG[r][0]))}</span></a>`;
  function pane(id) {
    const t = byId(id);
    if (!t) return `<nav class="xd-list xu-card xu-list" aria-label="${h(T("أبواب الاكتشاف", "Discovery doors"))}">${TH.map(row).join("")}</nav>`;
    return `<div class="xn-grid xu-card xu-grid">${t.pages.map((r) => app(r, t)).join("")}</div><a class="xn-open dr-${t.id}" href="#/explore/door/${t.id}"><span>${T("افتح باب", "Open")} «${h(tname(t))}»</span>${pill(doorHint(t))}${xic("arrow", "chev")}</a>`;
  }
  function body() {
    const cur = tabNow(), tab = (id, label, i) => `<button type="button" role="tab" class="xn-tab xu-tab${id === "all" ? "" : " dr-" + id}" id="xd-t-${id}" data-xt="${id}" aria-controls="xd-p" aria-selected="${id === cur}" tabindex="${id === cur ? 0 : -1}">${i ? `<span class="ti" aria-hidden="true">${ic(i)}</span>` : ""}<span>${h(label)}</span></button>`;
    return `<div class="xn-seg xu-tabs" role="tablist" aria-label="${h(T("أبواب الاكتشاف", "Discovery doors"))}">${tab("all", T("الكل", "All"), "")}${TH.map((t) => tab(t.id, tname(t), t.i)).join("")}</div>
      <div class="xd-pane" id="xd-p" role="tabpanel" aria-labelledby="xd-t-${cur}" tabindex="-1">${pane(cur)}</div>`;
  }
  /* v2.183: html(solo, skel) — with a skeleton the head renders now and the tabs + pane arrive with fill(section) (the Explore feed
   * fills it as it nears the screen, or at once for #/explore/doors) */
  function html(solo, skel) {
    return `<section class="xb-doors xn-dir${solo ? " solo" : ""}" id="xb-doors" aria-labelledby="xd-h"${skel ? ' aria-busy="true" data-xlz' : ""}><div class="xb-sh xd-sh"><h2 id="xd-h">${ic("grid")}<span>${T("أبواب الاكتشاف", "Discovery doors")}</span></h2>${XK().src("of")}<small class="xd-cnt xu-badge" data-noi18n>${T(`${n0(Object.keys(PG).length)} صفحة`, `${Object.keys(PG).length} pages`)}</small></div>
      ${skel || body()}</section>`;
  }
  function fill(sec) { const k = sec?.querySelector(":scope > .xk"); if (k) k.outerHTML = body(); }
  /* v2.180 «هيكل استكشف الجديد»: the app launcher — the six doors + «مركز الأمان» + «المجرّة» as a 4×2 grid of icon tiles
   * (rounded square in the door's colour, short label under it); «كل الأبواب» opens the full directory (#/explore/doors) */
  function launcher() {
    const tile = (href, cls, i, label, extra = "") => `<a class="xl-app xu-tile ${cls}" href="${href}"${extra}><span class="li xu-ti" aria-hidden="true">${ic(i)}</span><span class="ll xu-tl">${h(label)}</span></a>`;
    return `<section class="xb-apps" id="xb-apps" aria-labelledby="xl-h"><div class="xb-sh xl-sh"><h2 id="xl-h">${ic("grid")}<span>${T("تطبيقات استكشف", "Explore apps")}</span></h2>${XK().src("of")}<a class="xl-all xu-more" href="#/explore/doors"><span>${T("كل الأبواب", "All doors")}</span>${xic("arrow", "chev")}</a></div>
      <nav class="xl-grid xu-card xu-grid" aria-labelledby="xl-h">${TH.map((t) => tile(`#/explore/door/${t.id}`, "dr-" + t.id, t.i, t.id === "tools" ? T("أدوات وشفافية", "Tools") : tname(t), ` data-door="${t.id}"`)).join("")}${tile("#/explore/safety", "dr-safety", "shield", T("مركز الأمان", "Safety center"))}${tile("#/explore/galaxy", "dr-galaxy", "compass", T("المجرّة", "Galaxy"))}</nav></section>`;
  }
  function pick(btn, focus) {
    const sec = btn.closest("#xb-doors"), id = btn.dataset.xt, p = sec.querySelector("#xd-p");
    sec.querySelectorAll("[data-xt]").forEach((b) => { const on = b === btn; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    p.innerHTML = pane(id); p.setAttribute("aria-labelledby", btn.id);
    try { sessionStorage.setItem(TK, id); } catch { /* private mode */ }
    if (focus) btn.focus();
    btn.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: RM() ? "auto" : "smooth" });
  }
  document.addEventListener("click", (e) => { const b = e.target.closest?.("#xb-doors [data-xt]"); if (b) pick(b); });
  document.addEventListener("keydown", (e) => {
    const b = e.target.closest?.("#xb-doors [data-xt]"); if (!b) return;
    const all = [...b.parentElement.querySelectorAll("[data-xt]")], i = all.indexOf(b), rtl = document.documentElement.dir !== "ltr";
    const k = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    const n = k ? all[(i + k + all.length) % all.length] : e.key === "Home" ? all[0] : e.key === "End" ? all[all.length - 1] : null;
    if (n) { e.preventDefault(); pick(n, true); }
  });

  /* =================== #/explore/door/<theme> =================== */
  function teardown() { document.documentElement.classList.remove("xd-on"); if (!/^#\/explore/.test(location.hash || "")) document.documentElement.classList.remove("xv-on"); } // v2.178: every Explore page shares the app look
  const here = () => /^#\/explore\/door\//.test(location.hash || "");
  addEventListener("hashchange", (e) => { G.prev = (e.oldURL || "").replace(/^[^#]*/, ""); if (!here()) { const was = document.documentElement.classList.contains("xd-on"); teardown(); G.key = null; if (was && !/^#\/explore/.test(location.hash || "")) document.documentElement.classList.remove("xb-on"); } }); // leaving a hub for another page drops the album look
  /* v2.178: the hub — a hero band in the door's colour, the door switcher (chips), then the pages as a two-column grid of cards
   * (icon tile · name · line · hint); the first page is the featured card with its photo */
  function card(r, big) {
    const [t, i, s, img] = PG[r];
    return `<a class="pc xu-card${big ? " big" : ""}" href="#/${r}" data-r="${h(r)}">${big ? `<span class="pp">${pic(img, "w")}</span>` : ""}
      <span class="pt"><span class="pb">${ic(i)}</span><span class="u-mw0"><b>${h(tr(t))}</b><small>${h(tr(s))}</small><span class="ph2">${pill(hint(r))}</span></span>${big ? xic("arrow", "chev") : ""}</span></a>`;
  }
  function hub(id) {
    const t = byId(id); if (!t) { location.hash = "#/explore/doors"; return; }
    teardown();
    view.innerHTML = `<div class="xb xv xd xd-${t.id}${RM() ? " still" : ""}">
      <div class="xd-top"><nav class="crumb" aria-label="${h(T("مسار التنقل", "Breadcrumb"))}"><a href="#/explore">${T("استكشف", "Explore")}</a><span aria-hidden="true">${ic("arrow", "fl")}</span><a href="#/explore/doors">${T("أبواب الاكتشاف", "Discovery doors")}</a><span aria-hidden="true">${ic("arrow", "fl")}</span><b aria-current="page">${h(tname(t))}</b></nav></div>
      <header class="xd-hero"><span class="hi2" aria-hidden="true">${ic(t.i)}</span><span class="ht"><h2 class="xd-h">${h(tname(t))}</h2><small data-noi18n>${pages(t.pages.length)} · ${h(tr(t.sub))}</small>${pill(doorHint(t))}</span></header>
      <nav class="xd-row xu-tabs" aria-label="${h(T("أبواب أخرى", "Other doors"))}">${TH.map((o) => o === t ? `<b class="od xu-tab on dr-${o.id}" aria-current="page"><span class="ob">${ic(o.i)}</span><span>${h(tname(o))}</span></b>` : `<a class="od xu-tab dr-${o.id}" href="#/explore/door/${o.id}"><span class="ob">${ic(o.i)}</span><span>${h(tname(o))}</span></a>`).join("")}</nav>
      <div class="xu-subh xd-lhw"><h3 class="xd-lh">${T("صفحات الباب", "Pages in this door")}</h3>${XK().src("of")}</div>
      <div class="xd-cards">${t.pages.map((r, k) => card(r, k === 0)).join("")}</div>
      <p class="xd-note">${ic("compass")}${T("الصفحات كما هي وروابطها القديمة تعمل؛ الباب يدلّك عليها فقط.", "The pages are unchanged and their old links still work; a door just points the way.")}</p></div>`;
    document.documentElement.classList.add("xb-on", "xd-on", "xv-on"); scrollTo(0, 0);
    view.querySelector(".xd-row .on")?.scrollIntoView?.({ block: "nearest", inline: "center" });
    if (!G.hints && typeof DB !== "undefined" && DB.me && DB.me !== "u0") data().then(() => { if (here() && location.hash.endsWith("/" + id)) { view.querySelectorAll(".pc").forEach((a) => { const r = a.dataset.r, s = hint(r), pp = a.querySelector(".ph2"); if (s && pp && !pp.querySelector(".dh")) pp.insertAdjacentHTML("beforeend", pill(s)); }); const ht = view.querySelector(".ht"); if (ht && !ht.querySelector(".dh")) ht.insertAdjacentHTML("beforeend", pill(doorHint(t))); } });
  }
  function show(a, b) {
    if (!XK() || !DK()) return;
    const key = location.hash;
    if (G.key === key && view.querySelector(":scope > .xd")) return; // a store refresh re-routed the same page: keep it
    G.key = key; if (a === "door" && b) return hub(b);
    location.hash = "#/explore/doors";
  }

  /* =================== search: the pages behind the doors, by name =================== */
  const nrm = (s) => String(s || "").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/\s+/g, " ").trim();
  const en = (x) => (window.MPI18N && MPI18N.en && MPI18N.en[x]) || "";
  function match(raw, max = 4) {
    const q = nrm(raw); if (q.length < 2) return [];
    const words = q.split(" ");
    return Object.entries(PG).map(([r, [t, i, s]]) => {
      const th = themeOf(r), name = nrm(t + " " + en(t)), hay = nrm([t, s, en(t), en(s), r, th.t, th.te].join(" "));
      const score = words.every((w) => hay.includes(w)) ? (name.startsWith(q) ? 3 : name.includes(q) ? 2 : 1) : 0;
      return { r, h: "#/" + r, t: tr(t), i, s: tr(s), door: tname(th), score };
    }).filter((x) => x.score).sort((a, b) => b.score - a.score).slice(0, max);
  }

  window.MPDoors = { data, html, fill, launcher, show, match, icon: ic, hint, themes: () => TH.map((t) => ({ id: t.id, t: t.t, pages: [...t.pages] })), pages: () => Object.keys(PG), state: () => ({ hints: G.hints }) };
})();
