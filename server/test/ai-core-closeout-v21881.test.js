/* v2.188.1 «AI Core» phase-1 close-out — no app AI key anywhere, Anthropic compatibility. No real keys, no network.
 * Covers: OPENAI_API_KEY (and the other old app keys) present in the environment builds NO app-paid provider: lib/llm.js stays
 * extractive, lib/asr.js stays unavailable (only a keyless self-hosted WHISPER_URL), services/a11y.js builds no vision model and no
 * keyed captioner; the OpenAI-compatible adapter sends neither response_format json_object nor temperature to Anthropic (its
 * compatibility layer answers 400 to both) and keeps them for every other provider. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");

const FAKE = { OPENAI_API_KEY: "sk-test-" + "x".repeat(30), A11Y_VISION_KEY: "sk-test-" + "v".repeat(30), A11Y_ASR_KEY: "sk-test-" + "a".repeat(30), WHISPER_API_KEY: "sk-test-" + "w".repeat(30) };
function withEnv(vars, fn) {
  const saved = {}; for (const k of Object.keys(vars)) { saved[k] = process.env[k]; if (vars[k] === undefined) delete process.env[k]; else process.env[k] = vars[k]; }
  const restore = () => { for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } };
  try { const r = fn(); if (r && typeof r.then === "function") return r.finally(restore); restore(); return r; } catch (e) { restore(); throw e; }
}

test("lib/llm.js: OPENAI_API_KEY in the environment builds no app-paid provider (extractive only)", async () => {
  const { createLLM } = require("../lib/llm");
  const env = { ...FAKE, LLM_PROVIDER: "openai" };
  const llm = createLLM({ get: async () => ({ c: 0 }), run: async () => ({}) }, { env, secret: (k) => env[k], log: { error() {} } });
  assert.deepEqual(llm.providers(), ["extractive"]);
  assert.equal(llm.active, "extractive");
  const st = await llm.status(); assert.equal(st.openaiConfigured, false);
  let fetched = 0; const real = global.fetch; global.fetch = async () => { fetched++; throw new Error("no network"); };
  try {
    const r = await llm.summarize({ kind: "نقاش", sources: [{ id: "p1", text: "هذا نص طويل بما يكفي ليكون جملة كاملة في النقاش العام." }, { id: "c1", text: "وهذا تعليق آخر يضيف معلومة مفيدة إلى النقاش العام." }] });
    assert.equal(r.provider, "extractive"); assert.equal(fetched, 0, "no provider call");
  } finally { global.fetch = real; }
});

test("lib/asr.js: no app key — unavailable unless a keyless self-hosted WHISPER_URL is set", () => {
  withEnv({ ...FAKE, WHISPER_URL: undefined }, () => {
    delete require.cache[require.resolve("../lib/asr")];
    assert.equal(require("../lib/asr").createASR().available, false);
  });
  withEnv({ ...FAKE, WHISPER_URL: "http://127.0.0.1:9/asr" }, () => {
    assert.equal(require("../lib/asr").createASR().available, true);
  });
});

test("services/a11y.js: app keys in the environment build no vision model and no keyed captioner", async () => {
  const saved = process.env.TEST_DATABASE_URL; delete process.env.TEST_DATABASE_URL;
  await withEnv({ ...FAKE, WHISPER_URL: undefined }, async () => {
    const H = await boot({ databaseUrl: "sqlite::memory:", a11yOpts: { jobs: false, env: { ...FAKE } }, piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false } });
    try {
      const s = H.app.ctx.services.a11y;
      assert.equal(s.vision(), false); assert.equal(s.captioner(), false);
      const cfg = await (await fetch(H.base + "/api/a11y/config")).json();
      assert.equal(cfg.vision, false); assert.equal(cfg.autoCaptions, false);
    } finally { await H.app.close(); }
  });
  if (saved !== undefined) process.env.TEST_DATABASE_URL = saved;
});

test("adapter: Anthropic gets no response_format json_object and no temperature; others keep both", async () => {
  const OAI = require("../ai-core/adapters/openai-compatible");
  const { CATALOG } = require("../ai-core/catalog");
  const bodies = {};
  const fetchImpl = async (url, o) => { bodies[String(url)] = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "{\"ok\":1}" } }], usage: {} }) }; };
  for (const id of ["anthropic", "groq"]) {
    const p = CATALOG.find((x) => x.id === id);
    await OAI.create({ provider: p, key: "test-key-" + "k".repeat(20), model: "m", fetchImpl }).chat([{ role: "user", content: "hi" }], { json: true, maxTokens: 50 });
  }
  const an = bodies["https://api.anthropic.com/v1/chat/completions"], gq = bodies["https://api.groq.com/openai/v1/chat/completions"];
  assert.ok(an && gq);
  assert.equal(an.response_format, undefined); assert.equal(an.temperature, undefined); assert.equal(an.max_tokens, 50);
  assert.deepEqual(gq.response_format, { type: "json_object" }); assert.equal(gq.temperature, 0.4);
});
