/* v2.190 — the AI Hub chat (phase 3), rendered by the lazy aihub chunk without a DOM:
 *   md(text)     safe Markdown for replies: HTML is escaped FIRST; code fences get a copy button; only http(s) links; no raw HTML
 *   errOf(d)     a provider / engine error in Arabic and English by stable code (server Arabic text preferred in Arabic) + remedy */
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, "..", "..");
const SRC = fs.readFileSync(path.join(ROOT, "aihub-ui.js"), "utf8");
function load(lang) {
  const window = {};
  const ctx = { window, DB: { settings: { lang }, me: null }, MPRoutes: { extend() { }, add() { } }, location: { hash: "#/home" }, console, URLSearchParams, queueMicrotask };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  return window.MPAIHub;
}

test("md: headings, bold, italic, lists, quotes, inline code and fenced code with a copy button", () => {
  const H = load("ar");
  const h = H.md("# عنوان\nنص **عريض** و*مائل* و`code`\n\n- أ\n- ب\n\n1. واحد\n2. اثنان\n\n> اقتباس\n\n```js\nconst a = 1 < 2;\n```\nبعد");
  assert.match(h, /<h4>عنوان<\/h4>/); assert.match(h, /<b>عريض<\/b>/); assert.match(h, /<i>مائل<\/i>/); assert.match(h, /<code dir="ltr">code<\/code>/);
  assert.match(h, /<ul><li>أ<\/li><li>ب<\/li><\/ul>/); assert.match(h, /<ol><li>واحد<\/li><li>اثنان<\/li><\/ol>/); assert.match(h, /<blockquote>اقتباس<\/blockquote>/);
  assert.match(h, /<div class="ah-code">/); assert.match(h, /data-copy/); assert.match(h, /<small dir="ltr">js<\/small>/);
  assert.match(h, /<pre dir="ltr" tabindex="0"><code>const a = 1 &lt; 2;<\/code><\/pre>/, "code is escaped and kept verbatim"); assert.match(h, /<p>بعد<\/p>/);
});

test("md: never raw HTML, never a non-http link; an unfinished fence (while streaming) renders as code", () => {
  const H = load("ar");
  const evil = H.md('<img src=x onerror=alert(1)><script>alert(2)</script> [x](javascript:alert(3)) [ok](https://example.com/a?b=1&c=2) "quote\' <b>');
  assert.ok(!/<img|<script|href="javascript/i.test(evil), evil);
  assert.match(evil, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(evil, /<a href="https:\/\/example\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer nofollow">ok<\/a>/);
  const code = H.md("قبل\n```py\nprint('<b>')\n"); // still streaming: no closing fence yet
  assert.match(code, /<pre dir="ltr" tabindex="0"><code>print\(&#39;&lt;b&gt;&#39;\)/);
  assert.equal(H.md(""), "");
  const long = H.md("a".repeat(5000)); assert.ok(long.includes("a".repeat(5000)), "long text kept whole");
});

test("errOf: Arabic and English text + remedy by code; Arabic prefers the server's own message; unknown codes fall back", () => {
  const ar = load("ar"), en = load("en");
  const d = { code: "quota", message: "رصيدك لدى المزوّد غير كافٍ أو بلغت حدّ الإنفاق.", remedy: "اشحن رصيدك" };
  assert.equal(ar.errOf(d).text, d.message); assert.equal(ar.errOf(d).remedy, "اشحن رصيدك");
  assert.match(en.errOf(d).text, /balance is too low/); assert.match(en.errOf(d).remedy, /Top up/);
  for (const code of ["bad_key", "quota", "permission", "rate", "model_not_found", "outage", "timeout", "bad_request", "blocked", "provider_error", "interrupted", "busy", "needs_relink", "plus_required", "empty"]) {
    assert.ok(/[\u0600-\u06FF]/.test(ar.errOf({ code }).text), code + " ar"); assert.ok(/^[\x20-\x7E«»]+$/.test(en.errOf({ code }).text), code + " en: " + en.errOf({ code }).text);
  }
  assert.ok(en.errOf({ code: "weird", message: "x" }).text);
});
