/* v2.186 — AI honesty + one-key OpenRouter switch-on. Stubbed fetch (no network), injectable clock, SQLite or TEST_DATABASE_URL.
 * Covers: OPENROUTER_API_KEY defaults (lib/ai-defaults aiEnv; assistant / translate / aihub free all on OpenRouter with the
 * attribution headers; specific env vars win), /api/ai/config sellable + featureStatus, subscribe / renew / membership subscribe
 * refused with 409 ai_unavailable while a core feature is off (existing access kept), outage compensation (+1 day per full day,
 * idempotent, cleared when back on), embeddings fallback (no embedding model / embedding error → keyword retrieval; ask still
 * cites sources; available:true), admin «اختبر الآن» (401 / 403 / admin results with ok, code, latency). */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const D = require("../lib/ai-defaults");
const L = require("../lib/assistant-lib");
const T = require("../lib/translate");

const DAY = 864e5;
let offset = 0;
const now = () => new Date(Date.now() + offset);
const calls = [];
let failEmbed = false, failChat = false;
async function orFetch(url, o = {}) {
  const body = o.body ? JSON.parse(o.body) : {};
  calls.push({ url: String(url), headers: o.headers || {}, body });
  const res = (status, j) => ({ ok: status < 400, status, json: async () => j, text: async () => JSON.stringify(j) });
  if (/\/embeddings$/.test(url)) {
    if (failEmbed) return res(500, { error: "down" });
    const v = (t) => [String(t).length % 7, 1, 2];
    return res(200, { data: (body.input || []).map((t, index) => ({ index, embedding: v(t) })), usage: { prompt_tokens: 3, cost: 0.000001 } });
  }
  if (/\/chat\/completions$/.test(url)) {
    if (failChat) return res(401, { error: "bad key" });
    return res(200, { choices: [{ message: { content: body.response_format ? '{"points":[]}' : "مرحبا" } }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.00002 } });
  }
  return res(404, {});
}
const OR_ENV = { OPENROUTER_API_KEY: "sk-or-v1-test", PUBLIC_ORIGIN: "https://app.example" };

let H, admin, sara, bob, omar;
const db = () => H.app.ctx.db, S = () => H.app.ctx.services;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [new Date(Date.now() - 30 * DAY).toISOString(), c.id]);
  return c;
};
const grant = async (c, days = 30) => S().ai.grant({ id: admin.id }, { user: c.handle, days });
const endOf = async (c) => new Date((await db().get("SELECT period_end FROM ai_subscriptions WHERE user_id=$1", [c.id])).period_end).getTime();
let orTranslate, orAssistant;

test.before(async () => {
  H = await boot({ aiOpts: { env: {}, now, jobs: false }, membershipOpts: { now },
    translateOpts: { env: OR_ENV, fetch: orFetch, jobs: false }, assistantOpts: { env: OR_ENV, fetch: orFetch, jobs: false }, aihubOpts: { env: OR_ENV, fetch: orFetch } });
  admin = await mk("v86_admin"); sara = await mk("v86_sara"); bob = await mk("v86_bob"); omar = await mk("v86_omar");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
  await S().assistant.seed();
  orTranslate = T.createProvider(D.aiEnv(OR_ENV), { fetch: orFetch });
  orAssistant = L.createProvider(D.aiEnv(OR_ENV), { fetch: orFetch });
});
test.after(() => H.app.close());
test.beforeEach(() => { H.app.ctx.rl.w.clear(); calls.length = 0; failEmbed = false; failChat = false; });

test("OPENROUTER_API_KEY alone: defaults for assistant, translate and the hub's free allowance; specific env vars win", async () => {
  const e = D.aiEnv(OR_ENV);
  assert.equal(e.ASSISTANT_API_KEY, OR_ENV.OPENROUTER_API_KEY); assert.equal(e.ASSISTANT_BASE_URL, "https://openrouter.ai/api/v1");
  assert.equal(e.ASSISTANT_MODEL, D.DEFAULT_FAST); assert.equal(e.ASSISTANT_MODEL_SMART, D.DEFAULT_FAST); assert.equal(e.ASSISTANT_EMBED_MODEL, D.DEFAULT_EMBED);
  assert.equal(e.AIHUB_FREE_KEY, OR_ENV.OPENROUTER_API_KEY); assert.equal(e.AIHUB_FREE_PROVIDER, "openrouter"); assert.equal(e.AIHUB_FREE_MODEL, D.DEFAULT_FAST);
  assert.equal(OR_ENV.ASSISTANT_API_KEY, undefined, "never mutates the env it is given");
  assert.equal(D.aiEnv({ X: "1" }).X, "1"); assert.equal(D.aiEnv({}).ASSISTANT_API_KEY, undefined, "no key → nothing filled");
  const smart = D.aiEnv({ ...OR_ENV, AI_MODEL_FAST: "x/fast", AI_MODEL_SMART: "x/smart" });
  assert.equal(smart.ASSISTANT_MODEL, "x/fast"); assert.equal(smart.ASSISTANT_MODEL_SMART, "x/smart"); assert.equal(smart.AIHUB_FREE_MODEL, "x/fast");
  // specific vars win
  const own = D.aiEnv({ ...OR_ENV, ASSISTANT_API_KEY: "sk-own", AIHUB_FREE_KEY: "gsk-own", AIHUB_FREE_PROVIDER: "groq", ASSISTANT_MODEL: "m" });
  assert.equal(own.ASSISTANT_API_KEY, "sk-own"); assert.equal(own.ASSISTANT_BASE_URL, undefined); assert.equal(own.AIHUB_FREE_KEY, "gsk-own"); assert.equal(own.AIHUB_FREE_PROVIDER, "groq");
  assert.equal(L.createProvider(own).name, "openai");
  assert.equal(D.aiEnv({ ...OR_ENV, OPENAI_API_KEY: "sk-openai" }).ASSISTANT_API_KEY, undefined, "OPENAI_API_KEY keeps the assistant on OpenAI");
  assert.equal(T.createProvider(D.aiEnv({ ...OR_ENV, DEEPL_API_KEY: "k:fx" })).name, "deepl", "DeepL key wins for translation");
  assert.equal(T.createProvider(D.aiEnv({ ...OR_ENV, AI_TRANSLATE_PROVIDER: "openrouter", OPENAI_API_KEY: "sk" })).name, "openrouter");
  // the booted services are on OpenRouter
  const cfg = await new H.Client().req("GET", "/api/assistant/config");
  assert.equal(cfg.available, true); assert.equal(cfg.provider, "openrouter"); assert.equal(cfg.semantic, true);
  assert.equal(S().translate.status().provider, "openrouter");
  const hub = await sara.req("GET", "/api/aihub"); assert.equal(hub.free.enabled, true); assert.equal(hub.free.via, "OpenRouter");
  // one call each: URL, model, attribution headers, bearer key
  await orAssistant.chat([{ role: "user", content: "x" }]); await orTranslate.translate("Hello", "ar");
  for (const c of calls) {
    assert.equal(c.url, "https://openrouter.ai/api/v1/chat/completions"); assert.equal(c.body.model, D.DEFAULT_FAST);
    assert.equal(c.headers["HTTP-Referer"], "https://app.example"); assert.equal(c.headers["X-Title"], "Mujtama Plus"); assert.equal(c.headers.Authorization, "Bearer sk-or-v1-test");
  }
  assert.equal((await orTranslate.translate("Hello", "ar")).costMicros, 20, "OpenRouter's usage.cost (USD) → micro-USD");
  assert.equal(D.appOrigin({}), "https://mujtama.plus"); assert.equal(D.appOrigin({ PUBLIC_URL: "https://x.y/" }), "https://x.y");
});

test("config: sellable + per-feature status; subscribe and renew refused with 409 ai_unavailable while off; access kept", async () => {
  const anon = new H.Client();
  let c = await anon.req("GET", "/api/ai/config");
  assert.equal(c.sellable, true); assert.equal(c.plans[0].sellable, true);
  assert.deepEqual(c.plans[0].featureStatus.filter((f) => ["translate", "assistant"].includes(f.key)).map((f) => [f.key, f.available, f.status]), [["translate", true, "شغّالة"], ["assistant", true, "شغّالة"]]);
  // on → the sale reaches the Pi step (Pi is off in this suite)
  assert.equal((await sara.req("POST", "/api/ai/subscribe", {})).code, "not_configured");
  S().assistant.setProvider(null);
  c = await anon.req("GET", "/api/ai/config");
  assert.equal(c.sellable, false); assert.equal(c.plans[0].sellable, false); assert.equal(c.plans[0].unavailableNote, "خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً");
  assert.deepEqual(c.plans[0].featureStatus.find((f) => f.key === "assistant"), { key: "assistant", label: S().ai.FEATURES.assistant, available: false, status: "قريباً" });
  assert.equal(c.plans[0].featureStatus.find((f) => f.key === "translate").status, "شغّالة");
  assert.equal(c.features.assistant.available, false);
  for (const path of ["/api/ai/subscribe", "/api/membership/subscribe"]) {
    H.app.ctx.rl.w.clear();
    const r = await sara.req("POST", path, {});
    assert.equal(r.status, 409, path); assert.equal(r.code, "ai_unavailable"); assert.equal(r.error, "خدمات الذكاء غير مفعّلة بعد — الاشتراك موقوف مؤقتاً");
  }
  const plans = await anon.req("GET", "/api/membership/plans");
  assert.equal(plans.plus.sellable, false); assert.equal(plans.plus.features.find((f) => f.key === "assistant").status, "قريباً");
  // a live subscriber cannot renew either, but keeps access (nothing cancelled)
  await grant(bob, 10);
  assert.equal((await bob.req("POST", "/api/ai/subscribe", {})).code, "ai_unavailable");
  assert.equal((await bob.req("GET", "/api/ai/me")).entitlements.translate, true);
  assert.equal((await bob.req("GET", "/api/membership/me")).tier, "plus");
  // translate off too → still refused; both back → sellable again
  S().translate.setProvider(null);
  assert.equal((await anon.req("GET", "/api/ai/config")).plans[0].featureStatus.find((f) => f.key === "translate").status, "قريباً");
  S().translate.setProvider(orTranslate); S().assistant.setProvider(orAssistant);
  assert.equal((await anon.req("GET", "/api/ai/config")).sellable, true);
  await db().run("DELETE FROM ai_subscriptions"); await db().run("DELETE FROM assistant_meta WHERE key='ai_outage'");
});

test("compensation: +1 day per full day of outage to live subscriptions, idempotent, cleared when back on", async () => {
  offset = 0;
  await grant(sara, 30); await grant(omar, 5);
  const s0 = await endOf(sara), o0 = await endOf(omar);
  assert.deepEqual(await S().ai.compensate(), { outage: false, credited: 0, days: 0 }, "all on → nothing");
  S().translate.setProvider(null);
  const first = await S().ai.compensate(); assert.equal(first.outage, true); assert.equal(first.credited, 0, "the outage starts now");
  offset = 0.6 * DAY; assert.equal((await S().ai.compensate()).credited, 0, "no full day yet");
  offset = 1.2 * DAY;
  const one = await S().ai.compensate(); assert.equal(one.credited, 2); assert.equal(one.days, 1);
  assert.equal(await endOf(sara), s0 + DAY); assert.equal(await endOf(omar), o0 + DAY);
  assert.equal((await S().ai.compensate()).credited, 0, "same day twice → no second credit");
  assert.equal((await S().ai.maintain()).compensated, 0, "the leased job runs the same idempotent step");
  assert.equal(await endOf(sara), s0 + DAY);
  offset = 3.5 * DAY;
  const r = await S().ai.maintain(); assert.equal(r.compensated, 2);
  assert.equal(await endOf(sara), s0 + 3 * DAY, "three full days in total"); assert.equal(await endOf(omar), o0 + 3 * DAY);
  const st = await S().ai.providers(); assert.equal(st.outage.creditedDays, 3); assert.equal(st.sellable, false);
  // two concurrent runs on the next day credit once
  offset = 4.5 * DAY;
  const both = await Promise.all([S().ai.compensate(), S().ai.compensate()]);
  assert.equal(both.reduce((n, x) => n + x.credited, 0), 2); assert.equal(await endOf(sara), s0 + 4 * DAY);
  assert.ok(await db().get("SELECT 1 x FROM audit_log WHERE action='ai_outage_credit'"), "audited (no money, no ledger)");
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM ledger_journal WHERE source='ai'").catch(() => ({ n: 0 }))).n), 0);
  // back on → the outage row is removed; a later outage starts afresh
  S().translate.setProvider(orTranslate);
  assert.equal((await S().ai.compensate()).outage, false);
  assert.equal(await db().get("SELECT 1 x FROM assistant_meta WHERE key='ai_outage'"), undefined);
  offset = 0; await db().run("DELETE FROM ai_subscriptions");
});

test("embeddings fallback: no embedding model or an embedding error → keyword retrieval; ask still answers with sources", async () => {
  await grant(sara, 30);
  H.app.ctx.rl.w.clear();
  const pr = await bob.req("POST", "/api/posts", { text: "تعلم البرمجة بلغة بايثون خطوة بخطوة هو أفضل بداية للمبتدئين" }); assert.equal(pr.status, 200, pr.error);
  H.app.ctx.rl.w.clear(); await bob.req("POST", "/api/posts", { text: "أفضل مطاعم السمك في جدة على الكورنيش" });
  // 1) OpenRouter with embeddings off
  S().assistant.setProvider(L.createProvider({ ...D.aiEnv(OR_ENV), ASSISTANT_EMBED_MODEL: "off" }, { fetch: orFetch }));
  const cfg = await sara.req("GET", "/api/assistant/config"); assert.equal(cfg.available, true); assert.equal(cfg.semantic, false);
  assert.deepEqual(await S().assistant.indexPending(), { indexed: 0, skipped: "no_embeddings" });
  const s = await sara.req("POST", "/api/assistant/search", { q: "تعلم بايثون" });
  assert.equal(s.status, 200, s.error); assert.equal(s.mode, "keyword"); assert.equal(s.items[0].postId, pr.post.id);
  const a = await sara.req("POST", "/api/assistant/ask", { q: "كيف أبدأ تعلم البرمجة؟" });
  assert.equal(a.status, 200, a.error); assert.equal(a.mode, "keyword"); assert.ok(a.points.length >= 1); assert.equal(a.sources[0].postId, pr.post.id);
  assert.ok(!calls.some((c) => c.url.endsWith("/embeddings")), "no embedding call at all");
  const w = await sara.req("POST", "/api/assistant/write", { text: "مرحبا", mode: "improve" }); assert.equal(w.status, 200, w.error); assert.equal(w.provider, "openrouter");
  // 2) embedding model set but the endpoint fails → keyword, still 200
  S().assistant.setProvider(orAssistant); failEmbed = true; calls.length = 0;
  const a2 = await sara.req("POST", "/api/assistant/ask", { q: "تعلم البرمجة بايثون" });
  assert.equal(a2.status, 200, a2.error); assert.equal(a2.mode, "keyword"); assert.ok(a2.sources.length >= 1);
  assert.ok(calls.some((c) => c.url.endsWith("/embeddings")), "tried the embedding first");
  assert.equal(calls.find((c) => c.url.endsWith("/chat/completions")).body.model, D.DEFAULT_FAST, "ask uses the SMART model (defaults to FAST)");
  // 3) the chat model itself fails → verbatim extractive points, never an invented answer
  failEmbed = false; failChat = true;
  const a3 = await sara.req("POST", "/api/assistant/ask", { q: "تعلم البرمجة بايثون" });
  assert.equal(a3.status, 200, a3.error); assert.equal(a3.grounded, "extractive"); assert.ok(a3.points.length >= 1);
  failChat = false; await db().run("DELETE FROM ai_subscriptions");
});

test("admin «اختبر الآن»: auth, one tiny live request per provider, ok / error code + latency", async () => {
  const anon = new H.Client();
  assert.equal((await anon.req("POST", "/api/admin/ai/providers/test", {})).status, 401);
  assert.equal((await sara.req("POST", "/api/admin/ai/providers/test", {})).status, 403);
  assert.equal((await sara.req("GET", "/api/admin/ai/providers")).status, 403);
  const st = await admin.req("GET", "/api/admin/ai/providers");
  assert.equal(st.status, 200); assert.deepEqual(st.providers.map((p) => [p.target, p.available]), [["assistant", true], ["translate", true], ["aihub_free", true]]);
  const r = await admin.req("POST", "/api/admin/ai/providers/test", {});
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(r.results.map((x) => [x.target, x.ok, x.provider]), [["assistant", true, "openrouter"], ["translate", true, "openrouter"], ["aihub_free", true, "openrouter"]]);
  for (const x of r.results) assert.ok(Number.isInteger(x.ms) && x.ms >= 0, "latency in ms");
  assert.ok(calls.every((c) => c.headers["X-Title"] === "Mujtama Plus"), "attribution headers on every probe");
  assert.ok(calls.filter((c) => c.url.endsWith("/chat/completions")).every((c) => (c.body.max_tokens || 0) <= 60), "tiny requests");
  failChat = true;
  const bad = await admin.req("POST", "/api/admin/ai/providers/test", { target: "assistant" });
  assert.deepEqual(bad.results.map((x) => [x.target, x.ok, x.code]), [["assistant", false, "bad_key"]]);
  const hub = await admin.req("POST", "/api/admin/ai/providers/test", { target: "aihub_free" });
  assert.equal(hub.results[0].ok, false); assert.equal(hub.results[0].code, "bad_key");
  assert.equal((await admin.req("POST", "/api/admin/ai/providers/test", { target: "nope" })).status, 400);
  S().translate.setProvider(null);
  const off = await admin.req("POST", "/api/admin/ai/providers/test", { target: "translate" });
  assert.deepEqual([off.results[0].ok, off.results[0].code], [false, "not_configured"]);
  S().translate.setProvider(orTranslate);
});
