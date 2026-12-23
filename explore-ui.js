/* =====================================================================
 * مجتمع بلس — v2.171 «استكشف — ألبوم مشرق» (explore-ui.js + explore.css), the lazy sub-chunk «explore» of «discovery».
 * Its URLs are registered by the discovery chunk (tools/build.mjs data-parent), so it costs 0 bytes in the core bundle; it reuses
 * the discovery helpers (MPDiscovery.kit). Layout = Explore phase-1 mockup B «ألبوم مشرق»:
 *   sticky rainbow-border search (instant suggestions + recent searches on this device; turns solid on scroll) + your avatar
 *   «غلاف اليوم»: 3–5 cover stories (GET /api/explore/cover) — photo, kicker, headline with a highlighted last word, excerpt, author,
 *     read time, «اقرأ», progress bars + dots, «غلاف اليوم» and issue-number stickers; auto-advance and swipe
 *   «حلقات المواضيع»: rainbow rings for topics (generated cover per topic slug) and trending tags, coloured badges, «جديد» stickers
 *   «ألبوم اليوم» bento (GET /api/explore/foryou?album=1): lead story · «رائد مميز» · «دليل الرائد» (progress per member) ·
 *     small story · «مجتمع مقترح لك» · two tall photo stories · photo post with coloured action pills · «خلّصت ألبوم اليوم!»
 * The communities / video tabs and the shortcut chips of v2.170 are gone from here (those features keep their own pages).
 * Icons: the album's own duotone set (27 symbols, `xbi-*`), injected once from this chunk. Fonts (Lalezar, Cairo — Arabic + Latin
 * subsets, woff2) load only here (explore.css, font-display: swap). Images: assets/explore/img/*.webp, lazy except the first cover.
 * v2.177 «استكشف بهوية التطبيق»: the feed wears the app's identity (.xb.xv, html.xv-on) — page head + pill search under the standard top
 * bar, «أبواب الاكتشاف» right under the search, no parallax, the system font; the album look stays on the sub-pages (DESIGN.md).
 * v2.178 moved the sub-pages to the same look and deleted the album fonts; v2.179 «تنظيف استكشف» removed the album CSS no state used.
 * Motion animates transform and opacity only, pauses offscreen (IntersectionObserver) and when the tab is hidden; «تقليل الحركة»
 * (system or the a11y setting) gives a still page where everything still works. Offline: the device-only Views.explore().
 * ===================================================================== */
(function ExploreAlbum() {
  const K = window.MPDiscovery && MPDiscovery.kit;
  if (!K || window.MPExplore) return;
  const { h, enc, api } = K;
  const RM = () => !!((window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) || / reduce-motion /.test(" " + (document.documentElement.dataset.a11y || "") + " "));
  const isHere = () => /^#\/explore(\?|$)/.test(location.hash || ""); // the album page (#/explore/galaxy and #/explore/topic/… are the galaxy chunk's)
  const T = (ar, en) => (EN() ? en : ar); // v2.172: strings that carry numbers or server words are written in both languages (data-noi18n)
  const rtl = () => document.documentElement.dir !== "ltr";
  const EN = () => typeof DB !== "undefined" && DB.settings && DB.settings.lang === "en"; // «العدد» (issue) — the catalogue has it as "Count"
  const ls = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch { return null; } };

  /* ---------- the album icon set (duotone: --i1 line, --i2 tint, --io tint opacity) ---------- */
  (function sprite() {
    if (document.getElementById("xbi-sprite")) return;
    const svg = `<symbol id="xbi-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" class="xf"/><circle cx="10.5" cy="10.5" r="6.5" class="xs"/><path d="M15.4 15.4 20 20" class="xs"/><path d="M8.00 9.43Q10.50 8.85 13.00 9.25M9.45 9.20L9.05 12.93M11.40 9.10V11.85Q11.40 12.95 12.55 12.50" class="xs xs16"/></symbol><symbol id="xbi-home" viewBox="0 0 24 24"><path d="M4.5 10.2 12 4.2l7.5 6V19a1.3 1.3 0 0 1-1.3 1.3H5.8A1.3 1.3 0 0 1 4.5 19z" class="xf"/><path d="M4.5 10.2 12 4.2l7.5 6V19a1.3 1.3 0 0 1-1.3 1.3H5.8A1.3 1.3 0 0 1 4.5 19z" class="xs"/><path d="M9.40 13.17Q12.00 12.57 14.60 12.99M10.91 12.94L10.49 16.81M12.94 12.83V15.69Q12.94 16.84 14.13 16.37" class="xs xs16"/></symbol><symbol id="xbi-explore" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.7" class="xf"/><circle cx="12" cy="12" r="8.7" class="xs"/><path d="M15.8 8.2 13.4 13.4 8.2 15.8 10.6 10.6z" class="xs"/><circle cx="12" cy="12" r="1.2" class="xg"/><path d="M12 1.8v1.4M12 20.8v1.4M1.8 12h1.4M20.8 12h1.4" class="xs"/></symbol><symbol id="xbi-communities" viewBox="0 0 24 24"><path d="M12 5a3.2 3.2 0 1 1 0 6.4A3.2 3.2 0 0 1 12 5zM5.5 19.5c.6-3.4 3.3-5.3 6.5-5.3s5.9 1.9 6.5 5.3z" class="xf"/><circle cx="12" cy="8.2" r="3.2" class="xs"/><path d="M5.5 19.5c.6-3.4 3.3-5.3 6.5-5.3s5.9 1.9 6.5 5.3z" class="xs"/><path d="M5.6 11.4a2.4 2.4 0 1 1 .9-4.4M18.4 11.4a2.4 2.4 0 1 0-.9-4.4M2.4 17.4c.3-1.7 1.3-2.9 2.8-3.4M21.6 17.4c-.3-1.7-1.3-2.9-2.8-3.4" class="xs"/></symbol><symbol id="xbi-bell" viewBox="0 0 24 24"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2.1H4.4z" class="xf"/><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.6 2.1H4.4z" class="xs"/><path d="M10 20.6a2.2 2.2 0 0 0 4 0" class="xs"/><circle cx="18.3" cy="5.6" r="2" class="xg"/></symbol><symbol id="xbi-more" viewBox="0 0 24 24"><path d="M4 4h7v7H4zM13 13h7v7h-7z" class="xf"/><path d="M6 4h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM6 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zM15 13h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z" class="xs"/><path d="M13.60 6.00Q16.50 5.34 19.40 5.80M15.28 5.74L14.82 10.06M17.54 5.63V8.82Q17.54 10.09 18.88 9.57" class="xs xs16"/></symbol><symbol id="xbi-apps" viewBox="0 0 24 24"><path d="M9 2.8h6a3 3 0 0 1 3 3v12.4a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V5.8a3 3 0 0 1 3-3z" class="xf"/><path d="M9 2.8h6a3 3 0 0 1 3 3v12.4a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V5.8a3 3 0 0 1 3-3z" class="xs"/><path d="M10.6 18.3h2.8" class="xs"/><path d="M8.90 8.89Q12.00 8.18 15.10 8.68M10.70 8.62L10.20 13.23M13.12 8.49V11.90Q13.12 13.27 14.54 12.71" class="xs xs16"/><circle cx="19.8" cy="4.2" r="1.3" class="xg"/><circle cx="3.9" cy="15.2" r="0.9" class="xg"/></symbol><symbol id="xbi-success" viewBox="0 0 24 24"><path d="M7 4.5h10v4.5a5 5 0 0 1-10 0z" class="xf"/><path d="M7 4.5h10v4.5a5 5 0 0 1-10 0zM7 6.5H4.6a3 3 0 0 0 3 3.6M17 6.5h2.4a3 3 0 0 1-3 3.6M12 14v3.2M9.3 17.2h5.4l.6 3H8.7z" class="xs"/><path d="M10.20 7.41Q12.00 7.00 13.80 7.28M11.24 7.25L10.96 9.93M12.65 7.18V9.16Q12.65 9.95 13.48 9.62" class="xs xs16"/></symbol><symbol id="xbi-guide" viewBox="0 0 24 24"><path d="M3.5 5.5c2.8-1 5.6-.8 8.5.9v13c-2.9-1.7-5.7-1.9-8.5-.9z" class="xf"/><path d="M20.5 5.5c-2.8-1-5.6-.8-8.5.9v13c2.9-1.7 5.7-1.9 8.5-.9z" class="xf xf35"/><path d="M3.5 5.5c2.8-1 5.6-.8 8.5.9 2.9-1.7 5.7-1.9 8.5-.9v13c-2.8-1-5.6-.8-8.5.9-2.9-1.7-5.7-1.9-8.5-.9zM12 6.4v13" class="xs"/><path d="M14.20 10.25Q16.30 9.76 18.40 10.10M15.42 10.06L15.08 13.19M17.06 9.97V12.28Q17.06 13.21 18.02 12.83" class="xs xs16"/><path d="M5.8 10h3.4M5.8 13h2.6" class="xs"/></symbol><symbol id="xbi-merchants" viewBox="0 0 24 24"><path d="M4 4h16l1.2 5H2.8z" class="xf"/><path d="M4 4h16l1.2 5H2.8zM8.6 4l-.8 5M15.4 4l.8 5M5 11v8.5h14V11M10 19.5V15h4v4.5" class="xs"/><path d="M2.8 9a2.5 2.5 0 0 0 5 0 2.1 2.1 0 0 0 4.2 0 2.1 2.1 0 0 0 4.2 0 2.5 2.5 0 0 0 5 0" class="xs"/></symbol><symbol id="xbi-events" viewBox="0 0 24 24"><path d="M6.3 5h11.4a2.5 2.5 0 0 1 2.5 2.5v2H3.8v-2A2.5 2.5 0 0 1 6.3 5z" class="xf"/><path d="M3.8 9.5h16.4V17.5a2.5 2.5 0 0 1-2.5 2.5H6.3a2.5 2.5 0 0 1-2.5-2.5z" class="xf xf30"/><path d="M6.3 5h11.4a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1-2.5 2.5H6.3a2.5 2.5 0 0 1-2.5-2.5v-10A2.5 2.5 0 0 1 6.3 5zM3.8 9.5h16.4M8 3v4M16 3v4" class="xs"/><path d="M9.40 13.37Q12.00 12.77 14.60 13.19M10.91 13.14L10.49 17.01M12.94 13.03V15.89Q12.94 17.04 14.13 16.57" class="xs xs16"/></symbol><symbol id="xbi-tech" viewBox="0 0 24 24"><path d="M8.5 6.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" class="xf"/><path d="M8.5 6.5h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9.5 3.5v3M14.5 3.5v3M9.5 17.5v3M14.5 17.5v3M3.5 9.5h3M3.5 14.5h3M17.5 9.5h3M17.5 14.5h3" class="xs"/><path d="M9.70 10.93Q12.00 10.41 14.30 10.77M11.03 10.73L10.67 14.15M12.83 10.64V13.17Q12.83 14.18 13.89 13.76" class="xs xs16"/></symbol><symbol id="xbi-heart" viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" class="xf"/><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" class="xs"/><path d="M8 9.6a2 2 0 0 1 1.8-1.3" class="xs"/></symbol><symbol id="xbi-comment" viewBox="0 0 24 24"><path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10.2l-4.7 3.6v-3.6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" class="xf"/><path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10.2l-4.7 3.6v-3.6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z" class="xs"/><circle cx="8.5" cy="10.5" r="1" class="xg"/><circle cx="12" cy="10.5" r="1" class="xg"/><circle cx="15.5" cy="10.5" r="1" class="xg"/></symbol><symbol id="xbi-bookmark" viewBox="0 0 24 24"><path d="M6.5 3.8h11v16.4L12 16.3l-5.5 3.9z" class="xf"/><path d="M6.5 3.8h11v16.4L12 16.3l-5.5 3.9z" class="xs"/><path d="M10.00 8.10Q12.00 7.64 14.00 7.96M11.16 7.92L10.84 10.90M12.72 7.84V10.04Q12.72 10.92 13.64 10.56" class="xs xs16"/></symbol><symbol id="xbi-share" viewBox="0 0 24 24"><path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12z" class="xf"/><path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12M12 15V4M7.8 8.2 12 4l4.2 4.2" class="xs"/></symbol><symbol id="xbi-verified" viewBox="0 0 24 24"><path d="M12 2.6l2.3 1.7 2.8-.3 1.1 2.6 2.6 1.1-.3 2.8 1.8 2.3-1.8 2.3.3 2.8-2.6 1.1-1.1 2.6-2.8-.3L12 21.4l-2.3-1.7-2.8.3-1.1-2.6-2.6-1.1.3-2.8L1.7 12l1.8-2.3-.3-2.8 2.6-1.1 1.1-2.6 2.8.3z" class="xf xf1"/><path d="M8.70 10.49Q12.00 9.73 15.30 10.25M10.61 10.19L10.09 15.11M13.19 10.06V13.69Q13.19 15.14 14.71 14.54" class="xs xs19"/></symbol><symbol id="xbi-pin" viewBox="0 0 24 24"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" class="xf"/><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" class="xs"/><path d="M9.80 8.99Q12.00 8.48 14.20 8.84M11.08 8.79L10.72 12.07M12.79 8.70V11.12Q12.79 12.09 13.80 11.70" class="xs xs16"/></symbol><symbol id="xbi-sparkle" viewBox="0 0 24 24"><path d="M12 3c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7z" class="xf"/><path d="M12 3c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7z" class="xs"/><path d="M18.6 16.4v4M16.6 18.4h4" class="xs"/><circle cx="5.2" cy="18.6" r="1.1" class="xg"/></symbol><symbol id="xbi-play" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" class="xf"/><circle cx="12" cy="12" r="9" class="xs"/><path d="M10 8.4v7.2l6.1-3.6z" class="xg"/></symbol><symbol id="xbi-arrow" viewBox="0 0 24 24"><path d="M19 12H5.5M10.8 6.5 5.3 12l5.5 5.5" class="xs"/><circle cx="19.5" cy="12" r="1.4" class="xg"/></symbol><symbol id="xbi-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><circle cx="12" cy="12" r="8.5" class="xs"/><path d="M12 7.5V12l3 2" class="xs"/></symbol><symbol id="xbi-eye" viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" class="xf"/><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" class="xs"/><circle cx="12" cy="12" r="2.8" class="xg"/></symbol><symbol id="xbi-fire" viewBox="0 0 24 24"><path d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6.5-4.5-11-2.5 1.8-4.2 4.5-4 7.5-1.2-.8-1.8-2-2-3.3C6.6 9.4 5.5 11.6 5.5 14.5A6.5 6.5 0 0 0 12 21z" class="xf"/><path d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6.5-4.5-11-2.5 1.8-4.2 4.5-4 7.5-1.2-.8-1.8-2-2-3.3C6.6 9.4 5.5 11.6 5.5 14.5A6.5 6.5 0 0 0 12 21z" class="xs"/><path d="M10.00 14.50Q12.00 14.04 14.00 14.36M11.16 14.32L10.84 17.30M12.72 14.24V16.44Q12.72 17.32 13.64 16.96" class="xs xs16"/></symbol><symbol id="xbi-join" viewBox="0 0 24 24"><circle cx="9.5" cy="8.2" r="3.2" class="xf"/><circle cx="9.5" cy="8.2" r="3.2" class="xs"/><path d="M3 19.5c.6-3.4 3.3-5.3 6.5-5.3 1.6 0 3.1.5 4.2 1.4" class="xf"/><path d="M3 19.5c.6-3.4 3.3-5.3 6.5-5.3 1.6 0 3.1.5 4.2 1.4M18 13.5v6M15 16.5h6" class="xs"/></symbol><symbol id="xbi-pi" viewBox="0 0 24 24"><path d="M3.80 7.89Q12.00 6.00 20.20 7.32M8.56 7.15L7.24 19.37M14.95 6.82V15.84Q14.95 19.45 18.72 17.98" class="xs xs22"/></symbol><symbol id="xbi-check" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" class="xf"/><path d="M8 12.3l2.7 2.7L16.2 9.4" class="xs"/></symbol><symbol id="xbi-cards" viewBox="0 0 24 24"><path d="M8 6.2h9.5a1.6 1.6 0 0 1 1.6 1.6v11.4a1.6 1.6 0 0 1-1.6 1.6H8a1.6 1.6 0 0 1-1.6-1.6V7.8A1.6 1.6 0 0 1 8 6.2z" class="xf"/><path d="M8 6.2h9.5a1.6 1.6 0 0 1 1.6 1.6v11.4a1.6 1.6 0 0 1-1.6 1.6H8a1.6 1.6 0 0 1-1.6-1.6V7.8A1.6 1.6 0 0 1 8 6.2zM4.2 16.5V5a1.8 1.8 0 0 1 1.8-1.8h9.2" class="xs"/><path d="M10.15 12.17Q12.75 11.57 15.35 11.99M11.66 11.94L11.24 15.81M13.69 11.83V14.69Q13.69 15.84 14.88 15.37" class="xs xs16"/></symbol><symbol id="xbi-galaxy" viewBox="0 0 24 24"><circle cx="9.5" cy="10" r="5.2" class="xf"/><circle cx="9.5" cy="10" r="5.2" class="xs"/><circle cx="17.6" cy="6.4" r="2.4" class="xs"/><circle cx="16.8" cy="17" r="3.2" class="xf"/><circle cx="16.8" cy="17" r="3.2" class="xs"/><circle cx="5" cy="19.4" r="1.2" class="xg"/><circle cx="20.3" cy="12" r="0.9" class="xg"/><path d="M7.30 9.09Q9.50 8.58 11.70 8.94M8.58 8.89L8.22 12.17M10.29 8.80V11.22Q10.29 12.19 11.30 11.80" class="xs xs16"/></symbol><symbol id="xbi-tack" viewBox="0 0 24 24"><path d="M9 3.6h6l-.9 5 3.6 3.4v1.6H6.3V12l3.6-3.4z" class="xf"/><path d="M9 3.6h6l-.9 5 3.6 3.4v1.6H6.3V12l3.6-3.4zM12 13.6V21" class="xs"/></symbol><symbol id="xbi-eyeoff" viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" class="xf xf50"/><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" class="xs"/><circle cx="12" cy="12" r="3" class="xs"/><path d="M4 4l16 16" class="xs"/></symbol><symbol id="xbi-undo" viewBox="0 0 24 24"><path d="M9 6.5 4.8 10.7 9 14.9M4.8 10.7h9.4a5 5 0 0 1 0 10H11" class="xs"/></symbol>`;
    document.body.insertAdjacentHTML("afterbegin", `<svg id="xbi-sprite" class="xb-sprite" width="0" height="0" aria-hidden="true" focusable="false">${svg}</svg>`);
  })();
  const ic = (n, c = "") => `<svg class="xbi${c ? " " + c : ""}" aria-hidden="true" focusable="false"><use href="#xbi-${n}"/></svg>`;
  const SQ = `<svg class="sq" viewBox="0 0 90 10" aria-hidden="true" focusable="false"><path d="M2 6c8-6 14 6 22 0s14 6 22 0 14 6 22 0 14 6 20 0"/></svg>`;

  /* ---------- numbers & words (Arabic-Indic digits in the Arabic UI like the design — an approved exception, see DESIGN.md; Latin digits in English) ---------- */
  const NFC = {}; const NF = (o, id) => ({ format: (n) => { const loc = EN() ? "en-US" : "ar-SA", k = loc + id; try { return (NFC[k] ||= new Intl.NumberFormat(loc, o)).format(n); } catch { return String(n); } } });
  const nInt = NF({ maximumFractionDigits: 0 }, "i"), nCompact = NF({ notation: "compact", maximumFractionDigits: 1 }, "c");
  const num = (n) => (+n || 0) >= 1000 ? nCompact.format(+n) : nInt.format(+n || 0);
  const readTime = (m) => { m = Math.max(1, Math.round(+m || 1)); return m === 1 ? "قراءة دقيقة" : m === 2 ? "قراءة دقيقتان" : m <= 10 ? `قراءة ${num(m)} دقائق` : `قراءة ${num(m)} دقيقة`; };
  const STORY = "قصة";
  const IMG = "/assets/explore/img/";
  const TOPIC_ICON = { ai: "tech", dev: "tech", startups: "success", invest: "merchants", pi: "apps", design: "sparkle", games: "play", learn: "guide" };
  const BADGE = ["#8f55e8", "#ff4f8b", "#13c4a3", "#ff8a3d", "#3da5ff", "#24123a"];
  /** <img> for a server picture: {key} = a static album photo (sizes s/m/l), {src} = a real upload */
  function pic(p, size, cls = "", eager = false) {
    if (!p) return "";
    const at = `class="${cls}" alt="" decoding="async"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}`;
    if (p.src) return `<img ${at} src="${h(p.src)}">`;
    const k = h(p.key);
    if (size === "s") return `<img ${at} src="${IMG}${k}-s.webp" width="240">`;
    return `<img ${at} src="${IMG}${k}-m.webp" srcset="${IMG}${k}-m.webp 600w, ${IMG}${k}-l.webp 1080w" sizes="${size === "l" ? "100vw" : size === "w" ? "(max-width: 640px) 100vw, 600px" : "(max-width: 640px) 50vw, 300px"}">`;
  }
  const avUrl = (u) => { const a = u && u.avatar; return !a ? "" : typeof a === "string" ? a : a["200"] || a["64"] || a["400"] || ""; };
  const face = (u, cls = "av") => { const s = avUrl(u); return s ? `<img class="${cls}" src="${h(s)}" alt="" loading="lazy" decoding="async">` : `<span class="${cls} mono" style="--c:${h(u?.color || "#8f55e8")}" aria-hidden="true">${h(((u && u.name) || "?").trim()[0] || "?")}</span>`; };
  /* v2.182 «الثقة في استكشف»: one verified badge (the app's own icon("verified"), labelled), the «رسمي» / «من المجتمع» source tag
   * and the «كيف نوثّق؟» line that links community sections to «مركز الأمان» — shared by every Explore chunk through the kit */
  const vb = (c = "") => `<span class="xu-vb${c ? " " + c : ""}" role="img" aria-label="${T("موثّق", "Verified")}">${K.ic("verified", "verified")}</span>`;
  const src = (k) => (k === "of" ? `<span class="xu-src of" data-src="official">${T("رسمي", "Official")}</span>` : `<span class="xu-src cm" data-src="community">${T("من المجتمع", "Community")}</span>`);
  const how = (ar, en) => `<p class="xu-trl">${src("cm")}<span>${T(ar, en)}</span><a href="#/explore/safety">${T("كيف نوثّق؟", "How we verify")}</a></p>`;
  const badge = (u) => (u && (u.verified || u.badge) ? vb() : "");
  /** the headline with the design's yellow marker on its last word */
  const marked = (t) => { t = String(t || "").trim(); const i = t.lastIndexOf(" "); return i < 0 ? `<mark>${h(t)}</mark>` : `${h(t.slice(0, i))} <mark>${h(t.slice(i + 1))}</mark>`; };
  const tagged = (t) => h(t).replace(/#[\p{L}\p{N}_]+/gu, (m) => `<em>${m}</em>`);

  const X = { root: null, off: [], io: [], d: null, at: 0 };
  const on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); X.off.push(() => t.removeEventListener(ev, fn, o)); };
  const observe = (els, fn, o) => { els = els.filter(Boolean); if (!("IntersectionObserver" in window)) { els.forEach((e) => fn({ isIntersecting: true, target: e })); return null; } const io = new IntersectionObserver((es) => es.forEach(fn), o); els.forEach((e) => io.observe(e)); X.io.push(io); return io; };
  const visible = () => !document.hidden && isHere() && !!X.root?.isConnected;

  /* ---------- header: search (same behaviour as before: suggestions, recent searches, keyboard) + your avatar ---------- */
  /* v2.178 «استكشف ٢»: a brand hero (like Home's greeting card) holding the title, the search and quick chips (your recent searches,
   * else today's rising tags), then three live counters (live now · events this week · pages behind the doors) */
  function header(d) {
    const rec = (ls("mp.xrecent") || []).filter((x) => typeof x === "string").slice(0, 3);
    const chips = rec.length ? rec.map((q) => [`#/search/${enc(q)}`, q, "clock"]) : ((d && d.explore && (d.explore.rising?.length ? d.explore.rising : d.explore.trends)) || []).slice(0, 4).map((t) => [`#/tag/${enc(t.tag)}`, "#" + t.tag, "fire"]);
    const c = d && d.pulse && d.pulse.counts, pages = window.MPDoors ? MPDoors.pages().length : 0;
    const stat = (href, n, l, i, cls = "") => `<a class="xn-st${cls}" href="${href}"><span class="si" aria-hidden="true">${ic(i)}</span><span class="u-mw0"><b data-noi18n>${nInt.format(n)}</b><small>${l}</small></span></a>`;
    return `<header class="xb-hdr xn-hero" id="xb-hdr"><div class="xv-tt"><h1>استكشف</h1><p>كل صفحات الاكتشاف وما يحدث الآن، في مكان واحد</p></div><form class="xb-srch" id="xb-sf" role="search" aria-label="بحث">
        <input id="xb-q" type="search" enterkeyhint="search" autocomplete="off" maxlength="120" placeholder="ابحث في استكشف وكل صفحاته…" aria-label="ابحث في استكشف وكل صفحاته" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="xb-sg">
        <button class="go" type="submit" aria-label="بحث">${ic("search")}</button>
        <div class="xb-sg" id="xb-sg" role="listbox" aria-label="اقتراحات البحث" hidden></div></form>
      ${chips.length ? `<nav class="xn-chips" aria-label="${rec.length ? "عمليات بحثك الأخيرة" : "وسوم صاعدة"}">${chips.map(([href, t, i]) => `<a href="${href}">${ic(i)}<bdi${i === "fire" ? ' dir="ltr"' : ""}>${h(t)}</bdi></a>`).join("")}</nav>` : ""}
      ${c ? `<div class="xn-stats">${stat("#/rooms", c.live || 0, "مباشر الآن", "play", c.live ? " on" : "")}${stat("#/events", c.week || 0, "فعاليات الأسبوع", "events")}${pages ? stat("#/explore/doors", pages, "صفحة في الأبواب", "cards") : ""}</div>` : ""}</header>`;
  }
  const RECENT = "mp.xrecent";
  const recent = () => (ls(RECENT) || []).filter((x) => typeof x === "string").slice(0, 8);
  const remember = (q) => { q = q.trim(); if (!q) return; ls(RECENT, [q, ...recent().filter((x) => x !== q)].slice(0, 8)); };
  function bindSearch() {
    const f = X.root.querySelector("#xb-sf"), inp = f.querySelector("#xb-q"), box = f.querySelector("#xb-sg");
    let seq = 0, tm = 0, act = -1;
    const opts = () => [...box.querySelectorAll("[role=option]")];
    const close = () => { box.hidden = true; inp.setAttribute("aria-expanded", "false"); inp.removeAttribute("aria-activedescendant"); act = -1; };
    const show = (html) => { box.innerHTML = html; box.hidden = !html; inp.setAttribute("aria-expanded", String(!!html)); act = -1; };
    const opt = (i, href, icon, label, sub, q) => `<a class="xb-opt" role="option" id="xb-o${i}" href="${href}"${q ? ` data-q="${h(q)}"` : ""} aria-selected="false">${K.ic(icon, "sm")}<span class="u-mw0"><bdi>${h(label)}</bdi>${sub ? `<small>${sub}</small>` : ""}</span></a>`;
    const paintRecent = () => { const r = recent(); show(r.length ? `<div class="xb-sg-h"><b>عمليات بحثك الأخيرة</b><button type="button" class="xb-sg-x" id="xb-sg-x">مسح</button></div>${r.map((q, i) => opt(i, "#/search/" + enc(q), "clock", q, "", q)).join("")}` : ""); };
    const pages = (v, i0) => (window.MPDoors ? MPDoors.match(v) : []).map((p, k) => `<a class="xb-opt xb-pg" role="option" id="xb-o${i0 + k}" href="${p.h}" aria-selected="false">${MPDoors.icon(p.i)}<span class="u-mw0"><bdi>${h(p.t)}</bdi><small>${h(p.door)}</small></span></a>`); // v2.176: the pages behind the doors, by name
    const paint = (s) => {
      let i = 0; const rows = pages(inp.value.trim(), 0); i = rows.length;
      for (const t of (s.hashtags || []).slice(0, 3)) rows.push(opt(i++, "#/tag/" + enc(t.tag), "hash", "#" + t.tag, t.posts ? `${K.nf(t.posts)} منشور` : "", "#" + t.tag));
      for (const u of (s.people || []).slice(0, 3)) rows.push(opt(i++, "#/u/" + enc(u.handle), "user", u.name, "@" + h(u.handle), u.name));
      for (const c of (s.communities || []).slice(0, 2)) rows.push(opt(i++, "#/c/" + enc(c.id), "users", c.name, "مجتمع", c.name));
      for (const t of (s.terms || []).slice(0, 3)) rows.push(opt(i++, "#/search/" + enc(t), "search", t, "", t));
      show(rows.length ? rows.join("") + `<a class="xb-opt xb-all" role="option" id="xb-o${i}" href="#/search/${enc(inp.value.trim())}" data-q="${h(inp.value.trim())}" aria-selected="false">${K.ic("search", "sm")}<span>كل النتائج لـ «<bdi>${h(inp.value.trim())}</bdi>»</span></a>` : "");
    };
    on(inp, "focus", () => { if (!inp.value.trim()) paintRecent(); });
    on(inp, "input", () => {
      clearTimeout(tm); const v = inp.value.trim(); if (!v) return paintRecent();
      const pg = pages(v, 0); if (pg.length) show(pg.join("")); // v2.176: the door pages show at once, the server suggestions join them
      const my = ++seq; tm = setTimeout(async () => { try { const s = await api("GET", "/api/search/suggest?q=" + enc(v)); if (my === seq && inp.value.trim() === v) paint(s); } catch { if (my === seq) { if (pg.length) show(pg.join("")); else close(); } } }, 140);
    });
    on(inp, "keydown", (e) => {
      const o = opts(); if (e.key === "Escape") { e.preventDefault(); clearTimeout(tm); seq++; close(); return; } // Escape closes the list (and drops a pending one) but keeps what you typed, so Enter still searches it
      if (!o.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
      e.preventDefault(); act = (act + (e.key === "ArrowDown" ? 1 : -1) + o.length) % o.length;
      o.forEach((x, i) => x.setAttribute("aria-selected", String(i === act))); inp.setAttribute("aria-activedescendant", o[act].id); o[act].scrollIntoView({ block: "nearest" });
    });
    on(f, "submit", (e) => { e.preventDefault(); const o = opts()[act]; if (o) { if (o.dataset.q) remember(o.dataset.q); location.hash = o.getAttribute("href"); return; } const v = inp.value.trim(); remember(v); location.hash = v ? "#/search/" + enc(v) : "#/search"; });
    on(box, "click", (e) => { if (e.target.closest("#xb-sg-x")) { e.preventDefault(); ls(RECENT, []); close(); inp.focus(); return; } const a = e.target.closest("a[data-q]"); if (a) remember(a.dataset.q); });
    on(document, "pointerdown", (e) => { if (!f.contains(e.target)) close(); });
  }

  /* ---------- «غلاف اليوم» ---------- */
  const DUR = 6000;
  const C = { i: 0, n: 0, t: 0, t0: 0, left: DUR, user: false, vis: true };
  function cover(cv) {
    const st = (cv && cv.stories) || []; C.n = st.length; C.i = 0;
    if (!st.length) return "";
    const slides = st.map((s, k) => `<div class="slide${k ? "" : " on"}"><div class="ph">${pic(s.img, "l", "", k === 0)}</div></div>`).join("");
    const cards = st.map((s, k) => `<div class="cin${k ? "" : " on"}"${k ? ' aria-hidden="true"' : ""}><span class="chip">${ic(s.icon || "sparkle")}<span class="ct"><span>${k === 0 ? "قصة الغلاف" : "غلاف اليوم"}</span>${s.topicName ? ` · <bdi>${h(s.topicName)}</bdi>` : ""}</span></span>
      <h2 class="ctitle" dir="auto"><a href="#/post/${enc(s.id)}"${k ? ' tabindex="-1"' : ""}>${marked(s.headline || s.title)}</a></h2>${s.excerpt ? `<p class="dek" dir="auto">${h(s.excerpt)}</p>` : ""}
      <div class="byline">${face(s.author, "av")}<div class="who"><b><bdi>${h(s.author?.name || "")}</bdi>${badge(s.author)}</b><small>${readTime(s.readMin)}</small></div>
      <a class="readbtn" href="#/post/${enc(s.id)}"${k ? ' tabindex="-1"' : ""}><span>اقرأ</span>${ic("arrow", "flip")}</a></div></div>`).join("");
    return `<div class="xb-sh xv-csh"><h2>${ic("sparkle")}<span>غلاف اليوم</span></h2><span class="xv-iss xu-badge" data-noi18n>${EN() ? "Issue" : "العدد"} ${nInt.format(cv.issue || 1)}</span></div><section class="xb-cover${RM() ? " still" : ""}" id="xb-cover" aria-roledescription="شرائح" aria-label="غلاف اليوم">
      <div class="photo" aria-hidden="true">${slides}</div>
      <div class="segs" aria-hidden="true">${st.map(() => `<span class="seg"><i></i></span>`).join("")}</div>
      <div class="pager" aria-hidden="true">${st.map((_, k) => `<i class="${k ? "" : "on"}"></i>`).join("")}</div>
      <div class="card" aria-live="polite">${cards}</div>
      ${st.length > 1 ? `<div class="xb-cnav"><button type="button" class="xb-sr" data-cv="-1">القصة السابقة</button><button type="button" class="xb-sr" data-cv="pause" aria-pressed="false">إيقاف التقليب مؤقتاً</button><button type="button" class="xb-sr" data-cv="1">القصة التالية</button></div>` : ""}</section>`;
  }
  function coverGo(n) {
    const el = X.root?.querySelector("#xb-cover"); if (!el || C.n < 1) return;
    C.i = (n + C.n) % C.n;
    el.querySelectorAll(".slide").forEach((s, k) => s.classList.toggle("on", k === C.i));
    el.querySelectorAll(".cin").forEach((s, k) => { const onK = k === C.i; s.classList.toggle("on", onK); s.toggleAttribute("aria-hidden", !onK); s.querySelectorAll("a").forEach((a) => (onK ? a.removeAttribute("tabindex") : a.setAttribute("tabindex", "-1"))); });
    el.querySelectorAll(".pager i").forEach((d, k) => d.classList.toggle("on", k === C.i));
    el.querySelectorAll(".seg").forEach((s, k) => { s.classList.remove("on"); s.classList.toggle("done", k < C.i); });
    const seg = el.querySelectorAll(".seg")[C.i]; void el.offsetWidth; seg?.classList.add("on");
    C.left = DUR; coverRun();
  }
  function coverRun() {
    clearTimeout(C.t); const el = X.root?.querySelector("#xb-cover"); if (!el) return;
    const stop = RM() || C.user || !C.vis || !visible() || C.n < 2;
    el.classList.toggle("paused", stop);
    if (stop) return;
    C.t0 = Date.now(); C.t = setTimeout(() => coverGo(C.i + 1), C.left);
  }
  function coverPause() { if (C.t) { clearTimeout(C.t); C.t = 0; C.left = Math.max(400, C.left - (Date.now() - C.t0)); } coverRun(); }
  function bindCover() {
    const el = X.root.querySelector("#xb-cover"); if (!el) return;
    C.user = false; C.left = DUR; C.vis = true;
    el.style.setProperty("--dur", DUR + "ms");
    el.querySelector(".seg")?.classList.add("on");
    // swipe (RTL: drag towards the reading direction = next); a plain tap on the photo pauses / resumes
    let x0 = null, y0 = 0;
    on(el, "pointerdown", (e) => { if (e.target.closest("a,button")) return (x0 = null); x0 = e.clientX; y0 = e.clientY; });
    on(el, "pointerup", (e) => {
      if (x0 === null) return; const dx = e.clientX - x0, dy = e.clientY - y0; x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { const fwd = rtl() ? dx > 0 : dx < 0; coverGo(C.i + (fwd ? 1 : -1)); }
      else if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && !e.target.closest(".card")) { C.user = !C.user; syncPauseBtn(); coverPause(); }
    });
    on(el, "keydown", (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; const fwd = (e.key === "ArrowLeft") === rtl(); coverGo(C.i + (fwd ? 1 : -1)); });
    on(el, "focusin", () => { C.user = true; syncPauseBtn(); coverPause(); });
    el.querySelectorAll("[data-cv]").forEach((b) => on(b, "click", () => { const v = b.dataset.cv; if (v === "pause") { C.user = !C.user; syncPauseBtn(); coverPause(); } else coverGo(C.i + +v); }));
    observe([el], (e) => { C.vis = e.isIntersecting; coverPause(); }, { threshold: 0.25 });
    on(document, "visibilitychange", coverPause);
    coverRun();
  }
  function syncPauseBtn() { const b = X.root?.querySelector('[data-cv="pause"]'); if (!b) return; b.setAttribute("aria-pressed", String(C.user)); b.textContent = C.user ? "متابعة التقليب" : "إيقاف التقليب مؤقتاً"; }

  /* ---------- «حلقات المواضيع» ---------- */
  const SEEN = "mp.xseen";
  const seenAt = (k) => (ls(SEEN) || {})[k] || 0;
  const markSeen = (k) => { const m = ls(SEEN) || {}; m[k] = Date.now(); ls(SEEN, Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 40))); };
  const prefKey = (r) => (r.key.startsWith("h:") ? "tag:" + r.key.slice(2) : r.key.slice(2));
  function ringsOf(d, prefs) {
    const topics = (d?.topics || []).map((t) => ({ key: "t:" + t.slug, href: "#/topic/" + enc(t.slug), name: t.title, img: t.img ? { key: t.img } : null, icon: TOPIC_ICON[t.slug] || "sparkle", fresh: +t.fresh || 0 }));
    const tags = (d?.rising?.length ? d.rising : d?.trends || []).slice(0, 3).map((t) => ({ key: "h:" + t.tag, href: "#/tag/" + enc(t.tag), name: "#" + t.tag, img: null, icon: "fire", fresh: t.isNew || t.delta > 0 ? 1 : 0 }));
    const out = []; topics.forEach((t, i) => { out.push(t); if (i % 3 === 1 && tags.length) out.push(tags.shift()); });
    /* v2.172: topics pinned in «مجرّة المواضيع» lead (in the order pinned); hidden ones are gone */
    const pin = (prefs && prefs.pinned) || [], hid = new Set((prefs && prefs.hidden) || []);
    const all = [...out, ...tags].filter((r) => !hid.has(prefKey(r))), at = (r) => pin.indexOf(prefKey(r));
    return [...all.filter((r) => at(r) >= 0).sort((a, b) => at(a) - at(b)), ...all.filter((r) => at(r) < 0)];
  }
  function rings(d, prefs) {
    if (!ringsOf(d, prefs).length) return "";
    return `<div class="xb-sh"><h2>${ic("fire")}<span>حلقات المواضيع</span>${SQ}</h2><a class="xb-gal xu-more" href="#/explore/galaxy">${ic("galaxy")}<span>مجرّة المواضيع</span></a></div>
      <div class="xb-rings" id="xb-rings" data-xlz aria-busy="true">${sk("rings")}</div>`;
  }
  function ringList(d, prefs) { // v2.183: filled when «حلقات المواضيع» nears the screen
    const list = ringsOf(d, prefs), day = 864e5;
    return list.map((r, k) => {
        const seen = Date.now() - seenAt(r.key) < day, isNew = r.fresh > 0 && !seen;
        return `<a class="ring${seen ? " seen" : ""}" role="listitem" href="${r.href}" data-seen="${h(r.key)}">${isNew ? `<b class="new">جديد</b>` : ""}<span class="rw"><span class="in">${r.img ? pic(r.img, "s") : `<span class="ph" style="--c:${BADGE[k % BADGE.length]}">${ic(r.icon)}</span>`}</span><i class="badge" style="background:${BADGE[k % BADGE.length]}">${ic(r.icon)}</i></span><span class="rl"><bdi>${h(r.name)}</bdi></span></a>`;
      }).join("");
  }

  /* ---------- v2.172 «بطاقات الاكتشاف» (mockup A «رزمة تحت الغلاف»): a stacked deck of big photo cards right under the rings —
   * a pioneer, a topic or a community you do not follow yet (GET /api/explore/deck), each with a «لأنك…» reason. Drag the top
   * card: it tilts with the finger (transform only); past the threshold, right = follow / join («تابعت!» stamp + toast), left =
   * «بعدين». Three buttons (بعدين · مو مهتم · تابِع) and the arrow keys do the same. A light haptic when the device has one. ---------- */
  const KIND = { user: ["رائد", "Pioneer", "verified"], community: ["مجتمع", "Community", "communities"], topic: ["موضوع", "Topic", "sparkle"] };
  const D = { i: 0, busy: false };
  const buzz = (ms) => { try { if (!RM()) navigator.vibrate?.(ms); } catch { /* no haptics */ } };
  const arPl = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${nInt.format(n)} ${few}` : `${num(n)} ${many}`);
  function deckSub(c) {
    if (c.kind === "user") return [c.role, c.place].filter(Boolean).map((x) => `<bdi>${h(x)}</bdi>`).join(" · ") || `@<bdi>${h(c.handle)}</bdi>`;
    if (c.kind === "community") return [T("مجتمع", "Community"), c.place ? `<bdi>${h(c.place)}</bdi>` : "", T(arPl(c.members, "عضو واحد", "عضوان", "أعضاء", "عضو"), `${num(c.members)} ${c.members === 1 ? "member" : "members"}`)].filter(Boolean).join(" · ");
    return [T("موضوع", "Topic"), c.week ? T(`${arPl(c.week, "قصة واحدة", "قصتان", "قصص", "قصة")} هذا الأسبوع`, `${num(c.week)} ${c.week === 1 ? "story" : "stories"} this week`) : T("ابدأ أول قصة فيه", "Start its first story")].join(" · ");
  }
  function deckCard(c, k) {
    const [ka, ke, kic] = KIND[c.kind] || KIND.topic, name = c.kind === "topic" && EN() && c.nameEn ? c.nameEn : c.name;
    const why = T(c.why, c.whyEn || c.why), tone = c.kind === "user" ? (k % 2 ? "k-o" : "k-p") : c.kind === "community" ? "k-t" : k % 2 ? "k-v" : "k-s";
    const own = c.kind !== "user" || c.cover;
    return `<article class="dk${own ? "" : " noc"}" data-k="${k}" aria-roledescription="${T("بطاقة", "card")}" aria-label="${h(T(ka, ke))}: ${h(name)}">${pic(c.img, "m", "ph")}${own ? "" : `<span class="dface" aria-hidden="true">${face(c, "fi")}</span>`}
      <span class="kind ${tone}" aria-hidden="true">${ic(c.icon && c.kind === "topic" ? c.icon : kic)}<span>${T(ka, ke)}</span></span>
      <div class="body" data-noi18n><h3><bdi>${h(name)}</bdi></h3><p class="sub">${deckSub(c)}</p><span class="why">${ic("sparkle")}<span dir="auto">${h(why)}</span></span></div>
      <b class="stamp yes" aria-hidden="true">${c.kind === "community" ? "انضممت!" : "تابعت!"}</b><b class="stamp no" aria-hidden="true">بعدين</b></article>`;
  }
  function counter(dk) {
    const pos = Math.min(dk.total, dk.done + 1), dots = Array.from({ length: dk.total }, (_, k) => `<i class="${k < pos - 1 ? "done" : k === pos - 1 ? "on" : ""}"></i>`).join("");
    return `<span class="xb-dcount xu-badge" data-noi18n><b>${T(`${nInt.format(pos)} من ${nInt.format(dk.total)}`, `${pos} of ${dk.total}`)}</b><span class="dd" aria-hidden="true">${dots}</span></span>`;
  }
  const deckEnd = () => `<div class="dk-end"><span class="stk">${ic("sparkle")}<span>خلّصت بطاقات اليوم!</span></span><p>بطاقات جديدة كل صباح</p><a href="#/explore/galaxy">${ic("galaxy")}<span>افتح مجرّة المواضيع</span></a></div>`;
  function disc(dk) {
    if (!dk || !dk.items) return "";
    const left = dk.items;
    return `<section class="xb-disc" id="xb-disc" aria-labelledby="xb-disc-h">
      <div class="xb-sh"><h2 id="xb-disc-h">${ic("cards")}<span>بطاقات الاكتشاف</span>${SQ}</h2>${counter(dk)}</div>
      <div class="xb-deckwrap"><div class="xb-deck" id="xb-deck" tabindex="0" role="group" aria-label="${T("رزمة بطاقات الاكتشاف: السهم الأيمن للمتابعة، الأيسر لبعدين", "Discovery cards: right arrow to follow, left arrow for later")}" aria-keyshortcuts="ArrowRight ArrowLeft Delete">${left.length ? left.slice(0, 4).map(deckCard).join("") : deckEnd()}</div><b class="xb-dtoast" role="status" aria-live="polite"></b></div>
      <div class="xb-dkbtns"${left.length ? "" : " hidden"}><button type="button" class="db yes" data-xgo="follow"><i>${ic("join")}</i><span>${left[0]?.cta === "join" ? "انضم" : "تابِع"}</span></button>
        <button type="button" class="db nah" data-xgo="not_interested"><i>${ic("eyeoff")}</i><span>مو مهتم</span></button>
        <button type="button" class="db no" data-xgo="later"><i>${ic("clock")}</i><span>بعدين</span></button></div></section>`;
  }
  function bindDeck() {
    const sec = X.root.querySelector("#xb-disc"), dk = X.d?.deck; if (!sec || !dk) return;
    const deck = sec.querySelector("#xb-deck"), tb = sec.querySelector(".xb-dtoast"), btns = sec.querySelector(".xb-dkbtns");
    const top = () => deck.querySelector(".dk:not(.gone)");
    function lay() {
      [...deck.querySelectorAll(".dk:not(.gone)")].forEach((c, k) => { c.classList.remove("p0", "p1", "p2", "p3", "drag"); c.classList.add("p" + Math.min(k, 3)); c.style.transform = ""; c.toggleAttribute("aria-hidden", k > 0); });
      deck.style.setProperty("--pr", 0);
      const c = dk.items[0], y = btns.querySelector(".yes span");
      if (y && c) y.textContent = c.cta === "join" ? "انضم" : "تابِع";
      const cnt = sec.querySelector(".xb-dcount"); if (cnt) cnt.outerHTML = counter(dk);
      if (!c) { deck.innerHTML = deckEnd(); btns.hidden = true; }
    }
    function stamp(c, dx) {
      const v = Math.max(-1, Math.min(1, dx / 75)), y = c.querySelector(".stamp.yes"), n = c.querySelector(".stamp.no");
      y.style.opacity = Math.max(0, v); y.style.setProperty("--so", Math.max(0, v)); n.style.opacity = Math.max(0, -v); n.style.setProperty("--so", Math.max(0, -v));
    }
    function say(cls, html) { tb.className = "xb-dtoast " + cls; tb.innerHTML = html; void tb.offsetWidth; tb.classList.add("show"); clearTimeout(tb._t); tb._t = setTimeout(() => tb.classList.remove("show"), 1300); }
    async function act(action) {
      const c = top(), item = dk.items[0]; if (!c || !item || D.busy) return;
      if (action === "follow" && item.kind === "community" && item.rulesRequired) { location.hash = item.href; return; } // its rules / questions come first, on its page
      D.busy = true; const dir = action === "follow" ? 1 : -1;
      c.classList.remove("drag"); deck.classList.remove("dragging"); stamp(c, action === "not_interested" ? 0 : dir * 110);
      c.classList.add("gone"); c.style.transform = RM() ? "" : `translate(${dir * 520}px,-60px) rotate(${dir * 32}deg)`;
      const name = item.kind === "topic" && EN() && item.nameEn ? item.nameEn : item.name;
      if (action === "not_interested") say("x", `${ic("eyeoff")}<span>${T("لن نقترح مثلها", "We won't suggest more like this")}</span>`);
      else if (action === "later") say("n", `${ic("clock")}<span>${T("نرجع لها بعدين", "We'll bring it back later")}</span>`);
      else say("y", `${ic("join")}<span>${item.kind === "community" ? T("انضممت إلى", "You joined") : T("تابعت", "You follow")} <bdi>${h(name)}</bdi></span>`);
      buzz(action === "follow" ? 18 : 10);
      dk.items.shift(); dk.done = Math.min(dk.total, dk.done + 1);
      const next = dk.items[3]; if (next) deck.insertAdjacentHTML("beforeend", deckCard(next, dk.done + 3));
      setTimeout(() => c.remove(), RM() ? 0 : 650);
      lay(); D.busy = false;
      if (document.activeElement === document.body) deck.focus({ preventScroll: true });
      try {
        const r = await api("POST", `/api/explore/deck/${enc(item.kind)}/${enc(item.id)}`, { action });
        if (action === "follow") { K.live(item.kind === "community" ? (r.state === "pending" ? "أُرسل طلبك إلى المشرفين" : "انضممت إلى المجتمع") : "تمت المتابعة"); if (typeof refresh === "function") refresh().catch?.(() => { }); }
      } catch (e) { if (typeof toast === "function") toast(e.message); }
    }
    // drag: the top card follows the finger and tilts; the next card rises as it goes
    let x0 = null, y0 = 0, cur = null, pid = null, over = false, moved = false;
    on(deck, "pointerdown", (e) => { const c = top(); if (!c || !c.contains(e.target) || e.button > 0) return; cur = c; x0 = e.clientX; y0 = e.clientY; pid = e.pointerId; over = false; moved = false; c.classList.add("drag"); deck.classList.add("dragging"); c.setPointerCapture?.(e.pointerId); });
    on(deck, "pointermove", (e) => {
      if (x0 === null || e.pointerId !== pid) return; const dx = e.clientX - x0, dy = e.clientY - y0; if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
      cur.style.transform = `translate(${dx}px,${dy * 0.3}px) rotate(${RM() ? 0 : dx / 15}deg)`; stamp(cur, dx); deck.style.setProperty("--pr", Math.min(1, Math.abs(dx) / 140));
      if (Math.abs(dx) > 90 !== over) { over = !over; if (over) buzz(8); }
    });
    const up = (e) => {
      if (x0 === null || (e && e.pointerId !== pid)) return; const dx = e ? e.clientX - x0 : 0; x0 = null;
      if (Math.abs(dx) > 90) act(dx > 0 ? "follow" : "later");
      else { cur.classList.remove("drag"); deck.classList.remove("dragging"); cur.style.transform = ""; stamp(cur, 0); deck.style.setProperty("--pr", 0); }
    };
    on(deck, "pointerup", up); on(deck, "pointercancel", () => up(null));
    on(deck, "click", (e) => { const c = e.target.closest(".dk.p0"); if (moved) { moved = false; return; } if (c && !c.classList.contains("gone") && dk.items[0]) location.hash = dk.items[0].href; }); // a tap opens the card's page; a drag never does
    on(deck, "keydown", (e) => {
      const k = { ArrowRight: "follow", ArrowLeft: "later", Delete: "not_interested", Backspace: "not_interested" }[e.key];
      if (k) { e.preventDefault(); act(k); } else if (e.key === "Enter" && e.target === deck && dk.items[0]) location.hash = dk.items[0].href;
    });
    btns.querySelectorAll("[data-xgo]").forEach((b) => on(b, "click", () => {
      const g = b.dataset.xgo, c = top(); if (!c || D.busy) return;
      b.classList.add("press"); setTimeout(() => b.classList.remove("press"), 180);
      if (g === "not_interested" || RM()) return act(g);
      const dir = g === "follow" ? 1 : -1; c.style.transform = `translate(${dir * 40}px,0) rotate(${dir * 5}deg)`; stamp(c, dir * 110); setTimeout(() => act(g), 260);
    }));
    lay();
  }

  /* ---------- «ألبوم اليوم» bento ---------- */
  const isNewPost = (s) => s && Date.now() - Date.parse(s.createdAt || 0) < 864e5;
  function lead(s) {
    if (!s) return "";
    return `<a class="b lead s2 shade xu-card" href="#/post/${enc(s.id)}">${pic(s.img, "w", "imgfill px")}<span class="tilt">قصة اليوم!</span>
      <span class="bt">${s.topicName ? `<span class="pill">${ic(s.icon)}<bdi>${h(s.topicName)}</bdi></span>` : ""}<h3 dir="auto">${h(s.title)}</h3>
      <span class="meta"><span>${ic("clock")}<span>${num(s.readMin)} د</span></span>${s.views ? `<span>${ic("eye")}${num(s.views)}</span>` : ""}<span>${ic("heart")}${num(s.likes)}</span></span></span></a>`;
  }
  function spot(u) {
    if (!u) return "";
    const big = u.avatar ? (u.avatar["400"] || u.avatar["200"] || u.avatar["64"]) : null;
    return `<section class="b spot r2 xu-card" aria-label="رائد مميز"><span class="tilt">${ic("verified")}<span>رائد مميز</span></span>
      <a class="blob" href="#/u/${enc(u.handle)}" tabindex="-1" aria-hidden="true">${big ? `<img src="${h(big)}" alt="" loading="lazy" decoding="async">` : u.img ? pic(u.img, "m") : `<span class="mono" style="--c:${h(u.color || "#8f55e8")}">${h((u.name || "?")[0])}</span>`}</a>
      <h3><a href="#/u/${enc(u.handle)}"><bdi>${h(u.name)}</bdi></a>${badge(u)}</h3><p>${[u.badge, u.place].filter(Boolean).map((x) => `<bdi>${h(x)}</bdi>`).join(" · ") || `@<bdi>${h(u.handle)}</bdi>`}</p>
      ${u.bio ? `<p class="q">«<bdi>${h(u.bio)}</bdi>»</p>` : ""}
      <div class="nums"><span>${nInt.format(u.posts)} منشور</span><span>${num(u.followers)} متابع</span></div>
      <button type="button" class="fbtn" data-xfollow="${h(u.id)}" aria-pressed="${!!u.following}">${ic(u.following ? "check" : "join")}<span>${u.following ? "تتابعه" : "تابِع"}</span></button></section>`;
  }
  function guideCard(g) {
    if (!g) g = { done: 0, total: 5, next: "profile", steps: [{ key: "profile", title: "أضف صورتك ونبذة عنك", href: "#/me" }] };
    const step = g.steps.find((s) => s.key === g.next), idx = step ? g.steps.indexOf(step) + 1 : g.total, pct = Math.round(g.done / (g.total || 1) * 100);
    return `<a class="b guide xu-card" href="${h(step ? step.href : "#/help")}" data-guide="${h(g.next || "")}"><span class="gl">${ic("guide", "big")}<span class="prog" style="--p:${pct}%" role="img" aria-label="${nInt.format(g.done)} من ${nInt.format(g.total)}"><span>${nInt.format(g.done)}/${nInt.format(g.total)}</span></span></span>
      <h4>${h(step ? step.title : "أكملت دليل الرائد!")}</h4><small>${ic("check")}<span>دليل الرائد · الخطوة ${num(idx)}</span></small></a>`;
  }
  function mini(s) {
    if (!s) return "";
    return `<a class="b mini shade xu-card" href="#/post/${enc(s.id)}">${pic(s.img, "m", "imgfill")}<span class="tilt">${isNewPost(s) ? "جديد" : s.topicName ? `<bdi>${h(s.topicName)}</bdi>` : STORY}</span><span class="bt"><h4 dir="auto">${h(s.title)}</h4></span></a>`;
  }
  function comm(c) {
    if (!c) return "";
    return `<section class="b comm s2 xu-card" aria-label="مجتمع مقترح لك"><span class="tilt">${ic("communities")}<span>مقترح لك</span></span>
      <a class="cimg" href="#/c/${enc(c.id)}" tabindex="-1" aria-hidden="true">${pic(c.img, "m")}</a>
      <div class="ctx"><h3><a href="#/c/${enc(c.id)}"><bdi>${h(c.name)}</bdi></a></h3>${c.descr ? `<p dir="auto">${h(c.descr)}</p>` : ""}
      <div class="cf">${c.faces?.length ? `<span class="stack" aria-hidden="true">${c.faces.map((u) => face(u, "fc")).join("")}</span>` : ""}<small>${num(c.members)} عضو</small>
      <button type="button" class="jbtn" data-xjoin="${h(c.id)}"${c.rulesRequired ? ' data-rules="1"' : ""}>${ic("join")}<span>انضم</span></button></div></div></section>`;
  }
  function tall(s) {
    if (!s) return "";
    return `<a class="b tall shade xu-card" href="#/post/${enc(s.id)}">${pic(s.img, "m", "imgfill")}<span class="tilt">${s.topicName ? `<bdi>${h(s.topicName)}</bdi>` : STORY}</span><span class="bt"><h4 dir="auto">${h(s.title)}</h4><span class="meta"><span>${ic("clock")}<span>${num(s.readMin)} د</span></span></span></span></a>`;
  }
  function post(p) {
    if (!p) return "";
    const local = typeof S !== "undefined" && S.post(p.id), liked = local && DB.reactions?.some((r) => r.target === p.id && r.user === DB.me);
    return `<article class="b post s2 xu-card"><div class="ph2">${face(p.author, "av")}<div class="who"><b><a href="#/u/${enc(p.author?.handle || "")}"><bdi>${h(p.author?.name || "")}</bdi></a>${badge(p.author)}</b><small>${p.topicName ? `<bdi>${h(p.topicName)}</bdi> · ` : ""}${h(K.ago(p.createdAt))}</small></div></div>
      <a class="pi" href="#/post/${enc(p.id)}" tabindex="-1" aria-hidden="true">${pic(p.img, "w", "imgfill px")}${p.topicName ? `<span class="tilt">${ic(p.icon)}<bdi>${h(p.topicName)}</bdi></span>` : ""}</a>
      <p class="pt" dir="auto"><a href="#/post/${enc(p.id)}">${tagged(p.text || p.title)}</a></p>
      <div class="acts">${local ? `<button type="button" class="h" data-react="${h(p.id)}" aria-pressed="${!!liked}" aria-label="أعجبني">` : `<a class="h" href="#/post/${enc(p.id)}" aria-label="أعجبني">`}${ic("heart")}<span>${num(p.likes)}</span>${local ? "</button>" : "</a>"}
        <a class="c" href="#/post/${enc(p.id)}" aria-label="التعليقات">${ic("comment")}<span>${num(p.comments)}</span></a>
        ${local ? `<button type="button" class="s" data-share="${h(p.id)}" aria-label="مشاركة">${ic("share")}</button><button type="button" class="end" data-save="${h(p.id)}" aria-label="حفظ">${ic("bookmark")}</button>` : ""}</div></article>`;
  }
  function bento(a) {
    if (!a) return "";
    const parts = X.bp = bentoParts(a);
    return parts ? `<div class="xb-sh"><h2>${ic("sparkle")}<span>ألبوم اليوم</span>${SQ}</h2></div><div class="bento" id="xb-bento" data-xlz aria-busy="true">${sk("bento")}</div>` : ""; // v2.183: filled near the screen
  }
  function bentoParts(a) {
    return [lead(a.lead), spot(a.pioneer), guideCard(a.guide), mini(a.mini), comm(a.community), ...(a.tall || []).map(tall), post(a.post)].join("");
  }
  const endNote = () => `<div class="xb-end"><span class="stk">${ic("sparkle")}<span>خلّصت ألبوم اليوم!</span></span><p>ألبوم جديد كل صباح</p></div>`;

  function bindAlbum() {
    const b = X.root.querySelector("#xb-bento");
    if (!b) return;
    const f = b.querySelector("[data-xfollow]");
    if (f) on(f, "click", () => {
      const id = f.dataset.xfollow; if (typeof Cmd === "undefined" || !DB.me || DB.me === "u0") { location.hash = "#/u/" + enc(X.d?.album?.pioneer?.handle || ""); return; }
      if (!S.user(id) && X.d?.album?.pioneer) K.ensureUsers([X.d.album.pioneer]);
      Cmd.toggleFollow(id); const onF = !!S.follows(DB.me, id);
      f.setAttribute("aria-pressed", String(onF)); f.innerHTML = `${ic(onF ? "check" : "join")}<span>${onF ? "تتابعه" : "تابِع"}</span>`;
      if (!RM()) f.animate?.([{ transform: "scale(.9)" }, { transform: "scale(1.05)" }, { transform: "none" }], { duration: 360 });
      K.live(onF ? "تمت المتابعة" : "أُلغيت المتابعة");
    });
    const j = b.querySelector("[data-xjoin]");
    if (j) on(j, "click", async () => {
      const id = j.dataset.xjoin; if (j.dataset.rules) { location.hash = "#/c/" + enc(id); return; }
      j.disabled = true;
      try {
        const r = await api("POST", `/api/communities/${enc(id)}/join`, { acceptRules: true }); const ok = r.role && r.role !== "pending";
        j.innerHTML = ok ? `${ic("check")}<span>عضو</span>` : `<span>بانتظار الموافقة</span>`; j.classList.add("on");
        if (!RM()) j.animate?.([{ transform: "scale(.9)" }, { transform: "scale(1.05)" }, { transform: "none" }], { duration: 360 });
        K.live(ok ? "انضممت إلى المجتمع" : "أُرسل طلبك إلى المشرفين");
        if (typeof refresh === "function") refresh().catch?.(() => { });
      } catch (e) { j.disabled = false; if (typeof toast === "function") toast(e.message); }
    });
    const g = b.querySelector("[data-guide]");
    if (g && g.dataset.guide === "security") on(g, "click", () => { api("PUT", "/api/explore/guide/security").catch(() => { }); });
    // stickers bob and photos drift only while the album is on screen
    observe([...b.children], (e) => e.target.classList.toggle("off", !e.isIntersecting), { rootMargin: "60px 0px" });
  }
  function bindRings() { const r = X.root.querySelector("#xb-rings"); if (!r) return; r.querySelectorAll("[data-seen]").forEach((a) => on(a, "click", () => markSeen(a.dataset.seen))); observe([r], (e) => r.classList.toggle("off", !e.isIntersecting)); }

  /* ---------- scroll (v2.177): the page scrolls like every other tab — no parallax, the header is part of the page; the top bar
   * hides and returns as usual. «.solid» is kept on the header past the first screen for anything that still reads it. ---------- */
  function bindScroll() {
    const hdr = X.root.querySelector("#xb-hdr"); let raf = 0;
    const paint = () => { raf = 0; if (X.root?.isConnected) hdr.classList.toggle("solid", scrollY > hdr.offsetTop + hdr.offsetHeight); };
    on(window, "scroll", () => { if (!raf) raf = requestAnimationFrame(paint); }, { passive: true });
    paint();
  }

  /* ---------- v2.183 «أداء ووصول استكشف»: section skeletons + lazy sections ----------
   * sk(shape) = a light placeholder in the section's final shape (rows / tiles / rail cards / rings / bento), built from the shared
   * .xu-card / .xu-row / .xu-tile parts and --xc-* tokens; aria-hidden (the section itself carries aria-busy="true" until it fills).
   * It shimmers only when motion is allowed (still under «تقليل الحركة»). lazy(el, fill) fills a section below the first screen when it
   * comes within 400 px of the viewport (IntersectionObserver; filled at once where IO is missing), then drops aria-busy. */
  const SKB = (c = "") => `<i class="xk-b${c ? " " + c : ""}"></i>`;
  const SK = {
    rows: (n = 4) => `<div class="xu-card xu-list">${`<span class="xu-row">${SKB("xk-ic")}<span class="xk-tx">${SKB("xk-l1")}${SKB("xk-l2")}</span></span>`.repeat(n)}</div>`,
    tiles: (n = 8) => `<div class="xu-card xu-grid">${`<span class="xu-tile">${SKB("xk-ti")}${SKB("xk-tl")}</span>`.repeat(n)}</div>`,
    tabs: (n = 5) => `<div class="xk-tabs">${SKB("xk-tab").repeat(n)}</div>`,
    rail: (n = 3) => `<div class="xk-rail">${`<span class="xu-card xk-rc">${SKB("xk-ph")}<span class="xu-pad">${SKB("xk-l1")}${SKB("xk-l2")}</span></span>`.repeat(n)}</div>`,
    rings: (n = 5) => `<div class="xk-rings">${`<span class="xk-ring">${SKB("xk-rd")}${SKB("xk-tl")}</span>`.repeat(n)}</div>`,
    bento: () => `<div class="xk-bento">${SKB("xu-card xk-bb xk-w")}${SKB("xu-card xk-bb")}${SKB("xu-card xk-bb")}${SKB("xu-card xk-bb xk-w")}</div>`,
    head: () => `<div class="xb-sh xk-sh">${SKB("xk-h")}</div>`
  };
  const sk = (...parts) => `<div class="xk" aria-hidden="true">${parts.map((x) => (typeof x === "string" ? (SK[x] ? SK[x]() : x) : SK[x[0]](x[1]))).join("")}</div>`;
  const LZ = "400px 0px";
  function lazy(el, fill) {
    if (!el) return;
    const go = () => { if (el.dataset.xl) return; el.dataset.xl = 1; Promise.resolve().then(() => fill(el)).catch(() => { }).finally(() => { if (el.isConnected) el.removeAttribute("aria-busy"); }); };
    if (!("IntersectionObserver" in window)) return go();
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: LZ });
    io.observe(el); X.io.push(io); el._xl = go; // el._xl(): fill now (a deep link, «See all», a test or a find-in-page that needs it)
  }
  const fillAll = () => X.root?.querySelectorAll("[data-xlz]").forEach((e) => e._xl?.());

  /* ---------- lifecycle ---------- */
  // v2.183: the first-load skeleton follows the page's real shape — hero (title · search · chips) → «غلاف اليوم» card → the app launcher
  const skeleton = () => `<div class="xb xv xv2 xb-skel" aria-busy="true" aria-label="${T("جارٍ التحميل…", "Loading…")}"><div class="xb-hdr"><span class="skel xv-sk1"></span><span class="xb-srch"></span></div>${sk("head", ["rail", 1], "head", "tiles")}</div>`;
  const XV = /^#\/explore/; // v2.178: every Explore page (the feed, the doors, the galaxy, the reader, the trust pages, the event page) keeps html.xv-on
  function teardown() {
    X.off.splice(0).forEach((f) => { try { f(); } catch { /* gone */ } }); X.io.splice(0).forEach((o) => o.disconnect()); window.MPPulse?.stop();
    clearTimeout(C.t); C.t = 0; if (!XV.test(location.hash || "")) document.documentElement.classList.remove("xv-on"); if (!/^#\/explore\//.test(location.hash || "")) document.documentElement.classList.remove("xb-on"); // the sub-pages keep html.xb-on (and html.xv-on)
  }
  addEventListener("hashchange", () => { if (!isHere() && X.root) { teardown(); X.root = null; } });
  addEventListener("hashchange", () => { if (!XV.test(location.hash || "")) document.documentElement.classList.remove("xv-on"); }); // v2.178: leaving Explore from any of its pages drops the shared look
  function render() {
    teardown(); const d = X.d;
    const pulse = d.pulse && window.MPPulse ? MPPulse.html(d.pulse) : ""; // v2.177: «أبواب الاكتشاف» is the first thing under the search — quick access to every discovery page
    // v2.180 «هيكل استكشف الجديد»: hero (search · chips · counters) → «غلاف اليوم» as a compact card under it → the app launcher (doors +
    // safety + galaxy) → «الآن» (pulse) → «لك» (deck) → topic rings → «ملفات الأسبوع» → «تطبيقات وتجّار» → the full doors directory
    // (#/explore/doors scrolls here) → «ألبوم اليوم» last, before the end note
    const D = window.MPDoors;
    view.innerHTML = `<div class="xb xv xv2${RM() ? " still" : ""}">${header(d)}${cover(d.cover)}${D?.launcher ? D.launcher() : ""}${pulse}${disc(d.deck)}${rings(d.explore, d.deck?.prefs)}${d.deck ? `<section class="xb-mags" id="xb-mags" aria-label="ملفات الأسبوع" aria-busy="true" data-xlz>${sk("head", "rail")}</section><section class="xb-trust" id="xb-trust" aria-label="تطبيقات وتجّار" aria-busy="true" data-xlz>${sk("head", ["tabs", 4], ["rail", 2])}</section>` : ""}${D ? D.html(true, sk("tabs", ["rows", 6])) : ""}${bento(d.album)}${endNote()}</div>`;
    X.root = view.firstElementChild; document.documentElement.classList.add("xb-on", "xv-on");
    bindSearch(); bindCover(); bindDeck(); bindScroll();
    if (d.pulse) window.MPPulse?.bind(X.root.querySelector("#xb-pulse"));
    // v2.183: everything under the first screens fills as it comes within 400 px (lazy): the rings, the two chunk sections, the doors
    // directory's tabs + pane, «ألبوم اليوم». Each shows its skeleton (aria-busy) until then.
    lazy(X.root.querySelector("#xb-rings"), (el) => { el.innerHTML = ringList(d.explore, d.deck?.prefs); el.setAttribute("role", "list"); bindRings(); });
    const chunk = (n, el, fn) => (window.MPChunks ? MPChunks.load(n) : Promise.resolve()).then(fn, () => el.remove());
    lazy(X.root.querySelector("#xb-mags"), (el) => chunk("collections", el, () => window.MPCollections?.rail(el))); // v2.173 «ملفات الأسبوع» (lazy «collections» chunk)
    lazy(X.root.querySelector("#xb-trust"), (el) => chunk("trust", el, () => window.MPTrust?.section(el))); // v2.174 «تطبيقات وتجّار» (lazy «trust» chunk)
    lazy(X.root.querySelector("#xb-doors[data-xlz]"), (el) => D.fill(el));
    lazy(X.root.querySelector("#xb-bento"), (el) => { el.innerHTML = X.bp; bindAlbum(); });
    toDoors(); // v2.175 «نبض الآن» (lazy «pulse» chunk, fetched with the page)
    (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(() => window.MPChunks?.load("galaxy").catch(() => { })); // v2.172: warm the galaxy chunk
  }
  async function load() {
    const me = typeof DB !== "undefined" && DB.me && DB.me !== "u0";
    const dr = (window.MPChunks ? MPChunks.load("doors") : Promise.resolve()).then(() => (me ? window.MPDoors?.data() : null)).catch(() => null); // v2.176 «أبواب الاكتشاف»: chunk + live hints with the page
    const [cv, ex, fy, dk, pl] = await Promise.all([api("GET", "/api/explore/cover").catch(() => null), api("GET", "/api/explore").catch(() => null), api("GET", "/api/explore/foryou?album=1&limit=1").catch(() => null), me ? api("GET", "/api/explore/deck").catch(() => null) : null,
      me ? (window.MPChunks ? MPChunks.load("pulse") : Promise.resolve()).then(() => window.MPPulse?.data()).catch(() => null) : null]); // v2.175: «نبض الآن» — its chunk and data arrive with the page
    if (!cv && !ex && !fy) throw new Error("تعذّر تحميل استكشف");
    const users = [...(cv?.stories || []).map((s) => s.author), ...(ex?.users || []), ...(fy?.users || [])].filter(Boolean);
    K.ensureUsers(users.filter((u) => u.id && u.handle));
    await dr;
    return { cover: cv, explore: ex, album: fy?.album || null, deck: dk && Array.isArray(dk.items) ? dk : null, pulse: pl && Array.isArray(pl.live) ? pl : null };
  }
  async function view_() {
    if (!K.online()) return Views.explore();
    { // v2.176: a cold deep link (#/explore/door/…, #/explore/event/…) reaches this through the discovery chunk's plain «explore» route — hand it to its sub-page
      const [a, b] = (location.hash || "").replace(/^#\/explore\/?/, "").split("?")[0].split("/");
      if (a === "doors") { X.goDoors = 1; location.replace("#/explore"); return; }
      if (a && SUB[a] && (b || ["galaxy", "archive", "editor", "safety"].includes(a))) return sub(a, b);
    }
    if (X.root && X.root.isConnected && view.contains(X.root) && X.d) return toDoors(); // the same page re-rendered by a store refresh: keep it
    if (X.d && Date.now() - X.at < 90e3) { render(); return; } // back from a story: instant
    view.innerHTML = skeleton(); document.documentElement.classList.add("xb-on", "xv-on");
    let d; try { d = await load(); } catch (e) { if (!isHere()) return; document.documentElement.classList.remove("xb-on", "xv-on"); view.innerHTML = `<div class="wrap">${K.errBox(e.message, true)}</div>`; return K.bindRetry(view_); }
    if (!isHere()) return;
    X.d = d; X.at = Date.now(); render();
  }

  /* v2.172: #/explore/galaxy («مجرّة المواضيع») and #/explore/topic/<slug> (the zoomed topic page) live in the lazy «galaxy» chunk
   * (galaxy-ui.js + galaxy.css, a sub-chunk of this one); v2.173: #/explore/c/<id> (the collection reader), #/explore/archive
   * («أرشيف الأعداد») and #/explore/editor (staff) in the lazy «collections» chunk (collections-ui.js + collections.css) */
  /* v2.176: #/explore/doors = this page scrolled to «أبواب الاكتشاف»; #/explore/door/<theme> = a door's hub (lazy «doors» chunk) */
  function toDoors() { if (!X.goDoors) return; X.goDoors = 0; const el = X.root?.querySelector("#xb-doors"); el?._xl?.(); if (el) requestAnimationFrame(() => { scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - 70), behavior: "instant" }); el.querySelector("a")?.focus({ preventScroll: true }); }); }
  const SUB = { door: "doors", galaxy: "galaxy", topic: "galaxy", c: "collections", archive: "collections", editor: "collections", app: "trust", merchant: "trust", safety: "trust", event: "pulse" }; // v2.175: «pulse» = #/explore/event/<id> // v2.174: «trust» = apps, merchants, «مركز الأمان»
  const mod = (n) => (n === "doors" ? window.MPDoors : n === "galaxy" ? window.MPGalaxy : n === "trust" ? window.MPTrust : n === "pulse" ? window.MPPulse : window.MPCollections);
  function sub(a, b) {
    const n = SUB[a]; document.documentElement.classList.add("xb-on", "xv-on"); if (mod(n)) return mod(n).show(a, b);
    view.innerHTML = skeleton(); document.documentElement.classList.add("xb-on", "xv-on");
    (window.MPChunks ? MPChunks.load(n) : Promise.resolve()).then(() => { const [x, y] = location.hash.replace(/^#\/explore\//, "").split("?")[0].split("/"); if (SUB[x] === n && mod(n)) mod(n).show(x, y); }, () => { location.hash = "#/explore"; });
  }
  MPRoutes.extend((a, b) => ({ explore: () => (a === "doors" ? (X.goDoors = 1, location.replace("#/explore")) : a === "galaxy" || a === "archive" || a === "editor" || a === "safety" || ((a === "topic" || a === "c" || a === "app" || a === "merchant" || a === "event" || a === "door") && b) ? sub(a, b) : view_()) }));
  const setPrefs = (p) => { if (X.d?.deck) X.d.deck.prefs = p; };
  window.MPExplore = { view: view_, fill: fillAll, state: () => ({ cover: C.i, stories: C.n, paused: C.user, data: X.d }), go: (n) => coverGo(n), reload: () => { X.d = null; X.root = null; return view_(); },
    kit: { ic, pic, face, badge, vb, src, how, num, nInt, arPl, T, EN, RM, SQ, buzz, skeleton, sk, prefs: () => X.d?.deck?.prefs || null, setPrefs } };
})();
