/* مجتمع بلس — v2.208 «السوق M5-1»: the store accent, in ONE place (market-plus.js and market-store.js both validate with it).
 * A store accent is one of the six named colours of v2.197 (violet · teal · amber · rose · blue · green), kept exactly as they were,
 * or a custom colour «#rrggbb». Stored as-is in market_stores.accent (TEXT): no migration, no new column.
 * Invalid input is REJECTED (400 «accent_invalid»), never silently turned into violet; a stored value that is not valid any more
 * (written before this rule) still reads back as the store's default, as it always did. */
const ACCENTS = ["violet", "teal", "amber", "rose", "blue", "green"];
const HEX = /^#[0-9a-fA-F]{6}$/;

/** true for a named accent or «#rrggbb» (exactly 7 characters: no shorthand, no alpha, no spaces, no CSS) */
const isAccent = v => typeof v === "string" && (ACCENTS.includes(v) || HEX.test(v));
/** the value to store: names as they are, hex in lower case; null when invalid */
const normAccent = v => (!isAccent(v) ? null : v.startsWith("#") ? v.toLowerCase() : v);
/** a stored value as the API returns it: valid → itself (hex lower-cased), anything else → the fallback */
const readAccent = (v, fallback = "violet") => normAccent(v) || fallback;

/* WCAG 2.x contrast, for tests and for any server-side caller that needs it (the browser has its own copy in market-plus-ui.js) */
const lum = hex => {
  const n = parseInt(hex.slice(1), 16),
    c = [n >> 16, (n >> 8) & 255, n & 255].map(x => {
      x /= 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const x = lum(a),
    y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

/** the one 400 message both store endpoints send for an invalid accent (code «accent_invalid») */
const ACCENT_ERR = "لون المتجر غير صالح: اختر لوناً من الألوان الستة أو اكتب كود HEX بالصيغة ‎#RRGGBB";

module.exports = { ACCENTS, HEX, ACCENT_ERR, isAccent, normAccent, readAccent, contrast, lum };
