/* Personalization «المظهر والتخصيص» (phase 44). Lazy chunk `prefs`. FREE for everyone. Contract: docs/integration/p44.md.
 * • Display mode system/light/dark keeps the existing data-theme attribute (DB.settings.theme, applyShell) so every dark-only
 *   rule in the app still applies; colour themes are CSS custom properties generated here per palette (html[data-palette]),
 *   plus a true-black OLED variant for dark (html[data-oled]) and a compact display density (html[data-density]).
 * • The generated CSS (palette + OLED + density + nav order via CSS `order`) is cached in localStorage "mp.ui"; the core
 *   (chunks.js) injects it before first render with a few bytes, so a saved theme never flashes. This chunk then reorders the
 *   nav DOM itself (focus order follows the visual order) and swaps manifest / apple-touch-icon / favicon to the chosen icon.
 * • #/settings/appearance: live preview card (hover/focus a swatch previews it in the card; a tap applies it app-wide with an
 *   «تراجع» back to how things were when the screen opened), mode + OLED, palettes, density, reorderable nav (↑/↓ buttons),
 *   alternate app icon, sync toggle.
 * • Sync: signed in → GET/PUT /api/prefs (namespace `ui`), last write wins per key; realtime "prefs" ping + tab focus re-fetch
 *   keep the user's devices in step. Offline edits stay "dirty" and are pushed on the next sync. No inline handlers (CSP). */
(function PrefsUI() {
  const NAV = ["home", "explore", "communities", "notifications", "menu"];
  const fixNav = (v) => (Array.isArray(v) ? v.map((x) => (x === "me" ? "menu" : x)) : v); // v2.52: «حسابي» → «المزيد» (orders saved before the hub)
  const NAV_L = { home: "الرئيسية", explore: "استكشف", communities: "المجتمعات", notifications: "الإشعارات", menu: "ملفي" };
  /* same table as server/lib/prefs-lib.js: brand gradient, light [accent, accent2, ink], dark [accent, accent2, ink] */
  const PAL = {
    violet: ["بنفسجي", ["#29164f", "#6d3cf4", "#7c3aed"], ["#6d3cf4", "#f1ecff", "#5630c8"], ["#6d3cf4", "#30234f", "#d4c6ff"]], // v2.227: = theme.css defaults
    ocean: ["محيط", ["#0b6bcb", "#1aa3c8", "#4fd1c5"], ["#0b63c1", "#e3f0ff", "#084e98"], ["#5aa9ff", "#0f2338", "#9cccff"]],
    forest: ["غابة", ["#1e7a46", "#3fa34d", "#a3d65c"], ["#1d7a44", "#e3f5e9", "#135a31"], ["#4fd18b", "#10291b", "#9ff0c3"]],
    sunset: ["غروب", ["#e8590c", "#f0396b", "#ffb347"], ["#c2410c", "#fff0e6", "#9a3412"], ["#ff9a5c", "#3a1d0e", "#ffc49e"]],
    rose: ["وردي", ["#d6336c", "#f06595", "#ffa8c5"], ["#c2255c", "#ffe8f0", "#9c1d4a"], ["#ff7aa8", "#3a1424", "#ffb3cd"]],
    gold: ["ذهبي", ["#b7791f", "#d69e2e", "#f6e05e"], ["#8a5a00", "#fff5d6", "#6e4300"], ["#f2c14e", "#33270c", "#ffe08a"]],
    graphite: ["رمادي", ["#374151", "#6b7280", "#9ca3af"], ["#374151", "#eceef2", "#1f2937"], ["#c4cad4", "#1f232a", "#e5e7eb"]],
    teal: ["فيروزي", ["#0b3f3a", "#0f766e", "#14b8a6"], ["#0f766e", "#e0f5f2", "#0b4f49"], ["#0f766e", "#12302d", "#9eeee2"]],
    crimson: ["قرمزي", ["#5c0d1d", "#e11d48", "#fb7185"], ["#be123c", "#ffe8ec", "#8a0f2c"], ["#be123c", "#3a1420", "#ffb3c1"]],
    indigo: ["نيلي", ["#1e1b4b", "#4f46e5", "#818cf8"], ["#4f46e5", "#eef0ff", "#3730a3"], ["#4f46e5", "#232552", "#c7ccff"]],
    amber: ["كهرماني", ["#3f2a05", "#a16207", "#f59e0b"], ["#8a5300", "#fff4dc", "#6b4000"], ["#a16207", "#33270c", "#ffe08a"]],
    navy: ["كحلي", ["#0b1a3f", "#1e3a8a", "#3b82f6"], ["#1e3a8a", "#e6ecfb", "#172c6a"], ["#1e40af", "#16223f", "#b8ccff"]],
    ruby: ["ياقوتي", ["#4c0519", "#be123c", "#f43f5e"], ["#9f1239", "#ffe4e8", "#7a0d2b"], ["#be123c", "#3b1220", "#ffb4c2"]]
  };
  /* v2.228 — colour maths for a free colour: every shade is derived from one accent and checked for WCAG AA */
  const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const toHex = (c) => "#" + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("");
  const mix = (a, b, t) => { const A = hx(a), B = hx(b); return toHex(A.map((x, i) => x + (B[i] - x) * t)); };
  const lum = (h) => { const c = hx(h).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const until = (c, ok, step) => { for (let i = 0; i < 40 && !ok(c); i++) c = step(c); return c; };
  function derive(hex, end) {
    const a = until(hex.toLowerCase(), (c) => contrast(c, "#ffffff") >= 4.6, (c) => mix(c, "#000000", 0.08));
    const a2 = mix(a, "#ffffff", 0.9), ink = until(a, (c) => contrast(c, a2) >= 7, (c) => mix(c, "#000000", 0.1));
    const b3 = end || until(mix(a, "#ffffff", 0.15), (c) => contrast(c, "#ffffff") >= 4.5, (c) => mix(c, "#000000", 0.05));
    const d2 = mix(a, "#18283b", 0.75), dink = until(mix(a, "#ffffff", 0.6), (c) => contrast(c, "#18283b") >= 7, (c) => mix(c, "#ffffff", 0.1));
    return ["", [mix(a, "#000000", 0.6), a, b3], [a, a2, ink], [a, d2, dink]];
  }
  /* optional seasonal looks: [name, accent, gradient end]; «auto» shows the one in season, then returns to your own theme */
  const SEASON = { ramadan: ["رمضان", "#1f6f5c", "#d4a373"], eid: ["العيد", "#7e22ce", "#f59e0b"], national: ["اليوم الوطني", "#006c35", "#2fbf71"], founding: ["يوم التأسيس", "#7a4a24", "#c8a165"] };
  function seasonNow(d = new Date()) {
    let m = 0, day = 0;
    try { const p = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric", day: "numeric" }).formatToParts(d); m = +p.find((x) => x.type === "month").value; day = +p.find((x) => x.type === "day").value; } catch { /* no Hijri calendar */ }
    const gm = d.getMonth() + 1, gd = d.getDate();
    if (m === 9) return "ramadan";
    if ((m === 10 && day <= 3) || (m === 12 && day >= 10 && day <= 13)) return "eid";
    if (gm === 9 && gd >= 22 && gd <= 24) return "national";
    if (gm === 2 && gd >= 21 && gd <= 23) return "founding";
    return "";
  }
  /** the palette in effect: a season (picked, or in season with «auto»), a free colour, or a named theme */
  function effPal(s) {
    const z = s.season || (s.seasonAuto ? seasonNow() : "");
    if (z && SEASON[z]) return derive(SEASON[z][1], SEASON[z][2]);
    if (s.palette === "custom" && /^#[0-9a-f]{6}$/i.test(s.accentHex || "")) return derive(s.accentHex);
    return PAL[s.palette] || PAL.violet;
  }
  const ICONS = { classic: ["الأصلية", "#6d3cf4", "#c04cf0", "#fff"], ocean: ["محيط", "#0b6bcb", "#4fd1c5", "#fff"], forest: ["غابة", "#1e7a46", "#a3d65c", "#fff"], sunset: ["غروب", "#e8590c", "#ffb347", "#fff"], rose: ["وردي", "#d6336c", "#ffa8c5", "#fff"], gold: ["ذهبي", "#8a5a00", "#f6e05e", "#fff"], midnight: ["منتصف الليل", "#000", "#15131d", "#9a7bff"] };
  const LIGHT = { bg: "#f5f4fa", card: "#ffffff", text: "#15121f", muted: "#625c76", line: "#e9e6f2" };
  const DARK = { bg: "#0b0a10", card: "#15131d", text: "#f3f1fa", muted: "#8f89a3", line: "#24212f" };
  const OLED = { bg: "#000", "bg-2": "#000", card: "#000", elev: "#0a0a0a", line: "#1f1f1f", "line-2": "#2a2a2a", glass: "rgba(0,0,0,.85)" };
  /* v2.229 darkness levels: «navy» is theme.css's own dark; «grey» a neutral, softer dark */
  const GREY = { bg: "#16181d", "bg-2": "#1c1f25", card: "#22252c", elev: "#2a2e36", line: "#32363f", "line-2": "#3e434d", glass: "rgba(28,31,37,.86)" };
  /* v2.230: the background catalogue (prefs-bgs.js, same chunk) */
  const BG = window.PrefsBG || { ids: ["plain", "pattern", "dots", "gradient"], groups: [], list: [], has: () => false, group: () => "basic", look: () => null };
  const BGIDS = BG.ids;
  const DEF = { theme: "system", palette: "violet", oled: false, density: "comfortable", nav: NAV, icon: "classic",
    accentHex: "", secondary: "", gradStyle: "theme", season: "", seasonAuto: false, shapes: {}, cardStyle: "shadow", fontScale: 100, font: "default", weight: "normal", leading: "comfortable",
    darkAt: "", darkLevel: "navy", warm: 0, iconStyle: "outline", iconStroke: "normal", iconColor: "theme", iconSize: "m", navStyle: "float", heroStyle: "auto", bg: "plain", chatBg: "plain", bubble: "round", bubbleHex: "", bgLevel: "mid", bgMotion: false, bgSeasonAuto: true, bgWestern: false,
    /* v2.233 «خلفية من وصفك»: the member's own AI image for bg / chatBg = "custom" (server: own stored file only) */ bgCustom: "", chatBgCustom: "" };
  const ENUM = { darkLevel: ["navy", "grey"], iconStyle: ["outline", "duo", "filled"], iconStroke: ["thin", "normal", "bold"], iconColor: ["theme", "neutral", "colorful"], iconSize: ["s", "m", "l"],
    navStyle: ["float", "attached", "icons"], heroStyle: ["auto", "minimal"], bg: BGIDS, chatBg: BGIDS, bgLevel: ["soft", "mid", "strong"], bubble: ["round", "rounded", "sharp"], gradStyle: ["theme", "solid"], cardStyle: ["shadow", "border", "flat"], font: ["default", "naskh", "modern", "compact"], weight: ["normal", "medium", "bold"], leading: ["tight", "comfortable", "loose"] };
  const KEYS = Object.keys(DEF);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ls = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } } };
  const on = () => typeof Remote !== "undefined" && Remote.on && typeof DB !== "undefined" && DB.me;
  const H = document.documentElement;

  /* ---------- state ---------- */
  let saved = {}; try { saved = JSON.parse(ls.get("mp.prefs") || "{}") || {}; } catch { saved = {}; }
  const st = { ...DEF, ...(saved.v || {}) };
  if (typeof DB !== "undefined" && DB.settings && DB.settings.theme) st.theme = DB.settings.theme;
  const dirty = new Set(saved.dirty || []);
  let rev = saved.rev || null, sync = saved.sync !== false;
  const persist = () => ls.set("mp.prefs", JSON.stringify({ v: st, dirty: [...dirty], rev, sync, user: saved.user || null }));
  const okShapes = (v) => !!v && typeof v === "object" && !Array.isArray(v) && Object.entries(v).every(([k, x]) => SHAPE_V[k] && (x in SHAPE_V[k] || ((k === "avatar" || k === "icon") && /^r(?:[0-9]|[1-4][0-9]|50)$/.test(x))));
  const T = "(?:[01][0-9]|2[0-3]):[0-5][0-9]", DARK_AT = new RegExp(`^${T}-${T}$`);
  /* v2.233: an AI background url (mirror of server/lib/prefs-lib.js AIBG_URL) — nothing else ever reaches a CSS url() */
  const AIBG = /^(?:\/media\/|https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[A-Za-z0-9._~-]+)*\/)pf-u_[a-z0-9_]{1,40}-aibg-[0-9a-f]{12}\.webp$/;
  const CUSTOM = { bg: "bgCustom", chatBg: "chatBgCustom" };
  const valid = (k, v) => ENUM[k] ? ENUM[k].includes(v) : k === "darkAt" ? v === "" || DARK_AT.test(v) : k === "warm" ? Number.isInteger(v) && v >= 0 && v <= 40 && v % 5 === 0 : k === "accentHex" || k === "secondary" || k === "bubbleHex" ? v === "" || /^#[0-9a-f]{6}$/i.test(v) : k === "season" ? v === "" || !!SEASON[v] : k === "seasonAuto" || k === "bgMotion" || k === "bgSeasonAuto" || k === "bgWestern" ? typeof v === "boolean" : k === "shapes" ? okShapes(v) : k === "bgCustom" || k === "chatBgCustom" ? v === "" || (typeof v === "string" && v.length <= 300 && AIBG.test(v)) : k === "fontScale" ? Number.isInteger(v) && v >= 90 && v <= 125 && v % 5 === 0 :
    k === "theme" ? ["system", "light", "dark"].includes(v) : k === "palette" ? v === "custom" || !!PAL[v] : k === "oled" ? typeof v === "boolean" : k === "density" ? ["comfortable", "compact"].includes(v) : k === "icon" ? !!ICONS[v] || /^c[0-9a-f]{6}$/.test(v) : k === "nav" ? Array.isArray(v) && v.length === NAV.length && NAV.every((x) => v.includes(x)) : false;
  st.nav = fixNav(st.nav); if (!valid("nav", st.nav)) st.nav = NAV;
  /* the background drift rests on low battery (where the browser tells us) */
  try { navigator.getBattery?.().then((b) => { const f = () => document.documentElement.toggleAttribute("data-lowbat", !b.charging && b.level < 0.2); f(); b.addEventListener("levelchange", f); b.addEventListener("chargingchange", f); }).catch(() => {}); } catch { /* no Battery API */ }

  /* ---------- CSS generation ---------- */
  const vars = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(";");
  function palVars(id, dark, oled) {
    const p = Array.isArray(id) ? id : PAL[id] || PAL.violet, a = dark ? p[3] : p[2];
    return { "brand-1": p[1][0], "brand-2": p[1][1], "brand-3": p[1][2], accent: a[0], accent2: a[1], "accent-ink": a[2], ...(dark && oled ? OLED : {}) };
  }
  /* v2.226 «هوية شاملة»: a chosen palette reaches every surface. Home pins its own violet on body.on-home (homehub.css), so the
   * palette is repeated there with a stronger selector, plus the home-only tokens (hero, chips). --pal-* exist only while a
   * non-default palette is on: identity colours elsewhere read var(--pal-*, <their current colour>), so the default look is unchanged. */
  const PALX = "--pal-grad:linear-gradient(135deg,var(--brand-1),var(--brand-2));--pal-accent:var(--accent);--pal-b2:var(--brand-2)";
  const HOMEX = (dark) => `--accent-soft:var(--accent2);--info:var(--accent);--chip-on-bg:var(--accent);--chip-on-fg:${dark ? "#0b0a10" : "#fff"};--hero-grad:linear-gradient(118deg,color-mix(in srgb,var(--brand-1) 55%,#000),color-mix(in srgb,var(--brand-1) 85%,#000) 48%,var(--brand-1));--hb-hero-bg:radial-gradient(circle at 88% 18%,color-mix(in srgb,var(--brand-3) 30%,transparent),transparent 31%),linear-gradient(128deg,color-mix(in srgb,var(--brand-1) 35%,#000) 0%,color-mix(in srgb,var(--brand-1) 75%,#000) 54%,var(--brand-1) 100%);--hb-hero-sh:0 18px 42px -24px color-mix(in srgb,var(--brand-1) 72%,transparent);--hb-hero-dot:color-mix(in srgb,var(--brand-3) 45%,#fff)`;
  /* Shape registry: each kind is independent of the palette. Nothing is emitted unless a shape is set, so the radii stay
   * exactly as they are by default. .pf-* are the live preview's own copies on #/settings/appearance. */
  const SHAPE_SEL = {
    avatar: ".av,.tb-av,.top-actions .tb-me .tb-av,.post-head .av,.hb-pa .av,body.on-feed .wrap>.post-card .post-head>.av,.pf-av",
    icon: ".icon-btn,.top-actions .icon-btn,.li .ico,a.card>.ei:first-child,.card>span[aria-hidden=true]:first-child>.ei,.hb-action-icon,.hb-center-i,.hb-center-v2 .hb-center-i,.pf-ico",
    button: ".btn,.pf-btn",
    card: ".card,.post-card,body.on-feed #view>.wrap>.card,.card.cm-sec,.pf-card",
    media: ".media,body.on-feed .wrap>.post-card .post-open>.media,body.on-feed .wrap>.post-card .post-open>.gallery,.pf-media"
  };
  const SHAPE_V = {
    avatar: { circle: "50%", squircle: "32%", rounded: "14%", square: "0" },
    icon: { circle: "50%", squircle: "32%", rounded: "14%", square: "0" },
    button: { pill: "999px", rounded: "12px", soft: "6px", sharp: "0" },
    card: { round: "26px", medium: "18px", soft: "8px", sharp: "0" },
    media: { round: "22px", medium: "12px", soft: "4px", sharp: "0" }
  };
  const shapeVal = (k, x) => (x && /^r\d+$/.test(x) ? x.slice(1) + "%" : x && SHAPE_V[k][x]);
  function shapeCss(s) {
    let out = "";
    for (const k of Object.keys(SHAPE_SEL)) {
      const v = s.shapes && shapeVal(k, s.shapes[k]);
      if (v == null) continue;
      out += `html:root:root :is(${SHAPE_SEL[k]}){border-radius:${v}!important}`;
      if (k === "avatar") out += `html:root:root .av.ring::after{border-radius:${v}!important}`;
    }
    return out;
  }
  const FONTS = { naskh: '"Noto Naskh Arabic","Geeza Pro","Traditional Arabic","Times New Roman",serif', modern: 'Tahoma,"Segoe UI","Noto Kufi Arabic",system-ui,sans-serif', compact: '-apple-system,"SF Arabic","Segoe UI","Noto Sans Arabic",system-ui,sans-serif' };
  const FS = { xs: 12, sm: 13, md: 15, lg: 17, xl: 20, "2xl": 22, "3xl": 26, num: 28 };
  /** reading: size, typeface (device fonts only, nothing downloaded), weight, line spacing */
  function typeCss(s) {
    let out = "";
    if (s.fontScale && s.fontScale !== 100) { const k = s.fontScale / 100; out += `html:root:root:root{${Object.entries(FS).map(([n, v]) => `--fs-${n}:${+(v * k).toFixed(2)}px`).join(";")}}html:root:root body{font-size:${+(15.5 * k).toFixed(2)}px}`; }
    if (FONTS[s.font]) out += `html:root:root:root{--font:${FONTS[s.font]}}` + (s.font === "compact" ? "html:root:root body{letter-spacing:-.01em}" : "");
    if (s.weight === "medium") out += "html:root:root body{font-weight:500}"; else if (s.weight === "bold") out += "html:root:root body{font-weight:600}";
    if (s.leading === "tight") out += "html:root:root body,html:root:root .post-card p,html:root:root .bubble{line-height:1.45}"; else if (s.leading === "loose") out += "html:root:root body,html:root:root .post-card p,html:root:root .bubble{line-height:1.85}";
    return out;
  }
  /* v2.229 stage 2b: icons, navigation bar, welcome card, backgrounds, chat — each on its own, over any palette */
  /* v2.230 backgrounds: drawn in the accent of the palette in effect (light and dark each their own), at three strengths,
   * with an optional slow drift that stops under reduced motion (system or app setting) and on low battery */
  const BGO = { soft: [0.12, 0.1], mid: [0.2, 0.17], strong: [0.3, 0.26] };
  /* v2.231 seasonal backgrounds: in season the app background wears the season (Hijri dates via Intl umalqura), then returns
   * to the user's own; world holidays only when «إظهار الأعياد العالمية» is on. The ordinary seasons are picked by hand. */
  function bgSeasonAt(d = new Date(), western = false) {
    let m = 0, day = 0;
    try { const q = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { month: "numeric", day: "numeric" }).formatToParts(d); m = +q.find((x) => x.type === "month").value; day = +q.find((x) => x.type === "day").value; } catch { /* no Hijri calendar */ }
    const gm = d.getMonth() + 1, gd = d.getDate();
    if (m === 9) return day >= 21 ? "qadr" : "lanterns";
    if ((m === 10 && day <= 3) || (m === 12 && day >= 10 && day <= 13)) return "eid";
    if (m === 12 && day >= 8 && day <= 9) return "hajj";
    if (m === 1 && day <= 3) return "kufic";
    if (gm === 9 && gd >= 22 && gd <= 24) return "national";
    if (gm === 2 && gd >= 21 && gd <= 23) return "sadu";
    if (western) {
      if ((gm === 12 && gd === 31) || (gm === 1 && gd === 1)) return "newyear";
      if (gm === 12 && gd >= 24 && gd <= 26) return "xmas";
      if (gm === 10 && gd === 31) return "halloween";
      if (gm === 2 && gd === 14) return "hearts";
      if (gm === 11 && d.getDay() === 4 && gd >= 22 && gd <= 28) return "thanks";
    }
    return "";
  }
  const effBg = (s) => (s.bgSeasonAuto && BG.has(bgSeasonAt(new Date(), s.bgWestern)) && bgSeasonAt(new Date(), s.bgWestern)) || s.bg;
  /* v2.233: the member's AI image under a veil of the page colour (stronger veil = softer background), cover, centred, light and dark */
  const veil = (o) => Math.round(Math.min(85, Math.max(25, (1 - o * 2.2) * 100)));
  function customRule(s, url, sel, page) {
    if (!url || !AIBG.test(url)) return "";
    const [ol, od] = BGO[s.bgLevel] || BGO.mid;
    const one = (o) => { const c = `color-mix(in srgb,var(--bg) ${veil(o)}%,transparent)`; return `background-image:linear-gradient(${c},${c}),url("${url}");background-size:cover;background-position:center;background-repeat:no-repeat${page ? ";background-attachment:fixed" : ""}`; };
    const L = one(ol), D = one(od);
    return `html:root:root ${sel}{${L}}html:root:root[data-theme=dark] ${sel}{${D}}@media (prefers-color-scheme:dark){html:root:root:not([data-theme=light]) ${sel}{${D}}}`;
  }
  function bgRule(s, id, sel, page, url) {
    if (id === "custom") return customRule(s, url, sel, page);
    if (!id || id === "plain" || !BG.has(id)) return "";
    const P = effPal(s), [ol, od] = BGO[s.bgLevel] || BGO.mid, basic = BG.group(id) === "basic";
    const one = (a, o) => { const v = BG.look(id, { a: basic ? "var(--accent)" : a, g: "#e0a800", o }); return v && `background-image:${v.img};background-size:${v.size};background-position:${v.pos || "0 0"};background-repeat:${v.rep || "repeat"}${page ? ";background-attachment:fixed" : ""}`; };
    const L = one(P[2][0], ol), D = one(P[3][2], od);
    let out = `html:root:root ${sel}{${L}}`;
    if (D !== L) out += `html:root:root[data-theme=dark] ${sel}{${D}}@media (prefers-color-scheme:dark){html:root:root:not([data-theme=light]) ${sel}{${D}}}`;
    const v = BG.look(id, { a: "#000", g: "#000", o: 0.2 }), m = page && s.bgMotion && v && /^(\d+)px (\d+)px$/.exec(v.size);
    if (m) out += `@keyframes mp-bgdrift{to{background-position:${m[1] * 4}px ${m[2] * 4}px}}@media (prefers-reduced-motion:no-preference){html:root:root:not([data-a11y~=reduce-motion]):not([data-lowbat]) ${sel}{animation:mp-bgdrift 90s linear infinite}}`;
    return out;
  }
  const TONES = ["#0f766e", "#1d4ed8", "#b45309", "#be123c", "#7e22ce", "#15803d"];
  const ICO = ".li .ico,.hb-action-icon,.hb-center-i,.pf-ico";
  function lookCss(s) {
    let out = "";
    if (s.warm) out += `html[data-theme=dark]::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:2147483646;background:rgba(255,150,40,${(s.warm / 100).toFixed(2)});mix-blend-mode:multiply}`;
    if (s.iconStroke !== "normal") out += `html:root:root :is(.ei,.pf-ico svg){stroke-width:${s.iconStroke === "thin" ? 1.4 : 2.5}}`;
    if (s.iconStyle === "duo") out += "html:root:root :is(.ei,.pf-ico svg){fill:color-mix(in srgb,currentColor 22%,transparent)}";
    else if (s.iconStyle === "filled") out += "html:root:root :is(.ei,.pf-ico svg){fill:color-mix(in srgb,currentColor 55%,transparent)}";
    if (s.iconSize !== "m") { const k = s.iconSize === "s" ? 0.95 : 1.4; out += `html:root:root .ei{width:${k}em;height:${k}em}html:root:root .pf-ico svg{width:${Math.round(18 * k / 1.15)}px;height:${Math.round(18 * k / 1.15)}px}`; }
    if (s.iconColor === "neutral") out += `html:root:root :is(${ICO}){color:var(--text-2)!important}`;
    else if (s.iconColor === "colorful") out += TONES.map((c, i) => `html:root:root :is(.li,.hb-action,.pf-act):nth-of-type(${TONES.length}n+${i + 1}) :is(.ico,.hb-action-icon,.pf-ico){color:${c}!important;background:color-mix(in srgb,${c} 13%,var(--card))!important}`).join("") + TONES.map((c, i) => `html:root:root[data-theme=dark] :is(.li,.hb-action,.pf-act):nth-of-type(${TONES.length}n+${i + 1}) :is(.ico,.hb-action-icon,.pf-ico){color:color-mix(in srgb,${c} 45%,#fff)!important;background:color-mix(in srgb,${c} 24%,var(--card))!important}`).join("");
    if (s.navStyle === "attached") out += "@media (max-width:759px){html:root:root .bottomnav{inset-inline:0;bottom:0;max-width:none;border-radius:0;border-width:1px 0 0;height:calc(var(--nav-h) + env(safe-area-inset-bottom));padding-bottom:env(safe-area-inset-bottom);box-shadow:none}}";
    else if (s.navStyle === "icons") out += "@media (max-width:759px){html:root:root .bottomnav a small{display:none}}";
    if (s.heroStyle === "minimal") out += "html:root:root body.on-home .hb-hero{background:var(--card)!important;color:var(--text)!important;box-shadow:0 0 0 1px var(--line)!important}html:root:root body.on-home .hb-hero :is(h1,h2,b,p,span,small,a,button){color:var(--text)!important}html:root:root body.on-home .hb-hero :is(a,button){background:var(--accent2)!important;border-color:transparent!important;color:var(--accent-ink)!important}html:root:root .pf-hero{background:var(--pv-card)!important;color:var(--pv-text)!important;border:1px solid var(--pv-line)}";
    out += bgRule(s, effBg(s), "body", true, s.bgCustom);
    out += bgRule(s, s.chatBg, ":is(.cm-thread,#msgs,.pf-chat)", false, s.chatBgCustom);
    if (s.bubble !== "round") out += `html:root:root :is(.cm-b,.bubble,.pf-chat span){border-radius:${s.bubble === "rounded" ? 12 : 4}px!important}`;
    if (s.bubbleHex) { const a = derive(s.bubbleHex)[2][0]; out += `html:root:root :is(.cm-m.me .cm-b,.bubble.me,.pf-chat .me){background:${a}!important;color:#fff!important}`; }
    return out;
  }
  function css(s) {
    let out = "";
    const P = effPal(s), own = P !== PAL.violet;
    if (own) {
      const l = vars(palVars(P, false));
      out += `html:root:root{${l};${PALX}}html:root:root body.on-home{${l};${HOMEX(false)}}`;
    }
    const grey = s.darkLevel === "grey" && !s.oled;
    if (own || s.oled || grey) {
      const d = vars({ ...palVars(P, true, s.oled), ...(grey ? GREY : {}) });
      out += `html:root:root[data-theme=dark]{${d}}@media (prefers-color-scheme:dark){html:root:root:not([data-theme=light]){${d}}}`;
      if (own) { const hd = `${d};${HOMEX(true)}`; out += `html:root:root[data-theme=dark] body.on-home{${hd}}@media (prefers-color-scheme:dark){html:root:root:not([data-theme=light]) body.on-home{${hd}}}`; }
    }
    /* secondary colour (gradient end, glow, support colour) and gradient style: on top of any palette, light and dark */
    if (s.secondary) out += `html:root:root,html:root:root[data-theme],html:root:root body.on-home,html:root:root[data-theme] body.on-home{--brand-3:${s.secondary};--brand-support:${s.secondary}}`;
    if (s.gradStyle === "solid") out += "html:root:root,html:root:root[data-theme],html:root:root body.on-home,html:root:root[data-theme] body.on-home{--grad:var(--brand-2);--hero-grad:var(--brand-2);--hb-hero-bg:var(--brand-2);--pal-grad:var(--brand-2)}";
    out += shapeCss(s);
    if (s.cardStyle === "border") out += "html:root:root :is(.card,.post-card,.pf-card){box-shadow:0 0 0 1px var(--line)!important}";
    else if (s.cardStyle === "flat") out += "html:root:root :is(.card,.post-card,.pf-card){box-shadow:none!important;border-color:transparent!important}";
    out += typeCss(s) + lookCss(s);
    if (s.density === "compact") out += "html:root:root{--s3:8px;--s4:12px;--s5:15px;--s6:18px;--r:14px;--nav-h:58px;--top-h:50px}.card{margin-bottom:8px}.post-card{padding:10px 12px 6px}.post-card .actions{margin-top:2px}body{line-height:1.45}";
    if (s.nav.join() !== NAV.join()) out += s.nav.map((r, i) => `.bottomnav a[data-r=${r}]{order:${i + 1}}`).join("") + ".bottomnav .side-only{order:7}.bottomnav .side-compose{order:9}";
    return out;
  }
  /** «مجدول»: dark between two local times (the range may cross midnight) */
  const inDarkAt = (r, d = new Date()) => { const [a, b] = r.split("-").map((t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; }), n = d.getHours() * 60 + d.getMinutes(); return a === b ? false : a < b ? n >= a && n < b : n >= a || n < b; };
  const darkNow = () => (st.darkAt ? inDarkAt(st.darkAt) : st.theme === "dark" || (st.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches));

  /* ---------- apply to the page ---------- */
  function link(rel, href, extra) {
    let l = document.head.querySelector(`link[rel="${rel}"]`);
    if (!l) { l = document.createElement("link"); l.rel = rel; document.head.appendChild(l); }
    if (l.getAttribute("href") !== href) l.href = href;
    if (extra) Object.assign(l, extra);
  }
  function applyIcon() {
    if (!location.protocol.startsWith("http")) return;
    if (st.icon === "classic") { // default icon → the one default manifest in index.html (phase 46: share target, shortcuts, full icon set)
      link("manifest", "/manifest.json");
      link("apple-touch-icon", "/icons/apple-touch-icon-180.png");
      link("icon", "/icons/favicon-32.png", { type: "image/png" });
      return;
    }
    link("manifest", "/api/prefs/manifest.webmanifest?icon=" + st.icon);
    link("apple-touch-icon", `/api/prefs/icons/${st.icon}-180.png`);
    link("icon", `/api/prefs/icons/${st.icon}-192.png`, { type: "image/png" });
  }
  function orderNav() {
    const n = document.querySelector(".bottomnav"); if (!n) return;
    const first = n.querySelector("a[data-r]"), anchor = first ? first.previousElementSibling : null; // keep side-brand etc. in place
    let at = anchor;
    for (const r of st.nav) { const a = n.querySelector(`a[data-r="${r}"]`); if (!a) continue; if (at) at.after(a); else n.prepend(a); at = a; }
  }
  function apply() {
    const c = css(st);
    let el = document.getElementById("mp-ui");
    if (!el) { el = document.createElement("style"); el.id = "mp-ui"; document.head.appendChild(el); }
    if (el !== document.head.lastElementChild) document.head.appendChild(el); // stay after every other stylesheet
    el.textContent = c;
    ls.set("mp.ui", c || null);
    H.dataset.palette = st.palette; H.dataset.density = st.density;
    if (st.oled) H.dataset.oled = ""; else delete H.dataset.oled;
    if (typeof DB !== "undefined" && DB.settings && DB.settings.theme !== st.theme) { DB.settings.theme = st.theme; if (typeof save === "function") save(); }
    const eff = !st.darkAt && (st.theme === "dark" || st.theme === "light") ? st.theme : darkNow() ? "dark" : "light"; // "system" → effective scheme (v2.36)
    if (H.dataset.theme !== eff) { // v2.53: switch with transitions off so no colour animates between schemes (a11y contrast race)
      H.classList.add("no-tx"); H.dataset.theme = eff;
      requestAnimationFrame(() => requestAnimationFrame(() => H.classList.remove("no-tx")));
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = darkNow() ? (st.oled ? "#000000" : DARK.bg) : effPal(st)[2][0];
    orderNav(); applyIcon();
  }
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => apply());
  setInterval(() => { if (st.darkAt && H.dataset.theme !== (darkNow() ? "dark" : "light")) apply(); }, 30000); // «مجدول» switches on time

  /* ---------- server sync ---------- */
  const api = (m, p, b) => Remote.api(m, p, b);
  let pushT = 0, syncing = null;
  let seenAt = 0; // newest server write adopted: a slower, older answer (a pull that crossed a save) must not undo a newer choice
  const tOf = (x) => (typeof x === "number" ? x : Date.parse(x) || 0);
  function adopt(r) {
    if (!r || !r.prefs) return;
    const at = tOf(r.syncedAt);
    if (at && at < seenAt) return;
    if (at) seenAt = at;
    const ui = r.prefs.ui || {}, before = JSON.stringify(st);
    for (const k of KEYS) if (!dirty.has(k)) { const u = k === "nav" ? fixNav(ui[k]) : ui[k], v = k in ui && valid(k, u) ? u : undefined; if (v !== undefined) st[k] = v; }
    rev = r.rev; persist(); apply();
    // re-draw the settings screen only when another device changed something: a needless re-draw under a finger loses the tap
    if (JSON.stringify(st) !== before && /^#\/settings\/appearance/.test(location.hash) && !document.getElementById("mp-ap")?.contains(document.activeElement)) render();
  }
  async function push() {
    if (!on() || !sync || !dirty.size) return;
    const keys = [...dirty], values = Object.fromEntries(keys.map((k) => [k, st[k]]));
    try { const r = await api("PUT", "/api/prefs", { ns: "ui", values }); keys.forEach((k) => { if (JSON.stringify(st[k]) === JSON.stringify(values[k])) dirty.delete(k); }); adopt(r); }
    catch (e) {
      // v2.233: an AI background the server no longer accepts as the member's own (file gone) is cleared instead of blocking every later sync
      const ai = keys.filter((k) => k === "bgCustom" || k === "chatBgCustom");
      if (e?.status === 400 && e?.code === "bad_pref" && ai.length && ai.some((k) => st[k])) { for (const k of ai) st[k] = ""; persist(); apply(); clearTimeout(pushT); pushT = setTimeout(push, 400); return; }
      persist(); /* stays dirty, retried on the next sync */
    }
  }
  function pull(force) {
    if (!on() || !sync) return Promise.resolve();
    return (syncing ||= (async () => {
      try {
        if (dirty.size) await push();
        const r = await api("GET", "/api/prefs?ns=ui" + (!force && rev ? "&rev=" + rev : ""));
        if (!r.unchanged) adopt(r);
      } catch { /* offline: local prefs keep working */ }
      finally { syncing = null; }
    })());
  }
  function set(k, v, opts = {}) {
    if (k === "nav") v = fixNav(v);
    if (!valid(k, v)) return false;
    st[k] = v; if (!opts.local) dirty.add(k);
    persist(); apply();
    clearTimeout(pushT); pushT = setTimeout(push, 400);
    return true;
  }
  // first sign-in on this device (or a different account): adopt that account's prefs; never push another user's edits
  let pulledFor = saved.user || null;
  const meCheck = () => { if (!on() || pulledFor === DB.me) return; if (pulledFor && pulledFor !== DB.me) dirty.clear(); pulledFor = DB.me; saved.user = DB.me; persist(); pull(true); };
  if (typeof hydrate === "function") {
    const _h = hydrate;
    hydrate = function () { const r = _h.apply(this, arguments); setTimeout(meCheck, 0); return r; };
  }
  let esBound = null;
  function bindStream() { const es = typeof Remote !== "undefined" && Remote.es; if (es && es !== esBound) { esBound = es; es.addEventListener("prefs", (e) => { let d = {}; try { d = JSON.parse(e.data); } catch { /* */ } if (!d.rev || d.rev !== rev) pull(true); }); } }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { bindStream(); pull(); } });
  addEventListener("online", () => pull());
  // the old «تلقائي/فاتح/داكن» buttons in #/settings call applyShell(): mirror their choice into these prefs
  if (typeof applyShell === "function") {
    const _as = applyShell;
    applyShell = function () { const r = _as.apply(this, arguments); if (DB.settings.theme && DB.settings.theme !== st.theme && valid("theme", DB.settings.theme)) set("theme", DB.settings.theme); else apply(); return r; };
  }

  /* ---------- #/settings/appearance ---------- */
  let undo = null;
  const tile = (id, pressed, label, body, cls) => `<button type="button" class="pf-t ${cls || ""}" data-pf="${id}" aria-pressed="${pressed}">${body}<span>${esc(label)}</span></button>`;
  const iconArt = (c) => `<i class="pf-ic" style="background:linear-gradient(135deg,${c[1]},${c[2]});color:${c[3]}" aria-hidden="true">+</i>`;
  function previewInto(box, s) {
    const dark = s.darkAt ? inDarkAt(s.darkAt) : s.theme === "dark" || (s.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    const base = dark ? { ...DARK, ...(s.oled ? { bg: "#000", card: "#000", line: "#1f1f1f" } : s.darkLevel === "grey" ? { bg: GREY.bg, card: GREY.card, line: GREY.line } : {}) } : LIGHT;
    const v = { ...base, ...palVars(effPal(s), dark, s.oled) };
    if (s.secondary) v["brand-3"] = s.secondary;
    for (const [k, x] of Object.entries(v)) box.style.setProperty("--pv-" + k, x);
    box.style.setProperty("--pv-grad", s.gradStyle === "solid" ? v["brand-2"] : `linear-gradient(128deg,${v["brand-1"]},${v["brand-2"]} 60%,${v["brand-3"]})`);
    box.classList.toggle("pf-compact", s.density === "compact");
  }
  const PRESETS = {
    calm: ["هادئ", { palette: "ocean", season: "", secondary: "", gradStyle: "solid", cardStyle: "border", leading: "loose", shapes: { avatar: "squircle", icon: "squircle", button: "rounded", card: "medium", media: "medium" } }],
    vivid: ["حيوي", { palette: "sunset", season: "", secondary: "#f59e0b", gradStyle: "theme", cardStyle: "shadow", leading: "comfortable", shapes: { avatar: "circle", icon: "circle", button: "pill", card: "round", media: "round" } }],
    classic: ["كلاسيكي", { palette: "violet", season: "", secondary: "", gradStyle: "theme", cardStyle: "shadow", leading: "comfortable", font: "default", weight: "normal", shapes: {} }],
    night: ["ليلي", { theme: "dark", oled: true, palette: "navy", season: "", secondary: "", gradStyle: "solid", cardStyle: "flat", shapes: { button: "soft", card: "soft", media: "soft" } }]
  };
  const SEC = ["#18a999", "#a855f7", "#f59e0b", "#0ea5e9", "#22c55e", "#f43f5e"];
  const SHAPE_L = { circle: "دائري", squircle: "شبه دائري", rounded: "مستطيل", square: "مربع", pill: "حبة", soft: "شبه حادة", sharp: "حادة", round: "دائرية", medium: "متوسطة" };
  const KIND_L = { avatar: ["الصور الشخصية", "للعرض عندك فقط"], icon: ["حاويات الأيقونات", "الاختصارات والقوائم"], button: ["الأزرار", ""], card: ["البطاقات", ""], media: ["صور ومقاطع المنشورات", ""] };
  const seg = (attr, cur, items, label) => `<div class="seg" role="group" aria-label="${esc(label)}">${items.map(([k, l]) => `<button type="button" ${attr}="${k}" aria-pressed="${cur === k}" class="${cur === k ? "on" : ""}">${esc(l)}</button>`).join("")}</div>`;
  const opts = (attr, cur, items, label, cls) => `<div class="pf-opts ${cls || ""}" role="group" aria-label="${esc(label)}">${items.map(([k, l, art]) => `<button type="button" class="pf-o" ${attr}="${k}" aria-pressed="${cur === k}">${art || ""}<span>${esc(l)}</span></button>`).join("")}</div>`;
  const shapeArt = (k, x) => { const r = shapeVal(k, x), wide = k === "button" || k === "card" || k === "media"; return `<i class="pf-shp${wide ? " w" : ""}" style="border-radius:${wide && r === "999px" ? "999px" : wide ? `calc(${r} * .5)` : r}" aria-hidden="true"></i>`; };
  const PVT = { home: "الرئيسية", post: "منشور", chat: "الرسائل", me: "ملفي" };
  /* v2.230 background picker: a tab per group, a live tile per background (drawn by CSSOM after render: no inline styles) */
  const bgTab = { bg: "", chatBg: "" };
  function bgPicker(key, attr, label) {
    const cur = st[key], groups = (BG.groups.length ? BG.groups : [["basic", "الأساسية"]]).filter(([g]) => g !== "western" || st.bgWestern || BG.group(cur) === "western");
    const tab = groups.some(([g]) => g === bgTab[key]) ? bgTab[key] : cur === "plain" ? "basic" : BG.group(cur);
    const ids = tab === "basic" ? ["plain", ...BG.list.filter((x) => x[1] === "basic").map((x) => x[0])] : BG.list.filter((x) => x[1] === tab).map((x) => x[0]);
    const tabs = `<div class="pf-bgtabs" role="group" aria-label="${esc(label)}: المجموعات">${groups.map(([g, l]) => `<button type="button" data-pfbgt="${key}:${g}" aria-pressed="${g === tab}">${g === "ai" ? '<svg class="ei pf-ai-ic" aria-hidden="true"><use href="#i-sparkle"/></svg>' : ""}${esc(l)}</button>`).join("")}</div>`;
    if (tab === "ai") return tabs + aiPanel(key);
    return `${tabs}
      <div class="pf-opts pf-bgs" role="group" aria-label="${esc(label)}">${ids.map((id) => `<button type="button" class="pf-o" ${attr}="${id}" aria-pressed="${cur === id}"><i class="pf-bgt" data-pfbgv="${id}" aria-hidden="true"><b></b><b></b></i><span>${esc(id === "plain" ? "سادة" : BG.name(id))}</span></button>`).join("")}</div>`;
  }
  /* v2.233 «خلفية من وصفك»: tab «بالذكاء» — the member describes a background, their OWN AI connection draws it (server: POST
   * /api/ai/background, image providers only, daily limit), a preview, «طبّقها» / «جرّب ثانية», and the last few images to reapply. */
  const AI_SUG = ["جبال عسير وقت الغروب", "مجرة بنفسجية وذهبية", "صحراء ونجوم", "تجريدي ناعم بألوان Pi"];
  const ai = { draft: { bg: "", chatBg: "" }, busy: "", res: { bg: "", chatBg: "" }, err: { bg: null, chatBg: null }, info: null, loading: false, focus: "" };
  const aiNames = () => (ai.info?.providers?.length ? ai.info.providers.map((p) => p.name) : ["OpenAI API", "Gemini", "Grok"]).join(" · ");
  const aLink = (href, t) => `<a href="${esc(href)}">${esc(t)}</a>`;
  /** one plain-Arabic line (+ link) per refusal; separate text nodes so the English UI translates each part */
  function aiErr(e) {
    const c = e?.code || "";
    if (c === "no_ai_connection") return `<span>ما عندك اتصال ذكاء بعد.</span> ${aLink("#/aihub", "اربط حسابك من مركز الذكاء")} <span>ثم ارجع وولّد خلفيتك.</span>`;
    if (c === "image_unsupported") return `<span>اتصالك الحالي ما يولّد صور.</span> <span>تشتغل مع: ${esc(aiNames())}.</span> ${aLink("#/aihub", "غيّر اتصالك من مركز الذكاء")}`;
    if (c === "choose_default") return `<span>عندك أكثر من اتصال.</span> ${aLink("#/aihub/defaults", "اختر اتصالك الافتراضي")}`;
    if (c === "plus_required") return `<span>الخلفيات بالذكاء من مركز الذكاء لأعضاء Plus.</span> ${aLink("#/membership", "تفاصيل Plus")}`;
    if (c === "image_limit") { const count = ai.info?.limit || 10; return `<span>وصلت حد اليوم (${count} خلفيات). جرّب بكرة.</span>`; }
    if (c === "quota") return `<span>رصيدك لدى المزوّد ما يكفي. اشحنه هناك وجرّب ثانية.</span>`;
    if (c === "bad_key" || c === "needs_relink") return `<span>مفتاحك لدى المزوّد ما عاد يشتغل.</span> ${aLink("#/aihub", "أعد الربط من مركز الذكاء")}`;
    if (c === "blocked") return `<span>المزوّد رفض هذا الوصف حسب سياسته. غيّر الصياغة وجرّب.</span>`;
    if (c === "rate_limited" || c === "rate" || c === "image_busy") return `<span>شوي شوي، انتظر لحظات وجرّب.</span>`;
    if (c === "offline") return `<span>ما فيه اتصال بالإنترنت. تأكد من الشبكة وجرّب.</span>`;
    if (c === "bad_prompt" || c === "vault_not_configured" || c === "provider_disabled") return `<span>${esc(e.message || "")}</span>`;
    return `<span>ما قدرنا نولّد الخلفية الحين. جرّب بعد شوي.</span>`;
  }
  function aiLoad() {
    if (ai.info || ai.loading || !on()) return;
    ai.loading = true;
    api("GET", "/api/ai/background").then((r) => { ai.info = r; }).catch(() => { ai.info = { limit: 10, used: 0, recent: [], providers: [], connection: null }; })
      .finally(() => { ai.loading = false; if (document.getElementById("mp-ap") && Object.values(bgTab).includes("ai")) render(); });
  }
  function aiPanel(key) {
    aiLoad();
    const ck = CUSTOM[key], cur = st[ck], applied = st[key] === "custom" && !!cur, i = ai.info, res = ai.res[key], err = ai.err[key], busy = ai.busy === key;
    const conn = i?.connection, leftCount = i ? Math.max(0, i.limit - i.used) : null;
    let msg;
    if (busy) msg = "<span>نرسم خلفيتك… قد يأخذ هذا حتى دقيقة.</span>";
    else if (err) msg = aiErr(err);
    else if (!on()) msg = "<span>سجّل دخولك أولاً لتولّد خلفيتك.</span>";
    else if (conn && !conn.images) msg = aiErr({ code: "image_unsupported" });
    else if (i && !conn) msg = aiErr({ code: "no_ai_connection" });
    else {
      const name = conn ? esc(conn.name) : "", count = i ? i.limit : 0;
      msg = conn ? `<span>تُرسم باتصالك أنت (${name}) وتُحتسب على حسابك لدى المزوّد.</span>` : "<span>تُرسم باتصالك أنت في مركز الذكاء وتُحتسب على حسابك لدى المزوّد.</span>";
      if (leftCount != null) msg += ` <span>باقي لك ${leftCount} من ${count} اليوم.</span>`;
    }
    const recent = (i?.recent || []).filter((r) => AIBG.test(r.url));
    return `<div class="pf-ai" data-pfai="${key}">
        <label class="pf-ai-l" for="pf-ai-${key}">صف خلفيتك</label>
        <textarea id="pf-ai-${key}" data-pfaip="${key}" rows="3" maxlength="300" dir="auto" placeholder="مثال: بحر هادئ وقت الفجر بألوان زرقاء ناعمة" aria-describedby="pf-ai-h-${key}">${esc(ai.draft[key])}</textarea>
        <div class="pf-ai-chips" role="group" aria-label="اقتراحات">${AI_SUG.map((t, n) => `<button type="button" class="pf-ai-chip" data-pfaichip="${key}:${n}">${esc(t)}</button>`).join("")}</div>
        <button type="button" class="btn pf-ai-go" data-pfaigen="${key}" ${busy || ai.busy || !on() ? "disabled" : ""} aria-busy="${busy}">${busy ? '<i class="pf-ai-spin" aria-hidden="true"></i><span>جاري التوليد…</span>' : '<svg class="ei" aria-hidden="true"><use href="#i-sparkle"/></svg><span>ولّد خلفية</span>'}</button>
        <p class="pf-note pf-ai-msg${err ? " bad" : ""}" id="pf-ai-h-${key}" role="status" aria-live="polite">${msg}</p>
        ${res && AIBG.test(res) ? `<figure class="pf-ai-pv"><img src="${esc(res)}" alt="معاينة خلفيتك الجديدة" width="144" height="256"><figcaption class="pf-ai-acts">
          <button type="button" class="btn" data-pfaiapply="${key}" ${applied && cur === res ? "disabled" : ""}>${applied && cur === res ? "مطبّقة ✓" : "طبّقها"}</button>
          <button type="button" class="btn ghost" data-pfaiagain="${key}" ${ai.busy ? "disabled" : ""}>جرّب ثانية</button></figcaption></figure>` : ""}
        ${recent.length ? `<h5 class="pf-ai-h">آخر خلفياتك</h5><div class="pf-ai-recent" role="group" aria-label="آخر خلفياتك">${recent.map((r, n) => `<button type="button" class="pf-ai-r" data-pfaiuse="${key}:${n}" aria-pressed="${applied && cur === r.url}" aria-label="تطبيق خلفية سابقة ${n + 1}"><img src="${esc(r.url)}" alt="" width="60" height="107" loading="lazy"></button>`).join("")}</div>` : ""}
        ${applied ? `<button type="button" class="btn ghost pf-ai-off" data-pfaioff="${key}">إزالة خلفيتي بالذكاء</button>` : ""}
      </div>`;
  }
  async function aiGen(key) {
    const t = String(ai.draft[key] || "").replace(/\s+/g, " ").trim();
    if ([...t].length < 3) { ai.err[key] = { code: "bad_prompt", message: "اكتب وصفاً أطول قليلاً." }; ai.focus = `#pf-ai-${key}`; render(); return; }
    if (ai.busy) return;
    ai.busy = key; ai.err[key] = null; ai.focus = `[data-pfaigen="${key}"]`; render();
    try {
      const r = await api("POST", "/api/ai/background", { prompt: t });
      ai.res[key] = r.url; ai.info = { ...(ai.info || {}), used: r.used, limit: r.limit, recent: r.recent };
      ai.focus = `[data-pfaiapply="${key}"]`;
    } catch (e) {
      ai.err[key] = { code: e?.code || "", message: e?.message || "", status: e?.status };
      if (e?.code === "image_limit" && ai.info) ai.info.used = ai.info.limit;
      ai.focus = `#pf-ai-h-${key}`;
    } finally { ai.busy = ""; render(); }
  }
  function aiApply(key, url) { if (!AIBG.test(url || "")) return; if (set(CUSTOM[key], url)) set(key, "custom"); }
  function paintTiles(box) {
    const P = effPal(st), dark = document.documentElement.dataset.theme === "dark", o = (BGO[st.bgLevel] || BGO.mid)[dark ? 1 : 0];
    box.querySelectorAll("[data-pfbgv]").forEach((e) => {
      const id = e.dataset.pfbgv, v = BG.look(id, { a: BG.group(id) === "basic" ? "var(--accent)" : dark ? P[3][2] : P[2][0], g: "#e0a800", o });
      if (!v) return; e.style.backgroundImage = v.img; e.style.backgroundSize = v.size.replace(/(\d+)px/g, (_, n) => Math.round(n * 0.6) + "px"); e.style.backgroundPosition = v.pos || "0 0"; e.style.backgroundRepeat = v.rep || "repeat";
    });
  }
  /* «مشاركة مظهري»: every look option in one pasteable code (not the nav order, the app icon or sync) */
  const SHARE = () => KEYS.filter((k) => k !== "nav" && k !== "icon" && k !== "bgCustom" && k !== "chatBgCustom"); // an AI image is the member's own file
  const b64u = (t) => btoa(unescape(encodeURIComponent(t))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64u = (t) => decodeURIComponent(escape(atob(t.replace(/-/g, "+").replace(/_/g, "/"))));
  const shareCode = () => "MJT1-" + b64u(JSON.stringify(Object.fromEntries(SHARE().filter((k) => JSON.stringify(st[k]) !== JSON.stringify(DEF[k])).map((k) => [k, st[k]]))));
  function readCode(code) {
    const m = /^MJT1-([A-Za-z0-9_-]+)$/.exec(String(code || "").trim()); if (!m) return null;
    let o; try { o = JSON.parse(unb64u(m[1])); } catch { return null; }
    if (!o || typeof o !== "object" || Array.isArray(o)) return null;
    const out = {}; for (const k of SHARE()) { if (k in o) { if (!valid(k, o[k])) return null; out[k] = o[k]; } else out[k] = DEF[k]; }
    return out;
  }
  let pvTab = "home";
  function pvBody(t) {
    const ico = (d) => `<span class="pf-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${d}"/></svg></span>`;
    if (t === "chat") return `<div class="pf-card pf-chat"><span class="them">هلا، كيف الحال؟</span><span class="me">تمام الحمد لله</span><span class="them">نلتقي في المجتمع</span></div>`;
    if (t === "me") return `<div class="pf-card pf-me"><span class="pf-av lg"></span><b>إبراهيم</b><small>@you</small><span class="pf-btn">تعديل الملف</span></div>`;
    const post = `<div class="pf-card pf-post"><div class="pf-ph"><span class="pf-av"></span><div><b>سارة</b> <small>· الآن</small></div></div><p>هكذا ستبدو منشوراتك بذوقك أنت</p><div class="pf-media"></div><span class="pf-btn">متابعة</span> <span class="pf-chip">#تصميم</span></div>`;
    if (t === "post") return post;
    return `<div class="pf-hero"><small>صباح الخير،</small><b>إبراهيم</b></div><div class="pf-acts">${[["M4 20h4L19 9l-4-4L4 16z", "أنشئ"], ["M3 6h18v13H3zM3 10h18", "أنتج"], ["M3 7h18v13H3zM9 7V5h6v2", "اعمل"], ["M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", "اكتشف"]].map(([d, l]) => `<span class="pf-act">${ico(d)}<small>${l}</small></span>`).join("")}</div>${post}`;
  }
  function render() {
    const box = document.getElementById("mp-ap"); if (!box) return;
    if (!undo) undo = JSON.parse(JSON.stringify({ ...st }));
    const custom = st.palette === "custom" && st.accentHex, P = effPal(st), sh = st.shapes || {};
    const aa = contrast(P[2][0], "#ffffff");
    box.innerHTML = `
      <div class="card pf-pv" id="pf-pv" aria-label="معاينة فورية">
        <div class="pf-pvt" role="group" aria-label="المعاينة">${Object.entries(PVT).map(([k, l]) => `<button type="button" data-pvt="${k}" aria-pressed="${pvTab === k}">${l}</button>`).join("")}</div>
        <div class="pf-pvb" role="img" aria-label="معاينة المظهر">${pvBody(pvTab)}</div>
        <div class="pf-pvn">${st.nav.map((r, i) => `<span class="${i === 0 ? "on" : ""}">${esc(NAV_L[r])}</span>`).join("")}</div></div>
      <div class="pf-bar"><button type="button" class="btn ghost" id="pf-undo">↶ تراجع</button><button type="button" class="btn ghost" id="pf-reset">الإعدادات الافتراضية</button><button type="button" class="btn ghost" id="pf-rand">فاجئني</button></div>
      <nav class="pf-tabs" aria-label="أقسام المظهر">${[["c", "الألوان"], ["d", "الداكن"], ["s", "الأشكال"], ["i", "الأيقونات"], ["f", "الخط"], ["u", "الواجهة"]].map(([k, l]) => `<button type="button" data-pfgo="${k}">${l}</button>`).join("")}</nav>

      <section class="card" id="pf-s-c"><h3>إطلالات جاهزة</h3><p class="muted pf-note">نقطة بداية فقط، وبعدها غيّر أي خيار وحده.</p>
        ${opts("data-pfpre", "", Object.entries(PRESETS).map(([k, p]) => [k, p[0]]), "إطلالات جاهزة", "c4")}
        <h4>اللون الأساسي</h4>
        <div class="pf-grid" role="group" aria-label="سمة الألوان">${Object.entries(PAL).map(([id, p]) => tile("pal:" + id, !st.season && st.palette === id, p[0], `<i class="pf-sw" style="background:linear-gradient(135deg,${p[1][0]},${p[1][1]} 60%,${p[1][2]})" aria-hidden="true"></i>`)).join("")}
          <label class="pf-t pf-pick${custom && !st.season ? " on" : ""}"><input type="color" id="pf-acc" value="${esc(st.accentHex || effPal(st)[2][0])}" aria-label="لون مخصص"><i class="pf-sw pf-rainbow" aria-hidden="true">+</i><span>لون مخصص</span></label></div>
        <p class="pf-note"><span class="pf-aa">✓ <span>مقروء</span> <bdi>${aa.toFixed(1)}:1</bdi></span> أي لون تختاره يُصحَّح تلقائياً حتى تبقى الأزرار والنصوص واضحة.</p>
        <h4>اللون الثانوي</h4><p class="muted pf-note">نهاية التدرج والتوهج واللمسات الثانوية.</p>
        <div class="pf-sec" role="group" aria-label="اللون الثانوي"><button type="button" class="pf-sc none" data-pfsec="" aria-pressed="${!st.secondary}" aria-label="من السمة"></button>${SEC.map((c) => `<button type="button" class="pf-sc" data-pfsec="${c}" aria-pressed="${st.secondary === c}" style="background:${c}" aria-label="${c}"></button>`).join("")}<label class="pf-sc pf-rainbow"><input type="color" id="pf-sec" value="${esc(st.secondary || "#a855f7")}" aria-label="لون ثانوي مخصص">+</label></div>
        <h4>بطاقة الترحيب والأزرار</h4>${seg("data-pfgrad", st.gradStyle, [["theme", "تدرّج من لوني"], ["solid", "لون واحد"]], "التدرج")}
        <h4>سمات موسمية</h4>
        <div class="pf-sea" role="group" aria-label="سمات موسمية">${Object.entries(SEASON).map(([k, z]) => `<button type="button" class="pf-o" data-pfsea="${k}" aria-pressed="${st.season === k}"><i style="background:linear-gradient(135deg,${z[1]},${z[2]})" aria-hidden="true"></i><span>${esc(z[0])}</span></button>`).join("")}</div>
        <label class="chk"><input type="checkbox" id="pf-seaauto" ${st.seasonAuto ? "checked" : ""}> تفعيل تلقائي في موسمها ثم الرجوع لسمتي</label></section>

      <section class="card" id="pf-s-d"><h3>الوضع الداكن</h3>${seg("data-pfmode", st.darkAt ? "sched" : st.theme, [["system", "تلقائي"], ["light", "فاتح"], ["dark", "داكن"], ["sched", "مجدول"]], "وضع العرض")}
        ${st.darkAt ? `<div class="pf-times"><label>من <input type="time" id="pf-from" value="${esc(st.darkAt.split("-")[0])}"></label><label>إلى <input type="time" id="pf-to" value="${esc(st.darkAt.split("-")[1])}"></label></div><p class="muted pf-note">يتحوّل للداكن بين هذين الوقتين على جهازك.</p>` : ""}
        <h4>درجة الداكن</h4>${opts("data-pfdark", st.oled ? "black" : st.darkLevel, [["grey", "رمادي مريح", '<i class="pf-dk pf-dk-grey" aria-hidden="true"></i>'], ["navy", "كحلي", '<i class="pf-dk pf-dk-navy" aria-hidden="true"></i>'], ["black", "أسود OLED", '<i class="pf-dk pf-dk-black" aria-hidden="true"></i>']], "درجة الداكن")}
        <h4>ضوء دافئ للعين ليلاً</h4><label class="pf-range"><span>بارد</span><input type="range" id="pf-warm" min="0" max="40" step="5" value="${st.warm}" aria-label="ضوء دافئ للعين ليلاً"><span>دافئ</span></label>
        <h4>كثافة العرض</h4>${seg("data-pfden", st.density, [["comfortable", "مريح"], ["compact", "مضغوط"]], "كثافة العرض")}</section>

      <section class="card" id="pf-s-s"><h3>الأشكال والحواف</h3><p class="muted pf-note">كل عنصر له شكله، مستقل عن الألوان والسمات.</p>
        ${Object.keys(SHAPE_V).map((k) => {
          const cur = sh[k] || "", rv = /^r\d+$/.test(cur) ? +cur.slice(1) : (k === "avatar" || k === "icon") ? parseInt(SHAPE_V[k][cur] || "32", 10) : 0;
          return `<div class="pf-el"><b>${KIND_L[k][0]}</b>${KIND_L[k][1] ? `<small class="muted">${KIND_L[k][1]}</small>` : ""}</div>${opts("data-pfshape", k + ":" + cur, Object.keys(SHAPE_V[k]).map((x) => [k + ":" + x, SHAPE_L[x], shapeArt(k, x)]), KIND_L[k][0], "c4")}
          ${k === "avatar" || k === "icon" ? `<label class="pf-range"><span>حاد</span><input type="range" min="0" max="50" step="2" value="${rv}" data-pfr="${k}" aria-label="درجة استدارة ${KIND_L[k][0]}"><span>دائري</span></label>` : ""}`;
        }).join("")}
        <h4>نمط البطاقات</h4>${seg("data-pfcs", st.cardStyle, [["shadow", "بظل"], ["border", "بحدود"], ["flat", "مسطحة"]], "نمط البطاقات")}</section>

      <section class="card" id="pf-s-i"><h3>الأيقونات</h3>
        <h4>النمط</h4>${opts("data-pfist", st.iconStyle, [["outline", "خطية"], ["duo", "ثنائية اللون"], ["filled", "ممتلئة"]], "نمط الأيقونات")}
        <h4>سُمك الخط</h4>${seg("data-pfisw", st.iconStroke, [["thin", "رفيع"], ["normal", "عادي"], ["bold", "عريض"]], "سمك خط الأيقونات")}
        <h4>لون الأيقونات</h4>${seg("data-pficol", st.iconColor, [["theme", "لوني الأساسي"], ["neutral", "محايد"], ["colorful", "ملوّنة"]], "لون الأيقونات")}
        <h4>الحجم</h4>${seg("data-pfisz", st.iconSize, [["s", "صغير"], ["m", "متوسط"], ["l", "كبير"]], "حجم الأيقونات")}
        <h4>أيقونة التطبيق</h4><div class="pf-grid" role="group" aria-label="أيقونة التطبيق">${Object.entries(ICONS).map(([id, c]) => tile("ic:" + id, st.icon === id, c[0], iconArt(c))).join("")}
          <label class="pf-t pf-pick${/^c[0-9a-f]{6}$/.test(st.icon) ? " on" : ""}"><input type="color" id="pf-icc" value="${/^c[0-9a-f]{6}$/.test(st.icon) ? "#" + st.icon.slice(1) : "#6d3cf4"}" aria-label="أيقونة بلوني"><i class="pf-ic pf-rainbow" aria-hidden="true">+</i><span>بلوني</span></label></div>
        <p class="muted pf-note">تظهر الأيقونة الجديدة عند إضافة التطبيق إلى الشاشة الرئيسية؛ على بعض الأجهزة يلزم إعادة إضافته.</p></section>

      <section class="card" id="pf-s-f"><h3>الخط والقراءة</h3>
        <h4>حجم الخط</h4><label class="pf-range"><span class="sm">أ</span><input type="range" id="pf-fs" min="90" max="125" step="5" value="${st.fontScale}" aria-label="حجم الخط"><span class="lg">أ</span><output id="pf-fsv">${st.fontScale}%</output></label>
        <h4>نوع الخط</h4>${opts("data-pffont", st.font, [["default", "الافتراضي"], ["naskh", "نسخي"], ["modern", "عصري"], ["compact", "مضغوط"]], "نوع الخط", "c4")}
        <p class="muted pf-note">من خطوط جهازك فقط، بدون تحميل إضافي.</p>
        <h4>سُمك النص</h4>${seg("data-pfw", st.weight, [["normal", "عادي"], ["medium", "متوسط"], ["bold", "عريض"]], "سمك النص")}
        <h4>تباعد الأسطر</h4>${seg("data-pflead", st.leading, [["tight", "مضغوط"], ["comfortable", "مريح"], ["loose", "واسع"]], "تباعد الأسطر")}
        <a class="li pf-link" href="#/settings/display"><span>التباين العالي وتقليل الحركة</span><small class="muted">إمكانية الوصول</small></a></section>

      <section class="card" id="pf-s-u"><h3>الواجهة والخلفيات</h3>
        <h4>شريط التنقل</h4>${seg("data-pfnav", st.navStyle, [["float", "عائم"], ["attached", "ملتصق"], ["icons", "أيقونات فقط"]], "شريط التنقل")}
        <ol class="pf-nav" aria-label="ترتيب شريط التنقل">${st.nav.map((r, i) => `<li><span>${esc(NAV_L[r])}</span><button type="button" class="btn ghost" data-pfup="${r}" ${i === 0 ? "disabled" : ""} aria-label="تحريك ${esc(NAV_L[r])} للأعلى">↑</button><button type="button" class="btn ghost" data-pfdn="${r}" ${i === NAV.length - 1 ? "disabled" : ""} aria-label="تحريك ${esc(NAV_L[r])} للأسفل">↓</button></li>`).join("")}</ol>
        <h4>بطاقة الترحيب</h4>${seg("data-pfhero", st.heroStyle, [["auto", "بألواني"], ["minimal", "بسيطة"]], "بطاقة الترحيب")}
        <h4>خلفية التطبيق</h4>${bgPicker("bg", "data-pfbg", "خلفية التطبيق")}
        <h4>شدة الخلفية</h4>${seg("data-pfbgl", st.bgLevel, [["soft", "خفيفة"], ["mid", "متوسطة"], ["strong", "واضحة"]], "شدة الخلفية")}
        <label class="chk pf-gap"><input type="checkbox" id="pf-bgm" ${st.bgMotion ? "checked" : ""}> حركة خفيفة للخلفية</label>
        <label class="chk"><input type="checkbox" id="pf-bgsea" ${st.bgSeasonAuto ? "checked" : ""}> تلبس المواسم تلقائياً ثم ترجع لخلفيتي</label>
        <label class="chk"><input type="checkbox" id="pf-bgwest" ${st.bgWestern ? "checked" : ""}> إظهار الأعياد العالمية</label>
        <p class="muted pf-note">الحركة تتوقف مع «تقليل الحركة» وعند انخفاض البطارية. كل الخلفيات بلونك وتتبع الوضع الداكن. المواسم: رمضان والعشر الأواخر والعيدين والحج ورأس السنة الهجرية واليوم الوطني ويوم التأسيس.</p>
        <h4>فقاعات الرسائل</h4><div class="pf-chat pf-card" aria-hidden="true"><span class="them">هلا، كيف الحال؟</span><span class="me">تمام الحمد لله</span></div>
        ${seg("data-pfbub", st.bubble, [["round", "دائرية"], ["rounded", "مستديرة"], ["sharp", "حادة"]], "شكل الفقاعات")}
        <div class="pf-sec pf-gap" role="group" aria-label="لون فقاعاتي"><button type="button" class="pf-sc none" data-pfbubc="" aria-pressed="${!st.bubbleHex}" aria-label="لون التطبيق"></button>${SEC.map((c) => `<button type="button" class="pf-sc" data-pfbubc="${c}" aria-pressed="${st.bubbleHex === c}" style="background:${c}" aria-label="${c}"></button>`).join("")}<label class="pf-sc pf-rainbow"><input type="color" id="pf-bubc" value="${esc(st.bubbleHex || "#a855f7")}" aria-label="لون فقاعات مخصص">+</label></div>
        <h4>خلفية المحادثات</h4>${bgPicker("chatBg", "data-pfcbg", "خلفية المحادثات")}
        <h4>مشاركة مظهري</h4>
        <div class="pf-code"><input id="pf-code" readonly value="${esc(shareCode())}" aria-label="رمز مظهري" dir="ltr"><button type="button" class="btn" id="pf-copy">نسخ</button></div>
        <div class="pf-code"><input id="pf-paste" placeholder="الصق رمز مظهر هنا" aria-label="رمز مظهر من عضو آخر" dir="ltr"><button type="button" class="btn ghost" id="pf-apply">تطبيق</button></div>
        <p class="muted pf-note" id="pf-code-st" role="status">أي عضو يلصق الرمز يطبّق مظهرك بضغطة، وتقدر ترجع لمظهرك السابق بـ«تراجع».</p></section>
      <div class="card"><label class="chk"><input type="checkbox" id="pf-sync" ${sync ? "checked" : ""} ${on() ? "" : "disabled"}> مزامنة هذه الإعدادات بين أجهزتي</label>
        <p class="muted pf-note" id="pf-st" role="status">${on() ? (sync ? "تُحفظ في حسابك وتصل إلى أجهزتك الأخرى تلقائياً." : "محفوظة على هذا الجهاز فقط.") : "سجّل الدخول لمزامنتها بين أجهزتك."}</p></div>`;
    previewInto(box.querySelector("#pf-pv"), st);
    const keepFocus = (sel) => setTimeout(() => document.querySelector(sel)?.focus(), 0);
    const re = () => { render(); };
    const on2 = (sel, ev, fn) => box.querySelectorAll(sel).forEach((b) => b.addEventListener(ev, (e) => fn(b, e)));
    on2("[data-pvt]", "click", (b) => { pvTab = b.dataset.pvt; re(); keepFocus(`[data-pvt="${pvTab}"]`); });
    on2("[data-pfgo]", "click", (b) => box.querySelector("#pf-s-" + b.dataset.pfgo)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }));
    on2("[data-pfmode]", "click", (b) => {
      const m = b.dataset.pfmode;
      if (m === "sched") { if (!st.darkAt) set("darkAt", "20:00-06:00"); } else { set("darkAt", ""); set("theme", m); if (typeof applyShell === "function") applyShell(); }
      re(); keepFocus(`[data-pfmode="${m}"]`);
    });
    const times = () => { const f = box.querySelector("#pf-from")?.value, t = box.querySelector("#pf-to")?.value; if (f && t && valid("darkAt", f + "-" + t)) set("darkAt", f + "-" + t); };
    box.querySelector("#pf-from")?.addEventListener("change", times); box.querySelector("#pf-to")?.addEventListener("change", times);
    on2("[data-pfdark]", "click", (b) => { const v = b.dataset.pfdark; if (v === "black") set("oled", true); else { set("oled", false); set("darkLevel", v); } re(); keepFocus(`[data-pfdark="${v}"]`); });
    const warm = box.querySelector("#pf-warm"); warm.addEventListener("change", () => { set("warm", +warm.value); re(); keepFocus("#pf-warm"); });
    const one = (attr, key) => on2(`[${attr}]`, "click", (b) => { const v = b.getAttribute(attr); set(key, v); re(); keepFocus(`[${attr}="${v}"]`); });
    one("data-pfist", "iconStyle"); one("data-pfisw", "iconStroke"); one("data-pficol", "iconColor"); one("data-pfisz", "iconSize");
    one("data-pfnav", "navStyle"); one("data-pfhero", "heroStyle"); one("data-pfbg", "bg"); one("data-pfcbg", "chatBg"); one("data-pfbgl", "bgLevel");
    on2("[data-pfbgt]", "click", (b) => { const [k, g] = b.dataset.pfbgt.split(":"); bgTab[k] = g; re(); keepFocus(`[data-pfbgt="${k}:${g}"]`); });
    /* v2.233 «بالذكاء» */
    on2("[data-pfaip]", "input", (b) => { ai.draft[b.dataset.pfaip] = b.value; });
    on2("[data-pfaichip]", "click", (b) => { const [k, n] = b.dataset.pfaichip.split(":"); ai.draft[k] = AI_SUG[+n] || ""; ai.err[k] = null; re(); keepFocus(`#pf-ai-${k}`); });
    on2("[data-pfaigen]", "click", (b) => aiGen(b.dataset.pfaigen));
    on2("[data-pfaiagain]", "click", (b) => aiGen(b.dataset.pfaiagain));
    on2("[data-pfaiapply]", "click", (b) => { const k = b.dataset.pfaiapply; aiApply(k, ai.res[k]); re(); keepFocus(`[data-pfaiagain="${k}"]`); });
    on2("[data-pfaiuse]", "click", (b) => { const [k, n] = b.dataset.pfaiuse.split(":"), r = (ai.info?.recent || []).filter((x) => AIBG.test(x.url))[+n]; if (r) aiApply(k, r.url); re(); keepFocus(`[data-pfaiuse="${k}:${n}"]`); });
    on2("[data-pfaioff]", "click", (b) => { const k = b.dataset.pfaioff; set(k, "plain"); re(); keepFocus(`#pf-ai-${k}`); });
    if (ai.focus) { keepFocus(ai.focus); ai.focus = ""; }
    box.querySelector("#pf-bgm").addEventListener("change", (e) => { set("bgMotion", e.target.checked); re(); });
    box.querySelector("#pf-bgsea").addEventListener("change", (e) => { set("bgSeasonAuto", e.target.checked); re(); });
    box.querySelector("#pf-bgwest").addEventListener("change", (e) => { set("bgWestern", e.target.checked); re(); });
    paintTiles(box); one("data-pfbub", "bubble"); one("data-pfbubc", "bubbleHex");
    box.querySelector("#pf-bubc").addEventListener("change", (e) => { set("bubbleHex", e.target.value.toLowerCase()); re(); });
    box.querySelector("#pf-icc").addEventListener("change", (e) => { set("icon", "c" + e.target.value.toLowerCase().slice(1)); re(); });
    box.querySelector("#pf-copy").addEventListener("click", async () => { const c = box.querySelector("#pf-code"); let ok = false; try { await navigator.clipboard.writeText(c.value); ok = true; } catch { c.select(); } box.querySelector("#pf-code-st").textContent = ok ? "نُسخ الرمز." : "حدّد الرمز وانسخه."; });
    box.querySelector("#pf-apply").addEventListener("click", () => {
      const o = readCode(box.querySelector("#pf-paste").value);
      if (!o) { box.querySelector("#pf-code-st").textContent = "هذا الرمز غير صالح."; return; }
      for (const [k, v] of Object.entries(o)) if (JSON.stringify(st[k]) !== JSON.stringify(v)) set(k, v);
      if (typeof applyShell === "function") applyShell(); re(); const st2 = document.getElementById("pf-code-st"); if (st2) st2.textContent = "طُبّق المظهر. «تراجع» يعيدك لمظهرك السابق.";
    });
    on2("[data-pfden]", "click", (b) => { set("density", b.dataset.pfden); re(); keepFocus(`[data-pfden="${b.dataset.pfden}"]`); });
    on2("[data-pfpre]", "click", (b) => { for (const [k, v] of Object.entries(PRESETS[b.dataset.pfpre][1])) set(k, v); if (typeof applyShell === "function") applyShell(); re(); keepFocus(`[data-pfpre="${b.dataset.pfpre}"]`); });
    box.querySelector("#pf-acc").addEventListener("input", (e) => { st.accentHex = e.target.value; previewInto(box.querySelector("#pf-pv"), { ...st, palette: "custom", season: "" }); });
    box.querySelector("#pf-acc").addEventListener("change", (e) => { set("accentHex", e.target.value.toLowerCase()); set("season", ""); set("palette", "custom"); re(); });
    on2("[data-pfsec]", "click", (b) => { set("secondary", b.dataset.pfsec); re(); keepFocus(`[data-pfsec="${b.dataset.pfsec}"]`); });
    box.querySelector("#pf-sec").addEventListener("change", (e) => { set("secondary", e.target.value.toLowerCase()); re(); });
    on2("[data-pfgrad]", "click", (b) => { set("gradStyle", b.dataset.pfgrad); re(); keepFocus(`[data-pfgrad="${b.dataset.pfgrad}"]`); });
    on2("[data-pfsea]", "click", (b) => { const z = b.dataset.pfsea; set("season", st.season === z ? "" : z); re(); keepFocus(`[data-pfsea="${z}"]`); });
    box.querySelector("#pf-seaauto").addEventListener("change", (e) => { set("seasonAuto", e.target.checked); re(); });
    on2("[data-pfshape]", "click", (b) => { const [k, x] = b.dataset.pfshape.split(":"); set("shapes", { ...(st.shapes || {}), [k]: x }); re(); keepFocus(`[data-pfshape="${k}:${x}"]`); });
    on2("[data-pfr]", "change", (b) => { const k = b.dataset.pfr; set("shapes", { ...(st.shapes || {}), [k]: "r" + b.value }); re(); keepFocus(`[data-pfr="${k}"]`); });
    on2("[data-pfcs]", "click", (b) => { set("cardStyle", b.dataset.pfcs); re(); keepFocus(`[data-pfcs="${b.dataset.pfcs}"]`); });
    const fs = box.querySelector("#pf-fs");
    fs.addEventListener("input", () => { box.querySelector("#pf-fsv").textContent = fs.value + "%"; });
    fs.addEventListener("change", () => { set("fontScale", +fs.value); re(); keepFocus("#pf-fs"); });
    on2("[data-pffont]", "click", (b) => { set("font", b.dataset.pffont); re(); keepFocus(`[data-pffont="${b.dataset.pffont}"]`); });
    on2("[data-pfw]", "click", (b) => { set("weight", b.dataset.pfw); re(); keepFocus(`[data-pfw="${b.dataset.pfw}"]`); });
    on2("[data-pflead]", "click", (b) => { set("leading", b.dataset.pflead); re(); keepFocus(`[data-pflead="${b.dataset.pflead}"]`); });
    box.querySelectorAll("[data-pf]").forEach((b) => {
      const [kind, id] = b.dataset.pf.split(":");
      b.addEventListener("click", () => { if (kind === "pal") { set("season", ""); set("palette", id); } else set("icon", id); re(); setTimeout(() => document.querySelector(`[data-pf="${kind}:${id}"]`)?.focus(), 0); });
      if (kind === "pal") {
        const pv = () => previewInto(box.querySelector("#pf-pv"), { ...st, palette: id, season: "", seasonAuto: false });
        const back = () => previewInto(box.querySelector("#pf-pv"), st);
        b.addEventListener("pointerenter", pv); b.addEventListener("focus", pv); b.addEventListener("pointerleave", back); b.addEventListener("blur", back);
      }
    });
    const move = (r, d) => { const n = [...st.nav], i = n.indexOf(r), j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; set("nav", n); re(); setTimeout(() => (document.querySelector(`[data-pf${d < 0 ? "up" : "dn"}="${r}"]:not([disabled])`) || document.querySelector(`[data-pf${d < 0 ? "dn" : "up"}="${r}"]`))?.focus(), 0); };
    box.querySelectorAll("[data-pfup]").forEach((b) => b.addEventListener("click", () => move(b.dataset.pfup, -1)));
    box.querySelectorAll("[data-pfdn]").forEach((b) => b.addEventListener("click", () => move(b.dataset.pfdn, 1)));
    box.querySelector("#pf-undo").addEventListener("click", () => { const u = undo; for (const k of KEYS) if (JSON.stringify(st[k]) !== JSON.stringify(u[k])) set(k, u[k]); if (typeof applyShell === "function") applyShell(); re(); });
    box.querySelector("#pf-reset").addEventListener("click", () => { for (const k of KEYS) if (JSON.stringify(st[k]) !== JSON.stringify(DEF[k])) set(k, DEF[k]); if (typeof applyShell === "function") applyShell(); re(); });
    box.querySelector("#pf-rand").addEventListener("click", () => {
      const pick = (a) => a[Math.floor(Math.random() * a.length)];
      set("season", ""); set("palette", pick(Object.keys(PAL))); set("secondary", pick(["", ...SEC])); set("gradStyle", pick(ENUM.gradStyle)); set("cardStyle", pick(ENUM.cardStyle));
      set("shapes", Object.fromEntries(Object.keys(SHAPE_V).map((k) => [k, pick(Object.keys(SHAPE_V[k]))]))); re(); keepFocus("#pf-rand");
    });
    box.querySelector("#pf-sync").addEventListener("change", (e) => { sync = e.target.checked; if (sync) KEYS.forEach((k) => dirty.add(k)); persist(); if (sync) pull(true); re(); });
    window.MPI18n?.apply?.(view);
  }
  function screen() {
    undo = null;
    view.innerHTML = `<div class="wrap">${UI.pageHead({ back: ["#/settings", "الإعدادات"], title: "المظهر والتخصيص" })}<div id="mp-ap"></div></div>`;
    render(); pull();
  }
  MPRoutes.extend((a, b, prev) => {
    return {  };
  });
  MPRoutes.add("settings", (a, b, next) => (a === "appearance" ? screen() : next()));
  const setCard = () => { if (/^#\/settings\/?(\?|$)/.test(location.hash) && !document.getElementById("mp-pf-set")) (view.querySelector(".wrap .card") || view).insertAdjacentHTML("beforebegin", `<a class="u-db u-ci card" id="mp-pf-set" href="#/settings/appearance"><svg class=ei aria-hidden=true><use href=#i-palette /></svg> <b>المظهر والتخصيص</b><div class="muted">الألوان والأشكال والخط، الوضع الداكن، شريط التنقل، أيقونة التطبيق</div></a>`); };
  if (typeof Views !== "undefined" && Views.settings) { MPSettings.add(function () { setCard(); }); }

  /* ---------- chunk styles (settings screen only; themes themselves are generated above) ---------- */
  const sty = document.createElement("style");
  sty.textContent = `.pf-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(74px,1fr));gap:8px}
.pf-t{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 6px;border:2px solid var(--line);border-radius:14px;background:var(--card);color:var(--text);font:inherit;font-size:var(--fs-sm);cursor:pointer;min-height:44px}
.pf-t[aria-pressed=true],.pf-t.on,.pf-o[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent2)}.pf-t:focus-visible,.pf-o:focus-visible,.pf-sc:focus-visible,#mp-ap .seg button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.pf-sw{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;font-style:normal;color:#fff;font-weight:900}.pf-ic{display:grid;place-items:center;width:44px;height:44px;border-radius:11px;font-style:normal;font-size:30px;font-weight:900;line-height:1}
.pf-rainbow{background:conic-gradient(#f43f5e,#f59e0b,#22c55e,#06b6d4,#6366f1,#d946ef,#f43f5e)}.pf-pick{position:relative}.pf-pick input,.pf-sc input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.pf-aa{display:inline-block;padding:1px 8px;border-radius:999px;background:color-mix(in srgb,var(--ok) 15%,transparent);color:var(--ok-ink);font-weight:700}
.pf-sec{display:flex;flex-wrap:wrap;gap:10px}.pf-sc{position:relative;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;border:3px solid var(--card);box-shadow:0 0 0 1.5px var(--line);color:#fff;font-weight:900;cursor:pointer;padding:0}
.pf-sc[aria-pressed=true]{box-shadow:0 0 0 3px var(--accent)}.pf-sc.none{background:var(--grad)}
.pf-bgtabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 0 8px}.pf-bgtabs button{flex:none;min-height:36px;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:var(--bg-2);color:var(--text);font:inherit;font-size:var(--fs-xs);cursor:pointer}.pf-bgtabs button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.pf-bgt{display:flex;flex-direction:column;gap:4px;width:100%;height:64px;padding:7px;border-radius:10px;background-color:var(--bg);box-shadow:0 0 0 1px var(--line)}.pf-bgt b{height:10px;border-radius:4px;background:var(--card)}.pf-bgt b+b{width:65%}
.pf-opts{display:grid;gap:8px;grid-template-columns:repeat(3,minmax(0,1fr))}.pf-opts.c4{grid-template-columns:repeat(4,minmax(0,1fr))}
.pf-o{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:44px;padding:9px 4px;border:1.5px solid var(--line);border-radius:14px;background:var(--card);color:var(--text);font:inherit;font-size:var(--fs-xs);cursor:pointer}
.pf-o[aria-pressed=true]{font-weight:750}
.pf-shp{display:block;width:30px;height:30px;background:var(--grad)}.pf-shp.w{width:40px;height:26px}
.pf-sea{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.pf-sea .pf-o{flex-direction:row;justify-content:flex-start;padding:10px;font-size:var(--fs-sm)}.pf-sea i{flex:none;width:28px;height:28px;border-radius:9px}
.pf-el{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:14px 0 8px}.pf-el small{font-size:var(--fs-xs)}
.pf-range{display:flex;align-items:center;gap:10px;margin-top:10px;font-size:var(--fs-xs);color:var(--muted)}.pf-range input{flex:1;accent-color:var(--accent);min-height:44px}.pf-range .lg{font-size:var(--fs-xl)}.pf-range output{min-width:44px;text-align:center;font-weight:700;color:var(--text)}
.pf-bar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}.pf-bar .btn{flex:1}
.pf-tabs{position:sticky;top:calc(var(--top-h) + env(safe-area-inset-top));z-index:3;display:flex;gap:6px;overflow-x:auto;padding:8px 0;margin-bottom:6px;background:var(--bg);scrollbar-width:none}
.pf-tabs button{flex:none;min-height:40px;border:0;padding:0 14px;border-radius:999px;background:var(--card);box-shadow:0 0 0 1px var(--line);color:var(--text-2);font:inherit;font-size:var(--fs-sm);font-weight:650}
#mp-ap section{scroll-margin-top:calc(var(--top-h) + 64px)}#mp-ap h4{margin:16px 0 8px;font-size:var(--fs-md)}#mp-ap .pf-h{margin-top:18px}
.pf-link{margin-top:12px;justify-content:space-between}
.pf-pv{background:var(--pv-bg);color:var(--pv-text);border:1px solid var(--pv-line);overflow:hidden;padding:0}
.pf-pvt{display:flex;gap:4px;padding:6px;background:var(--pv-card);border-bottom:1px solid var(--pv-line)}.pf-pvt button{flex:1;min-height:36px;border:0;border-radius:999px;background:none;color:var(--pv-muted);font:inherit;font-size:var(--fs-xs);font-weight:650}.pf-pvt button[aria-pressed=true]{background:var(--pv-accent2);color:var(--pv-accent-ink)}
.pf-pvb{padding:10px}.pf-card{background:var(--pv-card);border:1px solid var(--pv-line);border-radius:14px;padding:10px}
.pf-hero{display:flex;flex-direction:column;padding:14px;border-radius:14px;color:#fff;background:var(--pv-grad)}.pf-hero small{opacity:.85}.pf-hero b{font-size:var(--fs-xl)}
.pf-acts{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:8px 0}.pf-act{display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 2px;border-radius:12px;background:var(--pv-card);border:1px solid var(--pv-line)}
.pf-ico{display:grid;place-items:center;width:32px;height:32px;border-radius:10px;background:var(--pv-accent2);color:var(--pv-accent-ink)}.pf-ico svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linejoin:round}
.pf-ph{display:flex;gap:8px;align-items:center}.pf-post p{margin:6px 0}.pf-media{height:70px;margin:6px 0 8px;border-radius:10px;background:linear-gradient(135deg,#fbbf24,#f472b6 50%,var(--pv-brand-2))}
.pf-av{flex:none;width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,var(--pv-brand-1),var(--pv-brand-3))}.pf-av.lg{width:64px;height:64px}
.pf-me{display:flex;flex-direction:column;align-items:center;gap:4px}.pf-chat{display:flex;flex-direction:column;gap:6px}.pf-chat span{max-width:75%;padding:7px 11px;border-radius:16px;font-size:var(--fs-sm)}.pf-chat .me{align-self:flex-start;background:var(--pv-accent);color:#fff}.pf-chat .them{align-self:flex-end;background:var(--pv-bg)}
.pf-btn{display:inline-block;padding:5px 14px;border-radius:999px;background:var(--pv-accent);color:var(--white);font-weight:700;font-size:var(--fs-sm)}.pf-chip{display:inline-block;padding:3px 10px;border-radius:999px;background:var(--pv-accent2);color:var(--pv-accent-ink);font-size:var(--fs-xs)}
.pf-pvn{display:flex;justify-content:space-around;padding:8px;border-top:1px solid var(--pv-line);background:var(--pv-card);font-size:var(--fs-xs);color:var(--pv-muted)}.pf-pvn .on{color:var(--pv-accent);font-weight:800}
.pf-compact .pf-pvb{padding:6px}
.pf-nav{list-style:none;margin:0;padding:0}.pf-nav li{display:flex;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid var(--line)}.pf-nav li span{flex:1}.pf-nav .btn{padding:4px 12px;min-width:44px}
.pf-times{display:flex;gap:12px;margin-top:10px}.pf-times label{display:flex;align-items:center;gap:6px}.pf-times input{min-height:44px;padding:0 10px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--text);font:inherit}
.pf-dk{display:block;width:100%;height:24px;border-radius:8px;box-shadow:0 0 0 1px var(--line)}.pf-dk-grey{background:#22252c}.pf-dk-navy{background:#18283b}.pf-dk-black{background:#000}
#pf-s-u .pf-chat{margin:0 0 10px;background:var(--bg-2)}#pf-s-u .pf-chat .me{background:var(--accent)}#pf-s-u .pf-chat .them{background:var(--card)}.pf-gap{margin-top:10px}
.pf-code{display:flex;gap:8px;margin-top:8px}.pf-code input{flex:1;min-width:0;min-height:44px;padding:0 12px;border:1px solid var(--line);border-radius:12px;background:var(--bg-2);color:var(--text);font:inherit;font-size:var(--fs-sm)}
.pf-note{font-size:var(--fs-xs);margin:6px 0 0}#mp-ap h3{margin:0 0 8px;font-size:var(--fs-lg)}
.pf-ai{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--bg-2)}.pf-ai-l{font-weight:700;font-size:var(--fs-sm)}
.pf-ai textarea{width:100%;min-height:76px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--text);font:inherit;font-size:var(--fs-sm);line-height:1.6;resize:vertical;box-sizing:border-box}.pf-ai textarea:focus-visible{outline:3px solid var(--accent);outline-offset:1px}
.pf-ai-chips{display:flex;flex-wrap:wrap;gap:6px}.pf-ai-chip{min-height:36px;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:var(--card);color:var(--text);font:inherit;font-size:var(--fs-xs);cursor:pointer}.pf-ai-chip:focus-visible,.pf-ai-r:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.pf-ai-go{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px}.pf-ai-go[disabled]{opacity:.75;cursor:progress}
.pf-ai-spin{display:inline-block;width:16px;height:16px;border:2px solid currentColor;border-inline-end-color:transparent;border-radius:50%;animation:pf-ai-rot .8s linear infinite}@keyframes pf-ai-rot{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.pf-ai-spin{animation-duration:2.4s}}
.pf-ai-msg{margin:0;color:var(--muted)}.pf-ai-msg.bad{color:var(--danger-ink,var(--text))}.pf-ai-msg a{color:var(--accent-ink,var(--accent));font-weight:700}
.pf-ai-pv{display:flex;gap:12px;align-items:flex-end;margin:4px 0 0}.pf-ai-pv img{flex:none;width:144px;height:256px;object-fit:cover;border-radius:16px;box-shadow:0 0 0 1px var(--line),0 10px 26px -16px rgba(0,0,0,.45);background:var(--card)}
.pf-ai-acts{display:flex;flex-direction:column;gap:8px;flex:1}.pf-ai-acts .btn{min-height:44px}
.pf-ai-h{margin:6px 0 0;font-size:var(--fs-sm)}.pf-ai-recent{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 4px;scrollbar-width:none}
.pf-ai-r{flex:none;padding:0;border:2px solid var(--line);border-radius:12px;background:var(--card);cursor:pointer;overflow:hidden;line-height:0}.pf-ai-r[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent2)}.pf-ai-r img{width:60px;height:107px;object-fit:cover}
.pf-ai-off{min-height:40px;align-self:flex-start}.pf-ai-ic{width:1em;height:1em;margin-inline-end:4px;vertical-align:-2px}`;
  document.head.appendChild(sty);

  window.MPPrefs = { get: () => ({ ...st, nav: [...st.nav], sync }), set, pull, apply, css: (s) => css({ ...DEF, ...s }), bgSeasonAt, shapes: SHAPE_V, palettes: Object.keys(PAL), icons: Object.keys(ICONS) };
  apply(); bindStream(); meCheck(); pull();
  if (/^#\/settings\/appearance/.test(location.hash) && typeof route === "function") route();
})();
