/* v2.233 — «خلفية من وصفك»: an AI phone wallpaper from the member's description, on the member's OWN AI connection (BYOK). ALL MOCK: no
 * real key, no network, no paid request — a fake fetch answers in each provider's documented wire format and records what it received.
 *   A adapters: request shape + parse for OpenAI (Images API), Gemini (generateContent + responseModalities IMAGE), xAI (/images/generations),
 *     OpenRouter (Image API POST /api/v1/images, inline base64 / data URL, 402/403 billing);
 *     key only in headers; documented error mapping; thought images skipped; no image() on connectors without a verified endpoint
 *   B capabilities: image_generation «supported» only where implemented (effective = connector status, not the chat model's claim)
 *   C route POST /api/ai/background: auth, CSRF header, prompt validation (3..300), Plus, no connection, unsupported provider (names the
 *     ones that work), provider errors, daily limit, one at a time, success → portrait WebP ≤ 350 KB stored under the member, url, usage
 *   D prefs: bg/chatBg "custom" + bgCustom accepts the member's OWN stored image only (foreign / external / unknown file refused),
 *     namespace «aibg» reserved, recent list capped and old files swept (in-use file kept)
 *   E privacy: the key, the description and the image never reach a log line */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");
const { boot } = require("./helpers");
const PL = require("../lib/prefs-lib");
const OAI = require("../ai-core/adapters/openai-compatible"), GEM = require("../ai-core/adapters/gemini");

const VAULT_KEY = crypto.randomBytes(32).toString("base64");
const K = { openai: "sk-proj-" + "o".repeat(40), gemini: "AIza" + "g".repeat(35), xai: "xai-" + "x".repeat(40), deepseek: "sk-" + "d".repeat(40) };
const PNG = PL.iconPng("sunset", 512), PNG64 = PNG.toString("base64");
const okJson = (j, status = 200) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
const calls = [];
let mode = "ok";
const MODELS = { "https://api.openai.com/v1/models": { data: [{ id: "gpt-6-luna" }] }, "https://api.x.ai/v1/models": { data: [{ id: "grok-4.3" }] }, "https://api.deepseek.com/models": { data: [{ id: "deepseek-flash" }] } };
async function fakeFetch(url, o = {}) {
  const u = String(url), body = o.body ? JSON.parse(o.body) : null;
  if (/\/images\/generations$|:generateContent$|openrouter\.ai\/api\/v1\/images$/.test(u)) {
    calls.push({ url: u, body, headers: o.headers || {} });
    if (mode === "slow") await new Promise((r) => setTimeout(r, 300));
    if (mode === "badkey") return new Response(JSON.stringify({ error: { message: "Incorrect API key provided" } }), { status: 401 });
    if (mode === "quota") return new Response(JSON.stringify({ error: { message: "You exceeded your current quota", code: "insufficient_quota" } }), { status: 429 });
    if (mode === "junk") return okJson({ data: [{ b64_json: Buffer.from("not an image at all").toString("base64") }] });
    if (u.includes("googleapis.com")) {
      // v2.233.2: Nano Banana 3 — a free-tier key gets 429 RESOURCE_EXHAUSTED with a free-tier limit of 0 (the model is Paid Tier only)
      if (mode === "freetier") return new Response(JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota, please check your plan and billing details. * Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-nano-banana-3" } }), { status: 429 });
      if (mode === "gem403") return new Response(JSON.stringify({ error: { code: 403, status: "PERMISSION_DENIED", message: "Your project is not eligible for the free tier. Check your billing and tier status." } }), { status: 403 });
      return okJson({ candidates: [{ content: { role: "model", parts: [{ inlineData: { mimeType: "image/png", data: PNG64 }, thoughtSignature: "sig" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 1120 }, modelVersion: "gemini-nano-banana-3" });
    }
    if (u.includes("openrouter.ai")) return okJson({ created: 1, data: [{ b64_json: PNG64, media_type: "image/png" }], usage: { cost: 0.04 } });
    if (u.includes("x.ai")) return okJson({ data: [{ b64_json: PNG64, mime_type: "image/png" }] });
    return okJson({ created: 1, data: [{ b64_json: PNG64 }], output_format: "png", model: "gpt-image-2.6-flare" });
  }
  if (MODELS[u]) return okJson(MODELS[u]);
  if (u.startsWith("https://generativelanguage.googleapis.com/v1beta/models?")) return okJson({ models: [{ name: "models/gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", supportedGenerationMethods: ["generateContent"] }] });
  return new Response("{}", { status: 404 });
}

let H, admin, n = 0;
const db = () => H.app.ctx.db, core = () => H.app.ctx.aiCore, st = () => H.app.ctx.storage;
async function member(plus = true) {
  H.app.ctx.rl.w.clear();
  const handle = "bgm" + (++n), cl = new H.Client(); const r = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); cl.id = r.user.id;
  if (plus) await H.app.ctx.services.ai.grant({ id: admin.id }, { user: handle, days: 30 });
  return cl;
}
const link = async (m, provider) => { const r = await m.req("POST", "/api/ai-core/connections", { provider, key: K[provider] }); assert.equal(r.status, 200, provider + ": " + r.error); return r.connection.id; };
const gen = (m, prompt, headers) => m.req("POST", "/api/ai/background", { prompt }, headers);

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false },
    aiCoreOpts: { env: { AI_VAULT_KEY: VAULT_KEY, PUBLIC_ORIGIN: "https://mp.test" }, fetch: fakeFetch, legacyImport: false } });
  await core().ready;
  admin = new H.Client(); const r = await admin.req("POST", "/api/auth/register", { name: "مدير", handle: "bg_admin", password: "secret123" }); admin.id = r.user.id;
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
});
test.after(() => H.app.close());
test.beforeEach(() => { H.app.ctx.rl.w.clear(); calls.length = 0; mode = "ok"; });

/* ---------------- A · adapters ---------------- */
function rec(answer) { const seen = []; return { seen, fetchImpl: async (url, o) => { seen.push({ url: String(url), headers: o.headers, body: JSON.parse(o.body) }); return answer(); } }; }
test("A1 · OpenAI: POST /v1/images/generations with gpt-image-2.6-flare, portrait 1024x1536, webp; b64_json parsed; key only in the header", async () => {
  const r = rec(() => okJson({ data: [{ b64_json: "QUJD" }], output_format: "webp", model: "gpt-image-2.6-flare-2026-12-01" }));
  const a = OAI.create({ provider: { id: "openai", base: "https://api.openai.com/v1" }, key: K.openai, fetchImpl: r.fetchImpl });
  const out = await a.image({ prompt: "  calm sea  " });
  assert.equal(r.seen[0].url, "https://api.openai.com/v1/images/generations");
  assert.equal(r.seen[0].headers.Authorization, "Bearer " + K.openai);
  assert.deepEqual(r.seen[0].body, { model: "gpt-image-2.6-flare", prompt: "calm sea", size: "1024x1536", quality: "medium", output_format: "webp", n: 1 });
  assert.ok(!("response_format" in r.seen[0].body), "GPT image models reject response_format");
  assert.deepEqual(out, { mime: "image/webp", data: "QUJD", model: "gpt-image-2.6-flare-2026-12-01" });
  assert.ok(!r.seen[0].url.includes(K.openai) && !JSON.stringify(r.seen[0].body).includes(K.openai));
  await a.image({ prompt: "x", size: "square" }); assert.equal(r.seen[1].body.size, "1024x1024");
});
test("A2 · xAI: grok-imagine-image-2.0, aspect_ratio 9:16, resolution 1k, response_format b64_json; mime_type read", async () => {
  const r = rec(() => okJson({ data: [{ b64_json: "WFla", mime_type: "image/jpeg", revised_prompt: "" }], usage: { cost_in_usd_ticks: 1 } }));
  const a = OAI.create({ provider: { id: "xai", base: "https://api.x.ai/v1" }, key: K.xai, fetchImpl: r.fetchImpl });
  const out = await a.image({ prompt: "desert stars" });
  assert.equal(r.seen[0].url, "https://api.x.ai/v1/images/generations");
  assert.equal(r.seen[0].headers.Authorization, "Bearer " + K.xai);
  assert.deepEqual(r.seen[0].body, { model: "grok-imagine-image-2.0", prompt: "desert stars", aspect_ratio: "9:16", resolution: "1k", response_format: "b64_json", n: 1 });
  assert.deepEqual(out, { mime: "image/jpeg", data: "WFla", model: "grok-imagine-image-2.0" });
});
test("A3 · Gemini: generateContent on gemini-nano-banana-3 (v2.233.2), responseModalities IMAGE, imageConfig 9:16 / 1K, no maxOutputTokens; thought images skipped", async () => {
  const r = rec(() => okJson({ candidates: [{ content: { role: "model", parts: [{ inlineData: { mimeType: "image/png", data: "VEhPVUdIVA==" }, thought: true }, { text: "here" }, { inlineData: { mimeType: "image/png", data: "RklOQUw=" }, thoughtSignature: "s" }] }, finishReason: "STOP" }], modelVersion: "gemini-nano-banana-3" }));
  const a = GEM.create({ provider: { id: "gemini", base: "https://generativelanguage.googleapis.com/v1beta" }, key: K.gemini, fetchImpl: r.fetchImpl });
  const out = await a.image({ prompt: "Asir mountains" });
  assert.equal(r.seen[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent");
  assert.equal(r.seen[0].headers["x-goog-api-key"], K.gemini); assert.ok(!r.seen[0].url.includes(K.gemini), "never ?key=");
  assert.deepEqual(r.seen[0].body, { contents: [{ role: "user", parts: [{ text: "Asir mountains" }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "9:16", imageSize: "1K" } } });
  assert.deepEqual(out, { mime: "image/png", data: "RklOQUw=", model: "gemini-nano-banana-3" });
});
test("A3b · Gemini Nano Banana 3 (v2.233.2): model ID gemini-nano-banana-3 everywhere (adapter, capabilities), no 2.1 left; exact body; no unsupported params; JPEG default answer accepted; square → 1:1", async () => {
  assert.equal(GEM.IMAGE_MODEL, "gemini-nano-banana-3");
  const fs = require("node:fs"), path = require("node:path");
  for (const f of ["../ai-core/capabilities.js", "../ai-core/adapters/gemini.js"]) {
    const src = fs.readFileSync(path.join(__dirname, f), "utf8").split("\n").filter((l) => !/^\s*(\/\*|\*)/.test(l)).join("\n"); // code only, not the history comment
    assert.match(src, /gemini-nano-banana-3/, f); assert.doesNotMatch(src, /nano-banana-2\.1/, f);
  }
  const r = rec(() => okJson({ candidates: [{ content: { role: "model", parts: [{ inlineData: { mimeType: "image/jpeg", data: "SlBFRw==" }, thoughtSignature: "t" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 17, candidatesTokenCount: 1120 } }));
  const a = GEM.create({ provider: { id: "gemini", base: "https://generativelanguage.googleapis.com/v1beta/" }, key: K.gemini, fetchImpl: r.fetchImpl });
  assert.equal(a.imageModel, "gemini-nano-banana-3");
  const out = await a.image({ prompt: "  quiet dunes  " });
  assert.equal(r.seen[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent");
  const b = r.seen[0].body;
  assert.deepEqual(b, { contents: [{ role: "user", parts: [{ text: "quiet dunes" }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "9:16", imageSize: "1K" } } });
  for (const k of ["maxOutputTokens", "temperature", "topP", "topK", "seed", "responseLogprobs", "logprobs"]) assert.ok(!(k in b.generationConfig), k + " is not sent to Nano Banana 3");
  assert.deepEqual(out, { mime: "image/jpeg", data: "SlBFRw==", model: "gemini-nano-banana-3" }, "no modelVersion → the requested model ID");
  await a.image({ prompt: "x", size: "square" }); assert.deepEqual(r.seen[1].body.generationConfig.imageConfig, { aspectRatio: "1:1", imageSize: "1K" });
  // a free-tier key (no quota for a Paid-Tier-only model) → quota, never rate
  const code = async (status, body) => { try { await GEM.create({ provider: { id: "gemini" }, key: K.gemini, fetchImpl: async () => new Response(JSON.stringify(body), { status }) }).image({ prompt: "p" }); return "none"; } catch (e) { return e.code; } };
  assert.equal(await code(429, { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota, please check your plan and billing details. * Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-nano-banana-3" } }), "quota");
  assert.equal(await code(403, { error: { code: 403, status: "PERMISSION_DENIED", message: "Your project is not eligible for the free tier. Check your billing and tier status." } }), "quota");
});
test("A4 · errors map to the stable codes; a safety block is «blocked»; an empty answer is never an image", async () => {
  const mk = (id, base, status, body) => (id === "gemini" ? GEM : OAI).create({ provider: { id, base }, key: "k".repeat(20), fetchImpl: async () => new Response(JSON.stringify(body), { status }) });
  const code = async (a) => { try { await a.image({ prompt: "p" }); return "none"; } catch (e) { return e.code; } };
  assert.equal(await code(mk("openai", "https://o", 401, { error: { message: "Incorrect API key provided" } })), "bad_key");
  assert.equal(await code(mk("openai", "https://o", 429, { error: { message: "You exceeded your current quota" } })), "quota");
  assert.equal(await code(mk("openai", "https://o", 429, { error: { message: "Rate limit reached" } })), "rate");
  assert.equal(await code(mk("openai", "https://o", 400, { error: { message: "Your request was rejected by the safety system", code: "moderation" } })), "blocked");
  assert.equal(await code(mk("xai", "https://x", 500, {})), "outage");
  assert.equal(await code(mk("openai", "https://o", 200, { data: [] })), "blocked");
  assert.equal(await code(mk("openai", "https://o", 200, {})), "provider_error");
  assert.equal(await code(mk("gemini", "https://g", 200, { promptFeedback: { blockReason: "SAFETY" } })), "blocked");
  assert.equal(await code(mk("gemini", "https://g", 200, { candidates: [{ content: { parts: [{ text: "no" }] }, finishReason: "IMAGE_SAFETY" }] })), "blocked");
  assert.equal(await code(mk("gemini", "https://g", 400, { error: { status: "INVALID_ARGUMENT", message: "API key not valid. API_KEY_INVALID" } })), "bad_key");
});
test("A5 · no image() where no image endpoint was verified for the connector (DeepSeek, Mistral, Groq, Claude)", () => {
  for (const id of ["deepseek", "mistral", "groq", "anthropic"]) assert.equal(typeof core().registry.adapter(id, "probe").image, "undefined", id);
  for (const id of ["openai", "gemini", "xai", "openrouter"]) assert.equal(typeof core().registry.adapter(id, "probe").image, "function", id);
});

/* v2.233 · OpenRouter Image API (https://openrouter.ai/docs/features/multimodal/image-generation): POST /api/v1/images, never chat */
test("A6 · OpenRouter: request shape on POST /api/v1/images, inline base64 + data URL parsed, a signed url never fetched", async () => {
  const seen = [];
  const mk = (answer) => OAI.create({ provider: { id: "openrouter", base: "https://openrouter.ai/api/v1" }, key: "sk-or-" + "r".repeat(40), referer: "https://mp.test",
    fetchImpl: async (url, o) => { seen.push({ url: String(url), body: JSON.parse(o.body), headers: o.headers }); return typeof answer === "function" ? answer() : okJson(answer); } });
  const a = mk({ created: 1, data: [{ b64_json: PNG64, media_type: "image/png" }], usage: { cost: 0.04 } });
  assert.equal(a.imageModel, "openai/gpt-image-2");
  const r = await a.image({ prompt: "  جبال عسير  " });
  assert.equal(seen[0].url, "https://openrouter.ai/api/v1/images", "the dedicated Image API, not /chat/completions");
  assert.deepEqual(seen[0].body, { model: "openai/gpt-image-2", prompt: "جبال عسير", aspect_ratio: "9:16", quality: "medium", output_format: "webp", n: 1 });
  assert.equal("response_format" in seen[0].body, false, "omitted → inline base64 (documented default)");
  assert.equal(seen[0].headers.Authorization, "Bearer sk-or-" + "r".repeat(40));
  assert.equal(seen[0].headers["HTTP-Referer"], "https://mp.test"); assert.equal(seen[0].headers["X-Title"], "Mujtama Plus");
  assert.deepEqual(r, { mime: "image/png", data: PNG64, model: "openai/gpt-image-2" });
  await mk({ data: [{ b64_json: PNG64 }] }).image({ prompt: "x", size: "square" }); assert.equal(seen[1].body.aspect_ratio, "1:1");
  const d = await mk({ data: [{ b64_json: "data:image/webp;base64," + PNG64 }] }).image({ prompt: "x" }); assert.equal(d.mime, "image/webp"); assert.equal(d.data, PNG64);
  const u = await mk({ data: [{ url: "data:image/jpeg;base64," + PNG64 }] }).image({ prompt: "x" }); assert.equal(u.mime, "image/jpeg"); assert.equal(u.data, PNG64);
  const n0 = seen.length; let code = "none";
  try { await mk({ data: [{ url: "https://storage.googleapis.com/openrouter-generated-media-us/v1/x" }] }).image({ prompt: "x" }); } catch (e) { code = e.code; }
  assert.equal(code, "provider_error"); assert.equal(seen.length, n0 + 1, "the signed https url is not fetched");
  const w = await mk({ data: [{ b64_json: PNG64 }] }).image({ prompt: "x" }); assert.equal(w.mime, "image/webp", "no media_type → the requested webp");
});
test("A7 · OpenRouter billing errors: 402 credits → quota, 403 key limit → quota, 402 in-flight budget → rate, 401 → bad_key", async () => {
  const mk = (status, body) => OAI.create({ provider: { id: "openrouter", base: "https://openrouter.ai/api/v1" }, key: "sk-or-" + "r".repeat(40), fetchImpl: async () => new Response(JSON.stringify(body), { status }) });
  const code = async (a) => { try { await a.image({ prompt: "p" }); return "none"; } catch (e) { return e.code; } };
  assert.equal(await code(mk(402, { error: { code: 402, message: "Insufficient credits", metadata: { limit_source: "openrouter_credits" } } })), "quota");
  assert.equal(await code(mk(403, { error: { code: 403, message: "Key limit exceeded", metadata: { limit_source: "openrouter_key_limit" } } })), "quota");
  assert.equal(await code(mk(403, { error: { code: 403, message: "Forbidden" } })), "permission");
  assert.equal(await code(mk(402, { error: { code: 402, message: "Budget", metadata: { limit_source: "openrouter_in_flight_budget" } } })), "rate");
  assert.equal(await code(mk(401, { error: { code: 401, message: "No auth credentials found" } })), "bad_key");
  assert.equal(await code(mk(502, { error: { code: 502, message: "Generation failed" } })), "outage");
  assert.equal(await code(mk(200, { error: { code: 402, message: "Insufficient credits" } })), "quota", "an error inside a 200 body");
});

/* ---------------- B · capabilities ---------------- */
test("B · image_generation «supported» for OpenAI / Gemini / xAI / OpenRouter only (ar + en note); effective ignores the chat model's own output", async () => {
  const m = await member();
  const r = await m.req("GET", "/api/ai-core/capabilities"); assert.equal(r.status, 200, r.error);
  const by = Object.fromEntries(r.connectors.map((x) => [x.provider, x.features.image_generation]));
  for (const id of ["openai", "gemini", "xai", "openrouter"]) { assert.equal(by[id].status, "supported", id); assert.equal(by[id].note.length, 2); assert.match(by[id].note[0], /خلفية/); }
  for (const id of ["deepseek", "mistral", "groq", "anthropic", "chatgpt"]) assert.ok(["later", "unsupported"].includes(by[id].status), id);
  const cid = await link(m, "openai");
  const c = await m.req("GET", `/api/ai-core/connections/${cid}/capabilities?model=gpt-6-luna`); assert.equal(c.status, 200, c.error);
  assert.equal(c.features.image_generation.effective, "supported", "the documented image model draws, not the text model");
});

/* ---------------- C · route ---------------- */
test("C1 · auth required and the CSRF header required", async () => {
  const r = await fetch(H.base + "/api/ai/background", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "mujtama" }, body: JSON.stringify({ prompt: "جبال" }) });
  assert.equal(r.status, 401);
  const g = await fetch(H.base + "/api/ai/background"); assert.equal(g.status, 401);
  const m = await member(); await link(m, "openai");
  const x = await fetch(H.base + "/api/ai/background", { method: "POST", headers: { "Content-Type": "application/json", Cookie: m.cookie }, body: JSON.stringify({ prompt: "جبال عسير" }) });
  assert.equal(x.status, 403); assert.equal(calls.length, 0, "no provider call");
});
test("C2 · prompt: 3..300 characters after trimming, a string — no provider call when refused", async () => {
  const m = await member(); await link(m, "openai");
  for (const p of [undefined, 5, "", "  ab  ", "x".repeat(301)]) { const r = await gen(m, p); assert.equal(r.status, 400, String(p)); assert.equal(r.code, "bad_prompt"); }
  assert.equal(calls.length, 0);
  const ok = await gen(m, "  " + "ب".repeat(300) + "  "); assert.equal(ok.status, 200, ok.error);
});
test("C3 · Plus required (the existing AI rule) and no connection → no_ai_connection with a link to the AI Center", async () => {
  const free = await member(false); await core().connections.insert(free.id, "openai", "api_key", K.openai); // linking itself needs Plus
  const p = await gen(free, "مجرة بنفسجية"); assert.equal(p.status, 402); assert.equal(p.code, "plus_required");
  const m = await member();
  const r = await gen(m, "مجرة بنفسجية"); assert.equal(r.status, 409); assert.equal(r.code, "no_ai_connection"); assert.equal(r.href, "#/aihub");
  assert.deepEqual(r.providers.map((x) => x.id).sort(), ["gemini", "openai", "openrouter", "xai"]);
  assert.equal(calls.length, 0);
});
test("C4 · a default connection that cannot draw images → image_unsupported naming the providers that work; never moved to another connection", async () => {
  const m = await member(); const ds = await link(m, "deepseek"); await link(m, "openai");
  await m.req("PUT", "/api/ai-core/defaults", { connectionId: ds });
  const r = await gen(m, "صحراء ونجوم"); assert.equal(r.status, 409); assert.equal(r.code, "image_unsupported");
  assert.match(r.error, /DeepSeek/); assert.match(r.error, /OpenAI API/); assert.match(r.error, /Gemini/); assert.match(r.error, /Grok/); assert.match(r.error, /OpenRouter/);
  assert.equal(calls.length, 0, "the OpenAI connection is NOT used instead");
  const s = await m.req("GET", "/api/ai/background"); assert.equal(s.connection.provider, "deepseek"); assert.equal(s.connection.images, false);
});
test("C5 · success on OpenAI / Gemini / xAI / OpenRouter: the provider gets the wallpaper brief + description; a portrait WebP ≤ 350 KB is stored under the member", async () => {
  for (const pid of ["openai", "gemini", "xai", "openrouter"]) {
    const m = await member(); if (pid === "openrouter") await core().connections.insert(m.id, "openrouter", "oauth", "sk-or-" + "r".repeat(40)); else await link(m, pid); calls.length = 0;
    const r = await gen(m, "جبال عسير وقت الغروب"); assert.equal(r.status, 200, pid + ": " + r.error);
    assert.equal(calls.length, 1, pid); if (pid === "openrouter") assert.equal(calls[0].url, "https://openrouter.ai/api/v1/images");
    const sent = pid === "gemini" ? calls[0].body.contents[0].parts[0].text : calls[0].body.prompt;
    assert.match(sent, /portrait \(9:16\) phone wallpaper/); assert.match(sent, /no text, letters/); assert.match(sent, /watermarks/); assert.ok(sent.endsWith("جبال عسير وقت الغروب"));
    assert.match(r.url, new RegExp(`^/media/pf-${m.id}-aibg-[0-9a-f]{12}\\.webp$`));
    assert.equal(r.used, 1); assert.equal(r.limit, 10); assert.equal(r.recent[0].url, r.url); assert.equal(r.provider, pid);
    const key = r.url.slice(7), buf = await st().get(key);
    assert.ok(buf && buf.length <= 350 * 1024); assert.equal(buf.slice(0, 4).toString(), "RIFF"); assert.equal(buf.slice(8, 12).toString(), "WEBP");
    const media = await fetch(H.base + r.url); assert.equal(media.status, 200); assert.match(media.headers.get("content-type") || "", /webp/);
    const u = await db().all("SELECT provider_id, feature, status, model_key FROM ai_usage_records WHERE user_id=$1", [m.id]);
    assert.equal(u.length, 1); assert.equal(u[0].feature, "background"); assert.equal(u[0].status, "ok"); assert.equal(u[0].provider_id, pid);
  }
});
test("C6 · provider errors reach the member as stable codes (no provider text); bad key marks the connection; failures do not count toward the limit", async () => {
  const m = await member(); await link(m, "openai");
  mode = "quota"; let r = await gen(m, "بحر هادئ"); assert.equal(r.code, "quota"); assert.doesNotMatch(JSON.stringify(r), /exceeded your current quota/);
  mode = "junk"; r = await gen(m, "بحر هادئ"); assert.equal(r.status, 502); assert.equal(r.code, "image_invalid");
  mode = "badkey"; r = await gen(m, "بحر هادئ"); assert.equal(r.code, "bad_key");
  const c = await db().get("SELECT status FROM ai_provider_connections WHERE user_id=$1", [m.id]); assert.notEqual(c.status, "active");
  const s = await m.req("GET", "/api/ai/background"); assert.equal(s.used, 0, "failed attempts are not counted");
  assert.equal((await st().list(`pf-${m.id}-aibg-`)).length, 0, "nothing stored");
});
test("C6b · Gemini on a free-tier key (Nano Banana 3 is Paid Tier only) → 402 quota with a clear Arabic paid-key hint + remedy + billing link; no provider text; not counted", async () => {
  for (const [mm, label] of [["freetier", "429 free-tier limit 0"], ["gem403", "403 billing/tier"]]) {
    const m = await member(); await link(m, "gemini"); calls.length = 0;
    mode = mm; const r = await gen(m, "بحر هادئ");
    assert.equal(r.status, 402, label); assert.equal(r.code, "quota", label);
    assert.match(r.error, /Nano Banana 3/); assert.match(r.error, /مفتاح Gemini مدفوع/); assert.match(r.remedy, /الفوترة/);
    assert.equal(r.href, "https://aistudio.google.com/billing");
    assert.doesNotMatch(JSON.stringify(r), /exceeded your current quota|free_tier_requests|not eligible/);
    assert.equal(calls.length, 1); assert.equal(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent");
    // v2.234.1: an image refusal must not disable the connection — chat on the same free-tier key still works
    const c = await db().get("SELECT status, last_error_code FROM ai_provider_connections WHERE user_id=$1", [m.id]); assert.equal(c.status, "active"); assert.equal(c.last_error_code, "quota");
    const u = await db().get("SELECT status, model_key FROM ai_usage_records WHERE user_id=$1", [m.id]); assert.notEqual(u.status, "ok");
    assert.equal((await m.req("GET", "/api/ai/background")).used, 0);
  }
});
test("C7 · daily limit (10 successful per day) → image_limit; one generation at a time per member", async () => {
  const m = await member(); await link(m, "xai");
  const cid = (await db().get("SELECT id FROM ai_provider_connections WHERE user_id=$1", [m.id])).id;
  for (let i = 0; i < 10; i++) await core().usage.record(m.id, { connectionId: cid, providerId: "xai", model: "grok-imagine-image-2.0", feature: "background" });
  const r = await gen(m, "تجريدي ناعم"); assert.equal(r.status, 429); assert.equal(r.code, "image_limit"); assert.equal(r.limit, 10); assert.equal(calls.length, 0);
  const m2 = await member(); await link(m2, "xai"); mode = "slow";
  const [a, b] = await Promise.all([gen(m2, "تجريدي ناعم"), new Promise((res) => setTimeout(res, 60)).then(() => gen(m2, "تجريدي ناعم"))]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]); assert.equal((a.status === 409 ? a : b).code, "image_busy");
});
test("C8 · the burst limit applies (ai_background)", async () => {
  const m = await member(); await link(m, "openai");
  let last; for (let i = 0; i < 7; i++) last = await gen(m, "ab"); // refused prompts still count toward the burst limit
  assert.equal(last.status, 429); assert.equal(last.code, "rate_limited");
});

/* ---------------- D · prefs ---------------- */
test("D1 · prefs accept bg/chatBg «custom» with the member's OWN image; refuse another member's, an external url, a made-up file", async () => {
  const a = await member(); await link(a, "openai"); const b = await member(); await link(b, "gemini");
  const ra = await gen(a, "مجرة بنفسجية وذهبية"), rb = await gen(b, "صحراء ونجوم"); assert.equal(ra.status, 200); assert.equal(rb.status, 200);
  const ok = await a.req("PUT", "/api/prefs", { ns: "ui", values: { bg: "custom", bgCustom: ra.url, chatBg: "custom", chatBgCustom: ra.url } });
  assert.equal(ok.status, 200, ok.error); assert.equal(ok.prefs.ui.bgCustom, ra.url); assert.equal(ok.prefs.ui.bg, "custom");
  const bad = async (v) => { const r = await a.req("PUT", "/api/prefs", { ns: "ui", values: { bgCustom: v } }); return [r.status, r.code]; };
  assert.deepEqual(await bad(rb.url), [400, "bad_pref"], "another member's image");
  assert.deepEqual(await bad("https://evil.example/x.webp"), [400, "bad_pref"], "external url");
  assert.deepEqual(await bad(`https://evil.example/pf-${a.id}-aibg-0123456789ab.webp`), [400, "bad_pref"], "external host with the right name");
  assert.deepEqual(await bad(`/media/pf-${a.id}-aibg-0123456789ab.webp`), [400, "bad_pref"], "a file that does not exist");
  assert.deepEqual(await bad(`/media/pf-${a.id}-avatar-0123456789-200.webp`), [400, "bad_pref"], "not an AI background");
  assert.deepEqual(await bad(`url(x);}body{color:red`), [400, "bad_pref"], "css injection");
  const clear = await a.req("PUT", "/api/prefs", { ns: "ui", values: { bgCustom: "" } }); assert.equal(clear.status, 200);
  assert.equal(PL.checkUi("bg", "custom"), null); assert.equal(PL.checkUi("chatBg", "custom"), null);
  assert.equal(PL.checkUi("bgCustom", "/media/pf-u_demo_tester-aibg-0123456789ab.webp"), null, "seeded ids with underscores keep the shape");
  assert.equal(PL.checkUi("bgCustom", "javascript:alert(1)//pf-u_x-aibg-0123456789ab.webp"), "خلفية غير صالحة");
});
test("D2 · namespace «aibg» is reserved (only the server writes the recent list); the list is capped and old files swept, the applied one kept", async () => {
  const m = await member(); await link(m, "openai");
  const w = await m.req("PUT", "/api/prefs", { ns: "aibg", values: { recent: [{ key: "x" }] } }); assert.equal(w.status, 400); assert.equal(w.code, "reserved_namespace");
  const first = await gen(m, "صورة رقم 1"); assert.equal(first.status, 200);
  assert.equal((await m.req("PUT", "/api/prefs", { ns: "ui", values: { bg: "custom", bgCustom: first.url } })).status, 200);
  let last; for (let i = 2; i <= 8; i++) { H.app.ctx.rl.w.clear(); last = await gen(m, "صورة رقم " + i); assert.equal(last.status, 200, last.error); }
  assert.equal(last.recent.length, 6); assert.ok(!last.recent.some((x) => x.url === first.url), "the oldest left the list");
  const files = (await st().list(`pf-${m.id}-aibg-`)).map((f) => "/media/" + f.key).sort();
  assert.deepEqual(files, [...last.recent.map((x) => x.url), first.url].sort(), "dropped files deleted; the applied background kept");
  const s = await m.req("GET", "/api/ai/background"); assert.equal(s.used, 8); assert.equal(s.recent.length, 6);
});

/* ---------------- E · privacy ---------------- */
test("E · the key, the description and the image never appear in any log line", async () => {
  const L = require("../lib/log").log, seen = [], orig = {};
  const tap = (o, k) => { orig[k + (o === console ? "c" : "l")] = o[k]; o[k] = (...a) => { seen.push(a.map((x) => { try { return typeof x === "string" ? x : JSON.stringify(x); } catch { return String(x); } }).join(" ")); }; };
  for (const k of ["log", "info", "warn", "error", "debug"]) { if (typeof console[k] === "function") tap(console, k); if (L && typeof L[k] === "function") tap(L, k); }
  try {
    const m = await member(); await link(m, "openai");
    await gen(m, "وصف-سري-7741 للخلفية"); mode = "badkey"; await gen(m, "وصف-سري-7741 للخلفية"); mode = "junk"; await gen(m, "وصف-سري-7741 للخلفية");
  } finally { for (const k of ["log", "info", "warn", "error", "debug"]) { if (orig[k + "c"]) console[k] = orig[k + "c"]; if (orig[k + "l"]) L[k] = orig[k + "l"]; } }
  const all = seen.join("\n");
  assert.ok(!all.includes(K.openai), "no key"); assert.ok(!all.includes("7741"), "no description"); assert.ok(!all.includes(PNG64.slice(40, 90)), "no image data");
});
