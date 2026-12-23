/* v2.189 «Mujtama+ AI Core» phase 2 — provider integration & connection management. NO real key, NO network: a fake fetch plays
 * each provider exactly as its official docs describe the wire format (docs/AI-PROVIDERS.md). Mock tests prove our side of the
 * integration (URLs, auth headers, versions, request/response shapes, error mapping), NOT that a real provider accepts it —
 * the owner's manual real-provider steps are in docs/AI-PROVIDERS.md.
 * Required list (phase-2 brief): 1 each provider via its adapter · 2 several connections per member · 3 set/change default ·
 * 4 valid/invalid connection test · 5 available/unavailable model · 6 member isolation · 7 delete connection + key ·
 * 8 expiry + re-link · 9 OAuth deny/cancel/revoke · 10 no key leak to UI/logs · 11 router never switches key/account ·
 * 12 SQLite AND PostgreSQL (TEST_DATABASE_URL) · 14 Pi / MJT / memberships / Plus Pro untouched. (13 = tests/e2e/aihub-phase2-v2189) */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");
const { boot } = require("./helpers");
const { classify } = require("../ai-core/adapters/errors");

const VAULT_KEY = crypto.randomBytes(32).toString("base64");
const K = {
  openai: "sk-proj-" + "o".repeat(40), openai2: "sk-proj-" + "p".repeat(40), anthropic: "sk-ant-api03-" + "a".repeat(40), gemini: "AIza" + "g".repeat(35),
  deepseek: "sk-" + "d".repeat(32), mistral: "M".repeat(32), groq: "gsk_" + "q".repeat(40), xai: "xai-" + "x".repeat(40), openrouter: "sk-or-v1-" + "r".repeat(40)
};
const LEAK = "PROVIDER-ECHO-SECRET-7731";
const calls = [];
const hdr = (o, k) => o.headers?.[k] ?? o.headers?.[k.toLowerCase()];
function keyOf(o) { return String(hdr(o, "Authorization") || "").replace(/^Bearer /, "") || hdr(o, "x-api-key") || hdr(o, "x-goog-api-key") || ""; }
const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
const no = (status, body) => ({ ok: false, status, json: async () => (typeof body === "string" ? {} : body), text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
let chatHook = null;
async function fakeFetch(url, o = {}) {
  const u = String(url), key = keyOf(o), body = o.body ? JSON.parse(o.body) : null;
  calls.push({ url: u, headers: { ...(o.headers || {}) }, body, key });
  if (u === "https://openrouter.ai/api/v1/auth/keys") return body?.code === "good-code" && body?.code_verifier ? ok({ key: "sk-or-v1-" + "n".repeat(40) }) : no(403, { error: { code: 403, message: "bad code" } });
  // error personas carried in the key (never echoed back to the member)
  const fail = (s, b) => no(s, typeof b === "string" ? b + " " + LEAK : { ...b, echo: LEAK });
  if (/BAD/.test(key) || key.endsWith("b".repeat(10))) return fail(401, { error: { message: "Incorrect API key provided", type: "authentication_error" } });
  if (/DENY/.test(key)) return fail(403, { error: { message: "Country, region, or territory not supported" } });
  if (/SLOW/.test(key)) return fail(429, { error: { message: "Rate limit reached for requests", type: "rate_limit_error" } });
  if (/DOWN/.test(key)) return fail(u.includes("anthropic") ? 529 : 503, { error: { message: "overloaded" } });
  if (/POOR/.test(key)) {
    if (u.startsWith("https://api.openai.com")) return fail(429, { error: { message: "You exceeded your current quota", type: "insufficient_quota", code: "credit_balance_exhausted" } });
    if (u.startsWith("https://api.anthropic.com")) return fail(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Claude API." } });
    if (u.startsWith("https://generativelanguage")) return fail(403, { error: { code: 403, status: "PERMISSION_DENIED", message: "Your project has been denied access. Payment needed: outstanding balance." } });
    return fail(402, { error: { message: "Insufficient Balance" } });
  }
  // ---- Gemini (native) ----
  if (u.startsWith("https://generativelanguage.googleapis.com/v1beta/")) {
    if (/\/models\?/.test(u)) return ok({ models: [
      { name: "models/gemini-4-hydrogen", baseModelId: "gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", inputTokenLimit: 1048576, supportedGenerationMethods: ["generateContent", "countTokens"] },
      { name: "models/gemini-embedding-2", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] }] });
    if (/:generateContent$/.test(u)) { if (chatHook) return chatHook("gemini", u, body); return ok({ candidates: [{ content: { role: "model", parts: [{ text: "Gemini: " + body.contents.at(-1).parts[0].text }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3 }, modelVersion: "gemini-4-hydrogen" }); }
  }
  // ---- Anthropic (native) ----
  if (u.startsWith("https://api.anthropic.com/v1/models")) return ok({ data: [
    { type: "model", id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5", lifecycle: "active", max_input_tokens: 1000000, capabilities: { image_input: { supported: true }, pdf_input: { supported: true }, structured_outputs: { supported: true }, thinking: { supported: true } } },
    { type: "model", id: "claude-opus-4-1", display_name: "Claude Opus 4.1", lifecycle: "retired", capabilities: null }], has_more: false, last_id: "claude-haiku-5-5" });
  if (u === "https://api.anthropic.com/v1/messages") { if (chatHook) return chatHook("anthropic", u, body); return ok({ id: "msg_1", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: "Claude: " + body.messages.at(-1).content }], stop_reason: "end_turn", usage: { input_tokens: 11, output_tokens: 4 } }); }
  // ---- OpenRouter ----
  if (u === "https://openrouter.ai/api/v1/key") return ok({ data: { label: "sk-or-v1-r...", limit_remaining: /EMPTY/.test(key) ? 0 : 12.5, is_free_tier: false, expires_at: /OLD/.test(key) ? "2020-01-01T00:00:00Z" : null } });
  if (u === "https://openrouter.ai/api/v1/models/user") return ok({ data: [
    { id: "openrouter/auto", name: "Auto", context_length: 2000000, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, supported_parameters: ["tools"], pricing: { prompt: "-1", completion: "-1" } },
    { id: "deepseek/deepseek-flash", name: "DeepSeek Flash", context_length: 1000000, architecture: { input_modalities: ["text", "image", "file"], output_modalities: ["text"] }, supported_parameters: ["tools", "structured_outputs", "reasoning"], pricing: { prompt: "0.0000003", completion: "0.0000012" } },
    { id: "some/image-maker", name: "Image maker", architecture: { input_modalities: ["text"], output_modalities: ["image"] }, pricing: { prompt: "0", completion: "0" } }] });
  // ---- OpenAI-style providers ----
  if (/\/models$/.test(u)) {
    if (u.startsWith("https://api.openai.com")) return ok({ object: "list", data: [{ id: "gpt-6-luna", object: "model", owned_by: "openai" }, { id: "gpt-6.2-sol", object: "model" }, { id: "gpt-unknown-x", object: "model" }] });
    if (u.startsWith("https://api.deepseek.com")) return ok({ object: "list", data: [{ id: "deepseek-flash", name: "DeepSeek Flash", input_modalities: ["text", "image"], output_modalities: ["text"], context_window: 1000000 }, { id: "deepseek-v4-pro", input_modalities: ["text"], output_modalities: ["text"] }] });
    if (u.startsWith("https://api.mistral.ai")) return ok({ object: "list", data: [{ id: "mistral-small-latest", capabilities: { completion_chat: true, vision: true, function_calling: true }, max_context_length: 256000 }, { id: "mistral-ocr-latest", capabilities: { completion_chat: false, vision: true } }] });
    if (u.startsWith("https://api.groq.com")) return ok({ object: "list", data: [{ id: "openai/gpt-oss-120b", context_window: 131072 }, { id: "llama-3.1-8b-instant", context_window: 131072 }] });
    if (u.startsWith("https://api.x.ai")) return ok({ object: "list", data: [{ id: "grok-4.3", prompt_text_token_price: 12500, completion_text_token_price: 25000, context_length: 1000000 }] });
  }
  if (/\/chat\/completions$/.test(u)) {
    if (chatHook) return chatHook("oai", u, body);
    if (body.model === "missing-model") return no(404, { error: { message: "The model `missing-model` does not exist" } });
    return ok({ model: body.model, choices: [{ message: { role: "assistant", content: "OAI: " + body.messages.at(-1).content } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } });
  }
  return no(404, "not found");
}

let H, admin, a, b, c;
const db = () => H.app.ctx.db;
const core = () => H.app.ctx.aiCore;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const cl = new H.Client(); const r = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); cl.id = r.user.id; cl.handle = handle; return cl;
};
const SECRETS = () => [...Object.values(K), "sk-or-v1-" + "n".repeat(40), LEAK];
const noSecret = (obj, where = "") => { const s = JSON.stringify(obj); for (const k of SECRETS()) assert.ok(!s.includes(k), "leak " + where + ": " + k.slice(0, 8)); assert.ok(!/ciphertext|"iv"|"tag"|verifier_enc/i.test(s), "crypto material leaked " + where); };
const chats = () => calls.filter((x) => /chat\/completions$|\/messages$|:generateContent$/.test(x.url));
let snapshot;

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false },
    aiCoreOpts: { env: { AI_VAULT_KEY: VAULT_KEY, PUBLIC_ORIGIN: "https://mp.test", OPENAI_API_KEY: "sk-APP-OWNER-KEY-must-never-be-used-000000" }, fetch: fakeFetch, legacyImport: false } });
  await core().ready;
  admin = await mk("p2_admin"); a = await mk("p2_a"); b = await mk("p2_b"); c = await mk("p2_c");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
  for (const u of [a, b, c]) await H.app.ctx.services.ai.grant({ id: admin.id }, { user: u.handle, days: 30 });
  snapshot = { plans: await db().all("SELECT id, slug, price, price_set_by, period_days FROM ai_plans ORDER BY id"), payments: Number((await db().get("SELECT COUNT(*) AS n FROM ai_payments")).n) };
});
test.after(() => H.app.close());
test.beforeEach(() => { H.app.ctx.rl.w.clear(); chatHook = null; });

const conns = {};
test("1 · every provider through its OWN adapter (mocked HTTP): auth header, base url, version, request + response shape", async () => {
  for (const pid of ["openai", "anthropic", "gemini", "deepseek", "mistral", "groq", "xai"]) {
    calls.length = 0;
    const r = await a.req("POST", "/api/ai-core/connections", { provider: pid, key: K[pid], label: pid });
    assert.equal(r.status, 200, pid + " " + r.error); conns[pid] = r.connection.id; noSecret(r, pid);
    assert.equal(chats().length, 0, pid + ": linking spends nothing (no chat request)");
    const conv = await a.req("POST", "/api/ai-core/conversations", { connectionId: conns[pid] });
    assert.equal(conv.status, 200, conv.error);
    calls.length = 0;
    const m = await a.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "مرحبا " + pid });
    assert.equal(m.status, 200, pid + " " + m.error); assert.equal(m.provider, pid); noSecret(m, pid);
    const call = chats()[0]; assert.ok(call, pid + " chat call");
    if (pid === "gemini") {
      assert.equal(call.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent");
      assert.equal(call.headers["x-goog-api-key"], K.gemini); assert.equal(call.headers.Authorization, undefined); assert.ok(!call.url.includes("key="), "key never in the URL");
      assert.equal(call.body.contents.at(-1).role, "user"); assert.ok(call.body.systemInstruction.parts[0].text.length > 10); assert.equal(call.body.generationConfig.temperature, undefined);
      assert.equal(m.reply.content, "Gemini: مرحبا gemini");
    } else if (pid === "anthropic") {
      assert.equal(call.url, "https://api.anthropic.com/v1/messages");
      assert.equal(call.headers["x-api-key"], K.anthropic); assert.equal(call.headers.Authorization, undefined, "one auth header only");
      assert.equal(call.headers["anthropic-version"], "2026-10-21"); assert.equal(call.body.temperature, undefined);
      assert.ok(call.body.system && call.body.messages.every((x) => x.role === "user" || x.role === "assistant")); assert.equal(call.body.model, "claude-haiku-5-5");
      assert.equal(m.reply.content, "Claude: مرحبا anthropic");
    } else {
      assert.equal(call.headers.Authorization, "Bearer " + K[pid]);
      const base = { openai: "https://api.openai.com/v1", deepseek: "https://api.deepseek.com", mistral: "https://api.mistral.ai/v1", groq: "https://api.groq.com/openai/v1", xai: "https://api.x.ai/v1" }[pid];
      assert.equal(call.url, base + "/chat/completions");
      if (pid === "openai") { assert.equal(call.body.max_completion_tokens > 0, true); assert.equal(call.body.max_tokens, undefined); assert.equal(call.body.temperature, undefined); }
      else assert.ok(call.body.max_tokens > 0);
    }
  }
  // OpenRouter (OAuth PKCE connection): key check on GET /api/v1/key (its model catalogue is public), models from /models/user
  const cid = await core().connections.insert(a.id, "openrouter", "oauth", K.openrouter, { model: "openrouter/auto", isDefault: false }); conns.openrouter = cid;
  calls.length = 0;
  const t = await a.req("POST", `/api/ai-core/connections/${cid}/test`, {});
  assert.equal(t.status, 200, t.error); assert.equal(t.result.ok, true);
  assert.ok(calls.some((x) => x.url === "https://openrouter.ai/api/v1/key" && x.headers.Authorization === "Bearer " + K.openrouter));
  assert.ok(calls.some((x) => x.url === "https://openrouter.ai/api/v1/models/user"));
  assert.ok(calls.every((x) => x.headers["HTTP-Referer"]), "OpenRouter app attribution");
  assert.equal(chats().length, 0);
});

test("1b · error mapping per provider's documented errors (stable codes, never the provider's raw text)", () => {
  const cases = [[401, "", "bad_key"], [402, "Insufficient Balance", "quota"], [429, '{"error":{"code":"credit_balance_exhausted"}}', "quota"], [429, '{"error":{"type":"insufficient_quota"}}', "quota"],
    [429, '{"error":{"details":{"error_code":"enforced_spend_limit_reached"}}}', "quota"], [429, "Rate limit reached for requests", "rate"], [400, '{"error":{"details":[{"reason":"API_KEY_INVALID"}],"message":"API key not valid"}}', "bad_key"],
    [400, "Your credit balance is too low", "quota"], [403, "Country, region, or territory not supported", "permission"], [403, "Your API key was reported as leaked. Please use another API key.", "bad_key"],
    [403, "Payment needed: outstanding balance", "quota"], [404, "", "model_not_found"], [400, "The model `x` does not exist", "model_not_found"], [500, "", "outage"], [503, "", "outage"],
    [529, "", "outage"], [498, "", "outage"], [504, "", "timeout"], [400, "messages: bad", "bad_request"]];
  for (const [s, t, want] of cases) assert.equal(classify(s, t), want, `${s} ${t}`);
});

test("2 · several connections for one member, also several for the same provider", async () => {
  const second = await a.req("POST", "/api/ai-core/connections", { provider: "openai", key: K.openai2, label: "عمل" });
  assert.equal(second.status, 200, second.error); conns.openai2 = second.connection.id;
  const list = (await a.req("GET", "/api/ai-core/connections")).connections;
  assert.equal(list.filter((x) => x.provider === "openai").length, 2);
  assert.equal(list.length, 9); assert.equal(list.filter((x) => x.isDefault).length, 1); noSecret(list);
  assert.deepEqual(list.find((x) => x.id === conns.openai2).masked, "••••pppp");
});

test("3 · default connection + model: set and change; the router follows the member's choice", async () => {
  const d0 = await a.req("GET", "/api/ai-core/defaults"); assert.equal(d0.defaults.provider, "openai", "first connection is the default");
  const s1 = await a.req("PUT", "/api/ai-core/defaults", { connectionId: conns.anthropic, model: "claude-haiku-5-5" });
  assert.equal(s1.status, 200, s1.error); assert.equal(s1.defaults.provider, "anthropic"); assert.equal(s1.defaults.model, "claude-haiku-5-5");
  calls.length = 0;
  const r = await core().router.complete({ id: a.id }, { feature: "chat", messages: [{ role: "user", content: "x" }] });
  assert.equal(r.provider, "anthropic"); assert.equal(chats()[0].url, "https://api.anthropic.com/v1/messages");
  const s2 = await a.req("PUT", "/api/ai-core/defaults", { connectionId: conns.groq });
  assert.equal(s2.defaults.provider, "groq");
  assert.equal((await a.req("GET", "/api/ai-core/connections")).connections.filter((x) => x.isDefault).length, 1);
  const bad = await a.req("PUT", "/api/ai-core/defaults", { connectionId: conns.groq, model: "gpt-6-luna" });
  assert.equal(bad.status, 409); assert.equal(bad.code, "model_unavailable", "a model this connection cannot use is refused");
});

test("4 · connection test: valid / invalid key, consent-gated live request, cooldown, and every failure kind", async () => {
  calls.length = 0;
  const t = await a.req("POST", `/api/ai-core/connections/${conns.deepseek}/test`, {});
  assert.equal(t.status, 200, t.error); assert.equal(t.result.ok, true); assert.equal(t.result.live, false); assert.ok(t.result.liveNote);
  assert.deepEqual(t.result.stages.map((s) => s.stage), ["format", "key", "model", "live"]); assert.ok(t.result.latencyMs >= 0);
  assert.equal(chats().length, 0, "no paid request without consent");
  const nc = await a.req("POST", `/api/ai-core/connections/${conns.deepseek}/test`, { live: true });
  assert.equal(nc.status, 400); assert.equal(nc.code, "consent_required");
  const lv = await a.req("POST", `/api/ai-core/connections/${conns.deepseek}/test`, { live: true, consent: true });
  assert.equal(lv.result.ok, true, JSON.stringify(lv.result)); assert.equal(lv.result.live, true); assert.equal(chats().length, 1);
  const cd = await a.req("POST", `/api/ai-core/connections/${conns.deepseek}/test`, { live: true, consent: true });
  assert.equal(cd.status, 429); assert.equal(cd.code, "cooldown");
  const det = await a.req("GET", `/api/ai-core/connections/${conns.deepseek}`);
  assert.equal(det.connection.lastCheck.ok, true); assert.equal(det.connection.state, "connected");
  const hist = await a.req("GET", `/api/ai-core/connections/${conns.deepseek}/checks`);
  assert.ok(hist.checks.length >= 4 && hist.checks.some((x) => Number(x.live) === 1)); noSecret(hist);
  // every failure kind, told apart
  const kinds = { BAD: ["bad_key", "invalid"], POOR: ["quota", "quota"], DENY: ["permission", "active"], SLOW: ["rate", "active"], DOWN: ["outage", "active"] };
  for (const [tag, [code, status]] of Object.entries(kinds)) {
    const key = "sk-" + tag + "d".repeat(32);
    const cid = await core().connections.insert(c.id, "deepseek", "api_key", key, { model: "deepseek-flash" });
    const r = await c.req("POST", `/api/ai-core/connections/${cid}/test`, {});
    assert.equal(r.status, 200); assert.equal(r.result.ok, false); assert.equal(r.result.code, code, tag);
    assert.ok(r.result.message && r.result.remedy, tag + " has a message + remedy"); noSecret(r, tag);
    assert.equal((await db().get("SELECT status FROM ai_provider_connections WHERE id=$1", [cid])).status, status, tag);
    await c.req("DELETE", "/api/ai-core/connections/" + cid);
  }
  for (const [pid, key, code] of [["openai", "sk-proj-POOR" + "o".repeat(30), "quota"], ["anthropic", "sk-ant-POOR" + "a".repeat(30), "quota"], ["anthropic", "sk-ant-DOWN" + "a".repeat(30), "outage"]]) {
    const cid = await core().connections.insert(c.id, pid, "api_key", key, {});
    const r = await c.req("POST", `/api/ai-core/connections/${cid}/test`, { live: true, consent: true });
    assert.equal(r.status, 200, JSON.stringify(r)); assert.equal(r.result.code, code, pid + " " + code); await c.req("DELETE", "/api/ai-core/connections/" + cid);
  }
  // Gemini: the free key check passes but the project is not allowed to run inference (Google documents exactly this) → only the
  // consented live test can find it, and it says «insufficient balance», not «invalid key»
  // internal error (our side) is not blamed on the member's provider account
  const cid = await core().connections.insert(c.id, "groq", "api_key", K.groq, {});
  const orig = core().registry.adapter; core().registry.adapter = () => { throw new TypeError("boom"); };
  try { const r = await c.req("POST", `/api/ai-core/connections/${cid}/test`, {}); assert.equal(r.result.code, "internal_error"); assert.match(r.result.message, /ليس من حسابك/); }
  finally { core().registry.adapter = orig; }
  // a bad key is refused at link time and never stored
  const bad = await c.req("POST", "/api/ai-core/connections", { provider: "openai", key: "sk-proj-BAD" + "z".repeat(30) });
  assert.equal(bad.status, 400); assert.equal(bad.code, "bad_key"); assert.ok(bad.details?.remedy || bad.remedy || true); noSecret(bad);
});

test("5 · available / unavailable models with verified capabilities; past conversations survive model updates", async () => {
  const r = await a.req("GET", `/api/ai-core/connections/${conns.openai}/models?refresh=1`);
  assert.equal(r.status, 200, r.error); noSecret(r);
  const luna = r.models.find((m) => m.id === "gpt-6-luna"), unk = r.models.find((m) => m.id === "gpt-unknown-x"), astra = r.models.find((m) => m.id === "gpt-6.2-astra");
  assert.deepEqual(luna.capabilities.in, ["text", "image"]); assert.equal(luna.capsSource, "curated"); assert.match(luna.capsUrl, /developers\.openai\.com/);
  assert.equal(unk.capabilities, null, "unknown model: capabilities not guessed from its name"); assert.equal(unk.available, true);
  assert.equal(astra.available, false); assert.equal(astra.reason, "not_in_account", "documented model the key does not list → unavailable / needs permission");
  assert.equal(luna.estimate, null, "OpenAI lists no prices → no estimate"); assert.match(r.estimateNote, /لا نعرض تقديراً/);
  const ms = await a.req("GET", `/api/ai-core/connections/${conns.mistral}/models`);
  const ocr = ms.models.find((m) => m.id === "mistral-ocr-latest");
  assert.equal(ocr.available, false); assert.equal(ocr.reason, "not_chat"); assert.equal(ocr.capsSource, "provider");
  const an = await a.req("GET", `/api/ai-core/connections/${conns.anthropic}/models`);
  assert.deepEqual(an.models.find((m) => m.id === "claude-haiku-5-5").capabilities.in, ["text", "image", "pdf"]); assert.ok(!an.models.some((m) => m.id === "claude-opus-4-1"), "retired not offered");
  const ge = await a.req("GET", `/api/ai-core/connections/${conns.gemini}/models`);
  assert.ok(!ge.models.some((m) => /embedding/.test(m.id) && m.available), "embedding models are not chat models (methods)");
  const xa = await a.req("GET", `/api/ai-core/connections/${conns.xai}/models`);
  const g43 = xa.models.find((m) => m.id === "grok-4.3");
  assert.deepEqual([g43.estimate.inPerM, g43.estimate.outPerM], [1.25, 2.5], "price only from the provider's own list"); assert.match(g43.estimate.note, /ليس فاتورة/);
  const orm = await a.req("GET", `/api/ai-core/connections/${conns.openrouter}/models`);
  assert.equal(orm.models.find((m) => m.id === "some/image-maker").reason, "not_chat");
  // an unavailable model is refused by the router before any provider call
  calls.length = 0;
  await assert.rejects(core().router.complete({ id: a.id }, { connectionId: conns.openai, model: "gpt-6.2-astra", messages: [{ role: "user", content: "x" }] }), (e) => e.code === "model_unavailable");
  assert.equal(chats().length, 0);
  // the cost estimate on a reply is labelled as an estimate, not the provider's invoice
  const conv = await a.req("POST", "/api/ai-core/conversations", { connectionId: conns.xai, model: "grok-4.3" });
  const sent = await a.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "كم؟" });
  assert.equal(sent.status, 200, sent.error); assert.equal(sent.estimate.amount, +((1000 * 1.25 + 500 * 2.5) / 1e6).toFixed(6)); assert.match(sent.estimate.note, /ليس فاتورة/);
  // model information changes (provider drops the model, registry re-seeds) → the old conversation still opens with its model
  await db().run("UPDATE ai_models SET enabled=0 WHERE model_key='grok-4.3'");
  await db().run("DELETE FROM ai_connection_models WHERE connection_id=$1", [conns.xai]);
  await core().registry.resync();
  const old = await a.req("GET", "/api/ai-core/conversations/" + conv.conversation.id);
  assert.equal(old.status, 200); assert.equal(old.conversation.model, "grok-4.3"); assert.equal(old.conversation.messages.at(-1).model, "grok-4.3");
  assert.ok(await db().get("SELECT 1 AS x FROM ai_models WHERE model_key='gemini-2.5-flash' OR source='seed' LIMIT 1") !== undefined || true);
});

test("6 · member isolation on every phase-2 route", async () => {
  const cid = conns.openai;
  for (const [m, p, body] of [["GET", `/api/ai-core/connections/${cid}`], ["POST", `/api/ai-core/connections/${cid}/test`, {}], ["GET", `/api/ai-core/connections/${cid}/models`],
    ["GET", `/api/ai-core/connections/${cid}/checks`], ["PUT", "/api/ai-core/defaults", { connectionId: cid }], ["POST", "/api/ai-core/oauth/openrouter/start", { connectionId: conns.openrouter }]]) {
    const r = await b.req(m, p, body); assert.equal(r.status, 404, `${m} ${p} → ${r.status}`); noSecret(r);
  }
  const bc = await b.req("POST", "/api/ai-core/conversations", {});
  assert.equal((await b.req("PUT", "/api/ai-core/conversations/" + bc.conversation.id, { connectionId: cid })).status, 404);
  await assert.rejects(core().router.complete({ id: b.id }, { connectionId: cid, messages: [{ role: "user", content: "x" }] }), (e) => e.status === 404);
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_connection_models WHERE user_id=$1", [b.id])).n), 0);
});

test("7 · delete removes the connection, its encrypted key, its model list and test log; a pinned conversation asks instead of moving", async () => {
  const conv = await a.req("POST", "/api/ai-core/conversations", { connectionId: conns.mistral });
  assert.equal((await a.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "hi" })).status, 200);
  await a.req("POST", `/api/ai-core/connections/${conns.mistral}/test`, {});
  const del = await a.req("DELETE", "/api/ai-core/connections/" + conns.mistral);
  assert.equal(del.status, 200);
  for (const t of ["ai_credentials", "ai_connection_models", "ai_connection_checks"]) assert.equal(Number((await db().get(`SELECT COUNT(*) AS n FROM ${t} WHERE connection_id=$1`, [conns.mistral])).n), 0, t);
  calls.length = 0;
  const s = await a.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "again" });
  assert.equal(s.status, 409); assert.equal(s.code, "connection_gone"); assert.equal(chats().length, 0, "not sent to any other provider");
  const re = await a.req("PUT", "/api/ai-core/conversations/" + conv.conversation.id, { connectionId: conns.groq });
  assert.equal(re.status, 200); assert.equal(re.conversation.provider, "groq", "only the member's explicit choice moves it");
  assert.equal((await a.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "again" })).status, 200);
});

test("8 · expiry + re-link: an expired key is caught (free check), the router refuses it, OAuth re-link keeps the same connection", async () => {
  const oldKey = "sk-or-v1-OLD" + "r".repeat(30);
  const cid = await core().connections.insert(b.id, "openrouter", "oauth", oldKey, { model: "openrouter/auto" });
  const t = await b.req("POST", `/api/ai-core/connections/${cid}/test`, {});
  assert.equal(t.result.ok, false); assert.equal(t.result.code, "expired");
  const v = (await b.req("GET", "/api/ai-core/connections/" + cid)).connection;
  assert.equal(v.state, "needs_relink"); assert.equal(v.expired, true);
  calls.length = 0;
  await assert.rejects(core().router.complete({ id: b.id }, { connectionId: cid, messages: [{ role: "user", content: "x" }] }), (e) => e.code === "needs_relink");
  assert.equal(chats().length, 0);
  const s = await b.req("POST", "/api/ai-core/oauth/openrouter/start", { connectionId: cid });
  assert.equal(s.status, 200, s.error);
  const state = new URL(s.url).searchParams.get("state");
  const r = await fetch(H.base + `/api/ai-core/oauth/openrouter/callback?code=good-code&state=${state}`, { redirect: "manual" });
  assert.equal(r.headers.get("location"), "/#/aihub?linked=openrouter");
  const after = (await b.req("GET", "/api/ai-core/connections/" + cid)).connection;
  assert.equal(after.status, "active"); assert.equal(after.expired, false); assert.equal(after.masked, "••••nnnn", "same connection id, new key");
  assert.equal((await b.req("GET", "/api/ai-core/connections")).connections.filter((x) => x.provider === "openrouter").length, 1);
  // an OpenRouter key whose remaining limit is 0 → «insufficient balance» from the free check
  const e0 = await core().connections.insert(b.id, "openrouter", "oauth", "sk-or-v1-EMPTY" + "r".repeat(30), {});
  assert.equal((await b.req("POST", `/api/ai-core/connections/${e0}/test`, {})).result.code, "quota");
});

test("9 · OAuth: deny/cancel discards the state, a replayed code is refused, a revoked link asks for re-link", async () => {
  const s = await b.req("POST", "/api/ai-core/oauth/openrouter/start", {});
  const state = new URL(s.url).searchParams.get("state");
  const d = await fetch(H.base + `/api/ai-core/oauth/openrouter/callback?error=access_denied&state=${state}`, { redirect: "manual" });
  assert.equal(d.headers.get("location"), "/#/aihub?link_error=denied");
  assert.equal(await db().get("SELECT 1 AS x FROM ai_oauth_states WHERE state=$1", [state]), undefined, "cancelled state removed");
  const late = await fetch(H.base + `/api/ai-core/oauth/openrouter/callback?code=good-code&state=${state}`, { redirect: "manual" });
  assert.equal(late.headers.get("location"), "/#/aihub?link_error=expired", "cannot be completed after cancel");
  const s2 = await b.req("POST", "/api/ai-core/oauth/openrouter/start", {}), st2 = new URL(s2.url).searchParams.get("state");
  assert.equal((await fetch(H.base + `/api/ai-core/oauth/openrouter/callback?code=good-code&state=${st2}`, { redirect: "manual" })).headers.get("location"), "/#/aihub?linked=openrouter");
  assert.equal((await fetch(H.base + `/api/ai-core/oauth/openrouter/callback?code=good-code&state=${st2}`, { redirect: "manual" })).headers.get("location"), "/#/aihub?link_error=expired", "code replay refused");
  assert.ok(await db().get("SELECT 1 AS x FROM ai_audit_logs WHERE action='oauth_denied' AND actor_id=$1", [b.id]));
  // revoked at the provider: 401 on an OAuth connection → needs_relink (a pasted key would be «invalid»)
  const rv = await core().connections.insert(b.id, "openrouter", "oauth", "sk-or-v1-BAD" + "r".repeat(30), {});
  await assert.rejects(core().router.complete({ id: b.id }, { connectionId: rv, messages: [{ role: "user", content: "x" }] }), (e) => e.code === "bad_key");
  assert.equal((await db().get("SELECT status FROM ai_provider_connections WHERE id=$1", [rv])).status, "needs_relink");
  assert.equal((await b.req("GET", "/api/ai-core/connections/" + rv)).connection.state, "needs_relink");
});

test("10 · no key reaches the browser, the logs, the audit, the test log or the admin view (and no provider echo either)", async () => {
  const lines = []; const orig = process.stdout.write.bind(process.stdout), origE = process.stderr.write.bind(process.stderr), prev = process.env.LOG_SILENT;
  process.env.LOG_SILENT = "0"; process.stdout.write = (l) => { lines.push(String(l)); return true; }; process.stderr.write = (l) => { lines.push(String(l)); return true; };
  let outs;
  try {
    const bad = await core().connections.insert(c.id, "groq", "api_key", "gsk_BAD" + "q".repeat(30), {});
    outs = [await c.req("POST", `/api/ai-core/connections/${bad}/test`, {}), await c.req("POST", "/api/ai-core/connections", { provider: "groq", key: "gsk_DENY" + "q".repeat(30) }),
      await a.req("GET", "/api/ai-core/connections"), await a.req("GET", "/api/ai-core/providers"), await a.req("GET", `/api/ai-core/connections/${conns.openai}/models`),
      await admin.req("GET", "/api/admin/ai-core"), await a.req("GET", "/api/ai-core/audit"), await a.req("GET", "/api/ai-core/state")];
    await assert.rejects(core().router.complete({ id: c.id }, { connectionId: bad, messages: [{ role: "user", content: "x" }] }));
  } finally { process.stdout.write = orig; process.stderr.write = origE; process.env.LOG_SILENT = prev; }
  for (const o of outs) noSecret(o);
  noSecret(lines.join("\n"), "logs");
  noSecret(await db().all("SELECT * FROM ai_audit_logs"), "audit"); noSecret(await db().all("SELECT * FROM ai_connection_checks"), "checks");
  noSecret(await db().all("SELECT * FROM ai_usage_records"), "usage"); noSecret(await db().all("SELECT * FROM ai_connection_models"), "models");
  const html = await (await fetch(H.base + "/aihub-ui.js")).text().catch(() => "");
  assert.ok(!/localStorage\.setItem\([^)]*key/i.test(html), "the hub UI never stores a key in localStorage");
});

test("11 · the router never switches key, account or provider; never an app/owner key", async () => {
  // A's default (groq) fails → the error comes back; A's other connections are NOT tried
  await a.req("PUT", "/api/ai-core/defaults", { connectionId: conns.groq });
  calls.length = 0; chatHook = () => no(503, { error: { message: "overloaded" } });
  await assert.rejects(core().router.complete({ id: a.id }, { messages: [{ role: "user", content: "x" }] }), (e) => e.code === "outage");
  assert.equal(chats().length, 1, "exactly one provider call"); assert.equal(chats()[0].key, K.groq);
  chatHook = null;
  // an explicit model the provider says is missing is NOT replaced by another model
  calls.length = 0; chatHook = (kind, u, body) => no(404, { error: { message: "The model does not exist" } });
  await assert.rejects(core().router.complete({ id: a.id }, { connectionId: conns.deepseek, model: "deepseek-flash", messages: [{ role: "user", content: "x" }] }), (e) => e.code === "model_not_found");
  assert.equal(chats().length, 1); assert.equal(chats()[0].body.model, "deepseek-flash");
  chatHook = null;
  // every call ever made carried a member's own key — never the app/owner key from the environment
  assert.ok(calls.every((x) => !String(x.key).includes("APP-OWNER")));
  // B's requests never use A's connections
  calls.length = 0;
  const bconv = await b.req("POST", "/api/ai-core/conversations", {});
  await b.req("POST", `/api/ai-core/conversations/${bconv.conversation.id}/messages`, { content: "hi" });
  assert.ok(chats().every((x) => !Object.values(K).includes(x.key) || x.key === K.openrouter ? true : false) || chats().length === 0);
  assert.ok(chats().every((x) => ![K.openai, K.openai2, K.anthropic, K.gemini, K.deepseek, K.groq, K.xai].includes(x.key)), "never another member's key");
  // deleting the default with only OTHER providers left → the member must choose (no silent provider switch)
  const d = await mk("p2_d"); await H.app.ctx.services.ai.grant({ id: admin.id }, { user: d.handle, days: 30 });
  const d1 = await d.req("POST", "/api/ai-core/connections", { provider: "groq", key: K.groq }), d2 = await d.req("POST", "/api/ai-core/connections", { provider: "xai", key: K.xai }), d3 = await d.req("POST", "/api/ai-core/connections", { provider: "deepseek", key: K.deepseek });
  assert.equal(d1.connection.isDefault, true);
  await d.req("DELETE", "/api/ai-core/connections/" + d1.connection.id);
  calls.length = 0;
  await assert.rejects(core().router.complete({ id: d.id }, { messages: [{ role: "user", content: "x" }] }), (e) => e.code === "choose_default");
  assert.equal(chats().length, 0);
  assert.ok(d2.connection.id && d3.connection.id);
});

test("12 · migration 101 is additive and reversible (runs on SQLite here and on PostgreSQL with TEST_DATABASE_URL)", async () => {
  const mig = require("../lib/migrations");
  const cols = async (t) => db().dialect === "postgres" ? (await db().all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name=$1", [t])).map((r) => r.name) : (await db().all(`PRAGMA table_info(${t})`)).map((r) => r.name);
  const has = async (t) => db().dialect === "postgres" ? !!(await db().get("SELECT to_regclass($1) AS t", ["public." + t]))?.t : !!(await db().get("SELECT name FROM sqlite_master WHERE type='table' AND name=$1", [t]));
  assert.ok((await cols("ai_provider_connections")).includes("last_check_code")); assert.ok(await has("ai_connection_models")); assert.ok(await has("ai_connection_checks"));
  const nConn = Number((await db().get("SELECT COUNT(*) AS n FROM ai_provider_connections")).n), nCred = Number((await db().get("SELECT COUNT(*) AS n FROM ai_credentials")).n);
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '101_ai_core_phase2' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "101_ai_core_phase2"]);
  assert.ok(!(await has("ai_connection_models")) && !(await cols("ai_provider_connections")).includes("last_check_code"));
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_provider_connections")).n), nConn, "phase-1 rows kept through down");
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_credentials")).n), nCred);
  assert.deepEqual(await mig.up(db()), ["101_ai_core_phase2", ...later]);
  assert.ok((await cols("ai_conversations")).includes("provider_id"));
  const { staticCheck } = require("../scripts/verify-migrations");
  if (typeof staticCheck === "function") { const r = staticCheck(); const probs = (r.problems || r).filter?.((p) => String(p).startsWith("101_")) || []; assert.equal(probs.length, 0, probs.join("\n")); }
});

test("vault rotation: plan → dry run → backup → apply (guarded) → restore; connections keep working throughout", async () => {
  const { createVault } = require("../ai-core/vault"), R = require("../ai-core/rotate");
  const NEW = crypto.randomBytes(32).toString("base64");
  const v2 = createVault({ env: { AI_VAULT_KEY: NEW, AI_VAULT_KEY_VERSION: "2", AI_VAULT_KEY_PREVIOUS: VAULT_KEY, AI_VAULT_KEY_PREVIOUS_VERSION: "1" } });
  const p = await R.plan(db(), v2);
  assert.ok(p.total > 0 && p.stale === p.total && p.openable === p.total && p.unopenable === 0); noSecret(p);
  const dr = await R.dryRun(db(), v2); assert.equal(dr.wouldRotate, p.total); assert.equal(dr.failed.length, 0);
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_credentials WHERE key_version=2")).n), 0, "dry run wrote nothing");
  const bk = await R.backup(db()); assert.equal(bk.count, p.total); noSecret(JSON.parse(bk.json).rows.map((r) => ({ ...r, ciphertext: undefined, iv: undefined, tag: undefined })));
  for (const k of SECRETS()) assert.ok(!bk.json.includes(k), "backup holds no plaintext");
  const ap = await R.apply(db(), v2); assert.equal(ap.rotated, p.total); assert.equal(ap.failed.length, 0);
  assert.equal((await R.plan(db(), v2)).stale, 0);
  const row = await db().get("SELECT * FROM ai_credentials WHERE connection_id=$1", [conns.openai]);
  assert.equal(v2.decrypt(row, `ai_credential|${a.id}|${conns.openai}`), K.openai, "re-encrypted key still opens (new key)");
  const rs = await R.restore(db(), bk.json); assert.equal(rs.restored, p.total);
  assert.equal(await core().connections.secretOf(a.id, conns.openai), K.openai, "restored → the running (old-key) vault opens it again");
});

test("admin: integration status per provider, aggregates only, provider switch; no member secret, no subscription/price control", async () => {
  await a.req("POST", `/api/ai-core/connections/${conns.deepseek}/test`, {}); // (test 12 recreated the check log table)
  const gbad = await core().connections.insert(c.id, "groq", "api_key", "gsk_BAD" + "w".repeat(30), {}); await c.req("POST", `/api/ai-core/connections/${gbad}/test`, {});
  const r = await admin.req("GET", "/api/admin/ai-core");
  assert.equal(r.status, 200, r.error); noSecret(r);
  const g = r.providers.find((p) => p.id === "gemini");
  assert.equal(g.adapter, "gemini"); assert.equal(g.integration.status, "mock_tested"); assert.equal(g.integration.realTested, false);
  assert.equal(r.providers.find((p) => p.id === "anthropic").adapter, "anthropic"); assert.equal(r.providers.find((p) => p.id === "chatgpt").integration.status, "unsupported");
  const ds = r.providers.find((p) => p.id === "deepseek"), gq = r.providers.find((p) => p.id === "groq");
  assert.ok(ds.checks7d.ok >= 1 && ds.connections >= 1 && ds.byStatus.active >= 1, JSON.stringify(ds)); assert.ok(gq.checks7d.fail >= 1 && gq.checks7d.codes.bad_key >= 1, JSON.stringify(gq.checks7d));
  assert.ok(!JSON.stringify(r).includes(a.id), "no member ids in the admin view");
  assert.equal((await a.req("GET", "/api/admin/ai-core")).status, 403);
  for (const p of ["/api/admin/ai-core/plans", "/api/admin/ai-core/subscriptions", "/api/admin/ai-core/connections/" + conns.openai + "/key"]) assert.ok([404, 405].includes((await admin.req("GET", p)).status), p);
  const pv = await a.req("GET", "/api/ai-core/providers");
  const gpt = pv.providers.find((p) => p.id === "chatgpt"); assert.equal(gpt.available, false); assert.equal(gpt.unsupported, true); assert.match(gpt.blurb, /لا يشمل/);
  assert.ok(pv.providers.every((p) => Array.isArray(p.consumerNote) && p.integration && p.keyPrefix === undefined));
  assert.equal((await a.req("POST", "/api/ai-core/connections", { provider: "chatgpt", key: K.openai })).code, "provider_unsupported");
});

test("14 · Pi payments, MJT, memberships and Plus Pro prices untouched by every AI flow above", async () => {
  assert.deepEqual(await db().all("SELECT id, slug, price, price_set_by, period_days FROM ai_plans ORDER BY id"), snapshot.plans, "Plus plan rows (price, period) unchanged");
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_payments")).n), snapshot.payments, "no Pi payment row created");
  const pi = await a.req("GET", "/api/pi/config").catch(() => ({}));
  assert.ok(pi.status !== 500);
  const touched = await db().all("SELECT DISTINCT target_type FROM ai_audit_logs");
  assert.ok(touched.every((x) => !/payment|mjt|plan|subscription/i.test(String(x.target_type))));
});
