/* Phase 44 — personalization catalogue + pure helpers (no DB): colour palettes, display modes, densities, the
 * reorderable bottom-nav items, alternate app icons (PNG rendered in pure Node: gradient + white «+», no image deps),
 * per-icon web manifest, and the validator for the `ui` preference namespace. Free for everyone. */
const zlib = require("node:zlib");

const MODES = ["system", "light", "dark"]; // data-theme (existing attribute; dark-only rules across the app key off it)
const DENSITIES = ["comfortable", "compact"];
const NAV = ["home", "explore", "communities", "notifications", "menu"]; // v2.52: «حسابي» (me) became «المزيد» (menu, the hub; profile is in it)
/** v2.52: orders saved before the hub existed name "me" — read them as "menu" (additive, no migration) */
const normUi = (key, v) => (key === "nav" && Array.isArray(v) ? v.map((x) => (x === "me" ? "menu" : x)) : v);
/** colour themes: brand gradient + accent for light and dark (light accents ≥ 4.5:1 on white) */
const PALETTES = [
  { id: "violet", name: "بنفسجي", brand: ["#29164f", "#6d3cf4", "#7c3aed"], light: ["#6d3cf4", "#f1ecff", "#5630c8"], dark: ["#6d3cf4", "#30234f", "#d4c6ff"] }, // v2.227: the app's default identity
  { id: "ocean", name: "محيط", brand: ["#0b6bcb", "#1aa3c8", "#4fd1c5"], light: ["#0b63c1", "#e3f0ff", "#084e98"], dark: ["#5aa9ff", "#0f2338", "#9cccff"] },
  { id: "forest", name: "غابة", brand: ["#1e7a46", "#3fa34d", "#a3d65c"], light: ["#1d7a44", "#e3f5e9", "#135a31"], dark: ["#4fd18b", "#10291b", "#9ff0c3"] },
  { id: "sunset", name: "غروب", brand: ["#e8590c", "#f0396b", "#ffb347"], light: ["#c2410c", "#fff0e6", "#9a3412"], dark: ["#ff9a5c", "#3a1d0e", "#ffc49e"] },
  { id: "rose", name: "وردي", brand: ["#d6336c", "#f06595", "#ffa8c5"], light: ["#c2255c", "#ffe8f0", "#9c1d4a"], dark: ["#ff7aa8", "#3a1424", "#ffb3cd"] },
  { id: "gold", name: "ذهبي", brand: ["#b7791f", "#d69e2e", "#f6e05e"], light: ["#8a5a00", "#fff5d6", "#6e4300"], dark: ["#f2c14e", "#33270c", "#ffe08a"] },
  { id: "graphite", name: "رمادي", brand: ["#374151", "#6b7280", "#9ca3af"], light: ["#374151", "#eceef2", "#1f2937"], dark: ["#c4cad4", "#1f232a", "#e5e7eb"] },
  /* v2.228 — six more accents (the client derives every shade from the accent, AA-checked) */
  { id: "teal", name: "فيروزي", brand: ["#0b3f3a", "#0f766e", "#14b8a6"], light: ["#0f766e", "#e0f5f2", "#0b4f49"], dark: ["#0f766e", "#12302d", "#9eeee2"] },
  { id: "crimson", name: "قرمزي", brand: ["#5c0d1d", "#e11d48", "#fb7185"], light: ["#be123c", "#ffe8ec", "#8a0f2c"], dark: ["#be123c", "#3a1420", "#ffb3c1"] },
  { id: "indigo", name: "نيلي", brand: ["#1e1b4b", "#4f46e5", "#818cf8"], light: ["#4f46e5", "#eef0ff", "#3730a3"], dark: ["#4f46e5", "#232552", "#c7ccff"] },
  { id: "amber", name: "كهرماني", brand: ["#3f2a05", "#a16207", "#f59e0b"], light: ["#8a5300", "#fff4dc", "#6b4000"], dark: ["#a16207", "#33270c", "#ffe08a"] },
  { id: "navy", name: "كحلي", brand: ["#0b1a3f", "#1e3a8a", "#3b82f6"], light: ["#1e3a8a", "#e6ecfb", "#172c6a"], dark: ["#1e40af", "#16223f", "#b8ccff"] },
  { id: "ruby", name: "ياقوتي", brand: ["#4c0519", "#be123c", "#f43f5e"], light: ["#9f1239", "#ffe4e8", "#7a0d2b"], dark: ["#be123c", "#3b1220", "#ffb4c2"] }
];
/* v2.228 «المظهر والتخصيص» stage 2a: every option independent of the colour theme */
const SEASONS = ["ramadan", "eid", "national", "founding"];
const SHAPE_KINDS = { avatar: ["circle", "squircle", "rounded", "square"], icon: ["circle", "squircle", "rounded", "square"], button: ["pill", "rounded", "soft", "sharp"], card: ["round", "medium", "soft", "sharp"], media: ["round", "medium", "soft", "sharp"] };
const HEX = /^#[0-9a-f]{6}$/i;
/* v2.230/2.231 background catalogue ids (mirror of prefs-bgs.js) */
const BG_IDS = ["plain", /* v2.233 the member's own AI background (ui.bgCustom / ui.chatBgCustom) */ "custom", "pattern", "dots", "gradient", /* v2.233 photos */ "milkyway", "starfield", "asirphoto", "oasis", "pisilk", "circuit", "nodes", "code", "pixel", "signal", "blueprint", "hex", "neon", "pi", "pidigits", "mining", "chain", "coins", "orbit", "stars", "dunes", "asir", "redsea", "aurora", "leaves", "mesh", "blobs", "lines", "andalus", "glass",
  /* v2.231 seasons */ "lanterns", "crescent", "star8", "mashrabiya", "eid", "hajj", "qadr", "kufic", "national", "sadu", "qatt", "skyline", "dates", "winter", "spring", "summer", "autumn", "rain", "newyear", "xmas", "halloween", "hearts", "thanks"];
const UI_ENUMS = { gradStyle: ["theme", "solid"], cardStyle: ["shadow", "border", "flat"], font: ["default", "naskh", "modern", "compact"], weight: ["normal", "medium", "bold"], leading: ["tight", "comfortable", "loose"],
  /* v2.229 stage 2b */ darkLevel: ["navy", "grey"], iconStyle: ["outline", "duo", "filled"], iconStroke: ["thin", "normal", "bold"], iconColor: ["theme", "neutral", "colorful"], iconSize: ["s", "m", "l"],
  navStyle: ["float", "attached", "icons"], heroStyle: ["auto", "minimal"], bg: BG_IDS, chatBg: BG_IDS, bgLevel: ["soft", "mid", "strong"], bubble: ["round", "rounded", "sharp"] };
/* v2.233 «خلفية من وصفك»: the shape of a member's AI background url (/media/ or the CDN, pf-<uid>-aibg-<12 hex>.webp). Shape only:
 * services/prefs.js then requires it to be THIS member's own stored file (ai-core/background.js ownUrl) — never an external url. */
const AIBG_URL = /^(?:\/media\/|https:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[A-Za-z0-9._~-]+)*\/)pf-u_[a-z0-9_]{1,40}-aibg-[0-9a-f]{12}\.webp$/;
const AIBG_KEYS = ["bgCustom", "chatBgCustom"];
const TIME = "(?:[01][0-9]|2[0-3]):[0-5][0-9]", DARK_AT = new RegExp(`^${TIME}-${TIME}$`);
/** a custom app icon: «c» + the user's colour; drawn like the catalogue icons (colour → lighter colour, white «+») */
const mixHex = (a, b, t) => "#" + [1, 3, 5].map((i) => { const x = parseInt(a.slice(i, i + 2), 16), y = parseInt(b.slice(i, i + 2), 16); return Math.round(x + (y - x) * t).toString(16).padStart(2, "0"); }).join("");
function findIcon(id) {
  const known = ICONS.find((i) => i.id === id); if (known) return known;
  const m = /^c([0-9a-f]{6})$/.exec(String(id || "")); if (!m) return null;
  const hex = "#" + m[1]; return { id, name: "مخصصة", c: [hex, mixHex(hex, "#ffffff", 0.35), "#ffffff"] };
}
function checkShapes(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  return Object.entries(v).every(([k, x]) => SHAPE_KINDS[k] && (SHAPE_KINDS[k].includes(x) || ((k === "avatar" || k === "icon") && /^r(?:[0-9]|[1-4][0-9]|50)$/.test(x))));
}
/** alternate app icons: [top-left colour, bottom-right colour, plus colour] */
const ICONS = [
  { id: "classic", name: "الأصلية", c: ["#6d3cf4", "#c04cf0", "#ffffff"] },
  { id: "ocean", name: "محيط", c: ["#0b6bcb", "#4fd1c5", "#ffffff"] },
  { id: "forest", name: "غابة", c: ["#1e7a46", "#a3d65c", "#ffffff"] },
  { id: "sunset", name: "غروب", c: ["#e8590c", "#ffb347", "#ffffff"] },
  { id: "rose", name: "وردي", c: ["#d6336c", "#ffa8c5", "#ffffff"] },
  { id: "gold", name: "ذهبي", c: ["#8a5a00", "#f6e05e", "#ffffff"] },
  { id: "midnight", name: "منتصف الليل", c: ["#000000", "#15131d", "#9a7bff"] }
];
const SIZES = [180, 192, 512];

const isBool = (v) => typeof v === "boolean";
/** validate one key of the `ui` namespace; returns an Arabic error message or null */
function checkUi(key, v) {
  switch (key) {
    case "theme": return MODES.includes(v) ? null : "وضع عرض غير معروف";
    case "palette": return v === "custom" || PALETTES.some((p) => p.id === v) ? null : "سمة ألوان غير معروفة";
    case "accentHex": case "secondary": return v === "" || (typeof v === "string" && HEX.test(v)) ? null : "لون غير صالح";
    case "season": return v === "" || SEASONS.includes(v) ? null : "سمة موسمية غير معروفة";
    case "seasonAuto": return isBool(v) ? null : "قيمة غير صالحة";
    case "shapes": return checkShapes(v) ? null : "شكل غير صالح";
    case "fontScale": return Number.isInteger(v) && v >= 90 && v <= 125 && v % 5 === 0 ? null : "حجم خط غير صالح";
    case "gradStyle": case "cardStyle": case "font": case "weight": case "leading": case "darkLevel": case "iconStyle": case "iconStroke": case "iconColor": case "iconSize":
    case "navStyle": case "heroStyle": case "bg": case "chatBg": case "bubble": case "bgLevel": return UI_ENUMS[key].includes(v) ? null : "قيمة غير صالحة";
    case "darkAt": return v === "" || (typeof v === "string" && DARK_AT.test(v)) ? null : "وقت غير صالح";
    case "warm": return Number.isInteger(v) && v >= 0 && v <= 40 && v % 5 === 0 ? null : "قيمة غير صالحة";
    case "bubbleHex": return v === "" || (typeof v === "string" && HEX.test(v)) ? null : "لون غير صالح";
    case "oled": case "bgMotion": case "bgSeasonAuto": case "bgWestern": return isBool(v) ? null : "قيمة غير صالحة";
    case "bgCustom": case "chatBgCustom": return v === "" || (typeof v === "string" && v.length <= 300 && AIBG_URL.test(v)) ? null : "خلفية غير صالحة";
    case "density": return DENSITIES.includes(v) ? null : "كثافة عرض غير معروفة";
    case "icon": return findIcon(v) ? null : "أيقونة غير معروفة";
    case "nav": return Array.isArray(v) && v.length === NAV.length && new Set(v).size === NAV.length && v.every((x) => NAV.includes(x)) ? null : "ترتيب شريط التنقل غير صالح";
    case "sync": return isBool(v) ? null : "قيمة غير صالحة";
    default: return "إعداد غير معروف";
  }
}

/* ---------- PNG icon rendering (gradient square + centred plus), cached per id/size ---------- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, "ascii"), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const cache = new Map();
function iconPng(id, size) {
  const icon = findIcon(id);
  if (!icon || !SIZES.includes(size)) return null;
  const k = id + ":" + size;
  if (cache.has(k)) return cache.get(k);
  if (cache.size > 300) cache.clear(); // custom colours: keep the cache bounded
  const [a, b, p] = icon.c.map(rgb), n = size;
  const th = Math.round(n * 0.15), len = Math.round(n * 0.5), c0 = Math.round((n - th) / 2), l0 = Math.round((n - len) / 2);
  const raw = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    const row = y * (n * 3 + 1); raw[row] = 0;
    for (let x = 0; x < n; x++) {
      const plus = (x >= c0 && x < c0 + th && y >= l0 && y < l0 + len) || (y >= c0 && y < c0 + th && x >= l0 && x < l0 + len);
      const t = (x + y) / (2 * (n - 1)), o = row + 1 + x * 3;
      for (let ch = 0; ch < 3; ch++) raw[o + ch] = plus ? p[ch] : Math.round(a[ch] + (b[ch] - a[ch]) * t);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
  cache.set(k, png);
  return png;
}
const iconHref = (id, size) => `/api/prefs/icons/${id}-${size}.png`;
function manifest(id) {
  const icon = findIcon(id) || ICONS[0];
  return {
    name: "مجتمع بلس", short_name: "مجتمع+", id: "/", start_url: "/#/home", scope: "/", display: "standalone", dir: "rtl", lang: "ar",
    background_color: icon.c[0], theme_color: icon.c[0],
    icons: [192, 512].flatMap((s) => [{ src: iconHref(icon.id, s), sizes: `${s}x${s}`, type: "image/png", purpose: "any" }, { src: iconHref(icon.id, s), sizes: `${s}x${s}`, type: "image/png", purpose: "maskable" }])
  };
}
function catalog() {
  return {
    free: true, modes: MODES, densities: DENSITIES, nav: NAV, oled: true,
    palettes: PALETTES.map(({ id, name, brand, light, dark }) => ({ id, name, brand, accent: { light: light[0], dark: dark[0] } })),
    icons: ICONS.map(({ id, name }) => ({ id, name, href: iconHref(id, 180), manifest: `/api/prefs/manifest.webmanifest?icon=${id}` })),
    defaults: { theme: "system", palette: "violet", oled: false, density: "comfortable", nav: NAV, icon: "classic", sync: true }
  };
}

module.exports = { MODES, DENSITIES, NAV, normUi, BG_IDS, AIBG_URL, AIBG_KEYS, PALETTES, ICONS, SIZES, checkUi, findIcon, iconPng, iconHref, manifest, catalog, crc32 };
