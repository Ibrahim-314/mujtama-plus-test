/* v2.189.2 — the AI Hub's cost notes, rendered by the lazy aihub chunk in Arabic and English (no DOM needed: the helpers return HTML).
 *   costNote(p)   «who pays» note, per provider, on «add a connection» and the model pickers (text from the server: catalog.js)
 *   routeNote(m)  OpenRouter Auto notice next to it wherever it can be picked (text from the server: models-curated.js)
 *   replyMeta(m)  after a reply: ONLY what the provider's response said (actual model, OpenRouter's reported cost) — never a guess
 * Also: every new Arabic UI string has its English catalogue entry, and the pages call the helpers where the brief asks. */
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, "..", "..");
const SRC = fs.readFileSync(path.join(ROOT, "aihub-ui.js"), "utf8");
const { COST_NOTE, CATALOG } = require(path.join(ROOT, "server/ai-core/catalog.js"));
const { ROUTER_NOTE } = require(path.join(ROOT, "server/ai-core/models-curated.js"));

function load(lang) {
  const window = {};
  const ctx = { window, DB: { settings: { lang }, me: null }, MPRoutes: { extend() { }, add() { } }, location: { hash: "#/home" }, console, URLSearchParams, queueMicrotask };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  return window.MPAIHub;
}
const text = (h) => h.replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

test("cost note: shown in Arabic and English for each of the 8 providers, with the provider's own text", () => {
  for (const [lang, i] of [["ar", 0], ["en", 1]]) {
    const H = load(lang); assert.match(H.version, /^2\.(189\.2|19\d\.\d+)$/, "the chunk reports its release (2.189.2 or a later 2.19x)");
    for (const def of CATALOG.filter((p) => !p.unsupported)) {
      const html = H.notes.costNote({ id: def.id, costNote: COST_NOTE(def.maker) });
      assert.match(html, /role="note"/); assert.match(html, new RegExp(`data-cost-note="${def.id}"`));
      assert.ok(text(html).includes(text(COST_NOTE(def.maker)[i].replace(/'/g, "'"))), def.id + " " + lang);
      assert.ok(text(html).includes(lang === "en" ? "Who pays for usage?" : "من يدفع تكلفة الاستخدام؟"));
    }
    assert.equal(H.notes.costNote({ id: "chatgpt" }), "", "no note without server text (unsupported plan)");
  }
  assert.equal(CATALOG.filter((p) => !p.unsupported).length, 8);
});

test("OpenRouter Auto notice: Arabic and English, only for a model the server marks as variable-cost", () => {
  const auto = { id: "openrouter/auto", costVaries: true, costNote: ROUTER_NOTE };
  assert.ok(text(load("ar").notes.routeNote(auto)).includes(ROUTER_NOTE[0]));
  assert.ok(text(load("en").notes.routeNote(auto)).includes(text(ROUTER_NOTE[1])));
  assert.equal(load("en").notes.routeNote({ id: "anthropic/claude-haiku-5.5", estimate: { inPerM: 1, outPerM: 5 } }), "");
  assert.equal(load("en").notes.routeNote(undefined), "");
});

test("after a reply: actual model and reported cost only when the response carried them — otherwise said plainly", () => {
  const en = load("en").notes.replyMeta, ar = load("ar").notes.replyMeta;
  const full = { role: "assistant", model: "anthropic/claude-haiku-5.5", requestedModel: "openrouter/auto", actualModel: "anthropic/claude-haiku-5.5", routed: true, cost: { amount: 0.00042, unit: "credits", byok: false } };
  const t1 = text(en(full)); assert.match(t1, /Actual model: anthropic\/claude-haiku-5\.5/); assert.match(t1, /You chose: openrouter\/auto/); assert.match(t1, /Cost as stated by OpenRouter in the reply: 0\.00042 OpenRouter credits/);
  assert.ok(!/\$|USD|estimate/i.test(t1), "credits as reported, never dollars or an estimate");
  const none = { role: "assistant", model: "openrouter/auto", requestedModel: "openrouter/auto", actualModel: null, routed: true };
  const t2 = text(en(none)); assert.match(t2, /did not name the actual model/); assert.match(t2, /did not state a cost/); assert.ok(!/Actual model:/.test(t2));
  const t3 = text(ar(none)); assert.match(t3, /لم يذكر المزوّد في رده النموذج الفعلي/); assert.match(t3, /لم يذكر المزوّد التكلفة/);
  assert.match(text(en({ ...full, cost: { amount: 0.001, unit: "credits", byok: true } })), /BYOK/);
  // an ordinary (non-routed) reply keeps the old compact line; user messages and errors carry nothing
  assert.equal(text(en({ role: "assistant", model: "gpt-6-luna" })), "gpt-6-luna");
  assert.equal(en({ role: "user", content: "x" }), ""); assert.equal(en({ role: "assistant", err: true, content: "x" }), "");
  assert.ok(!/<script/i.test(en({ ...full, actualModel: "<script>x</script>" })), "escaped");
});

test("the pages use the notes where the brief asks (add connection, models list, model pickers, chat)", () => {
  const fn = (name) => { const i = SRC.indexOf("function " + name + "("); assert.ok(i > 0, name); return SRC.slice(i, SRC.indexOf("\n  }\n", i)); };
  assert.match(fn("addPage"), /costNote\(p\)/, "add a connection");
  assert.match(fn("modelsPage"), /costNote\(P2\.providers/, "models list: once at the top"); assert.match(fn("modelsPage"), /routeNote\(m\)/); assert.match(fn("modelsPage"), /m\.estimate && !m\.costVaries/, "no estimate for a variable-cost model");
  assert.match(fn("defaultsPage"), /routeNote\(/); assert.match(fn("defaultsPage"), /costNote\(/);
  assert.match(SRC, /showRoute\(r\.current\)/, "the hub's model select shows the Auto notice"); assert.match(fn("paintLog"), /replyMeta\(m\)/);
  assert.ok(!/· free"/.test(SRC), "no bare «free» label");
});

test("every new Arabic string of the cost notes has an English catalogue entry", () => {
  const ctx = { window: {} }; vm.createContext(ctx);
  for (const f of ["i18n-en.js", "i18n-enplus.js", "i18n-enextra.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx);
  const en = ctx.window.MPI18N.en;
  for (const k of ["من يدفع تكلفة الاستخدام؟", "التكلفة متغيرة", "النموذج الفعلي", "اخترت", "لم يذكر المزوّد في رده النموذج الفعلي", "التكلفة كما ذكرها OpenRouter في الرد", "رصيد OpenRouter (credits)",
    "لم يذكر المزوّد التكلفة في رده؛ تجدها في حسابك لديه", "مع مفاتيحك الخاصة داخل OpenRouter (BYOK) قد يحاسبك المزوّد الأصلي أيضاً على حسابك لديه", "0$ حسب قائمة المزوّد", "لدى المزوّد طبقة مجانية محدودة لبعض الحسابات بشروطه",
    "اشتراك Plus Pro لا يشمل رصيد API ولا يدفع تكلفة النماذج، ولا نضمن أن أي نموذج أو خطة مجانية. راجع أسعار المزوّد وحدوده قبل الإرسال."]) assert.ok(en[k], k);
});
