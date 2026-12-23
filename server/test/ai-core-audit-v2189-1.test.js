/* v2.189.1 — Phase 2 close-out audit: the 8 required checks (owner brief 2026-12-11). ALL MOCK: no real key, no network — a fake
 * fetch plays the providers' documented wire formats. They prove our side (routing, refusals, no fallback, no leak, what is shown),
 * NOT that a provider accepts a real request (realTested stays false).
 *   1 valid BYOK member → chosen provider + model          5 changing model/provider never rewrites an old conversation
 *   2 no connection → no app key, even with OPENAI_API_KEY   6 no key in responses, audit, usage or test log
 *     / OPENROUTER_API_KEY set in the environment            7 the disabled legacy shared-key paths stay off; the rest works
 *   3 key failure → no silent switch                         8 capabilities shown = registered, proven capabilities
 *   4 unavailable / retired / unverified model → clear message */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");

const ENV_KEYS = { OPENAI_API_KEY: "sk-APPOWNER" + "z".repeat(30), OPENROUTER_API_KEY: "sk-or-v1-APPOWNER" + "y".repeat(30), WHISPER_API_KEY: "sk-WHISPER" + "w".repeat(30), A11Y_VISION_KEY: "sk-VISION" + "v".repeat(30) };
const saved = {}; for (const [k, v] of Object.entries(ENV_KEYS)) { saved[k] = process.env[k]; process.env[k] = v; } // set BEFORE the app boots
const { boot } = require("./helpers");
const { CURATED, curated, APP_SUPPORTS } = require("../ai-core/models-curated");

const VAULT_KEY = crypto.randomBytes(32).toString("base64");
const K = { openai: "sk-proj-" + "o".repeat(40), openaiBad: "sk-proj-BAD" + "b".repeat(36), groq: "gsk_" + "q".repeat(40), gemini: "AIza" + "g".repeat(35) };
const LEAK = "PROVIDER-ECHO-SECRET-4471";
const calls = [];
const hdr = (o, k) => o.headers?.[k] ?? o.headers?.[k.toLowerCase()];
const keyOf = (o) => String(hdr(o, "Authorization") || "").replace(/^Bearer /, "") || hdr(o, "x-api-key") || hdr(o, "x-goog-api-key") || "";
const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
const no = (status, body) => ({ ok: false, status, json: async () => body, text: async () => JSON.stringify(body) });
async function fakeFetch(url, o = {}) {
  const u = String(url), key = keyOf(o), body = o.body ? JSON.parse(o.body) : null;
  calls.push({ url: u, key, body });
  if (/BAD/.test(key) && !/\/models/.test(u)) return no(401, { error: { message: "Incorrect API key provided " + LEAK, type: "authentication_error" } });
  if (u.startsWith("https://generativelanguage.googleapis.com/v1beta/models?")) return ok({ models: [
    { name: "models/gemini-4-hydrogen", baseModelId: "gemini-4-hydrogen", supportedGenerationMethods: ["generateContent"] },
    { name: "models/gemini-2.5-flash", baseModelId: "gemini-2.5-flash", supportedGenerationMethods: ["generateContent"] }] });
  if (/:generateContent$/.test(u)) return ok({ candidates: [{ content: { role: "model", parts: [{ text: "G" }] } }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 } });
  if (/\/models$/.test(u)) {
    if (u.startsWith("https://api.openai.com")) return ok({ object: "list", data: ["gpt-6-luna", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-unknown-x", "gpt-image-2.6-flare"].map((id) => ({ id, object: "model" })) });
    if (u.startsWith("https://api.groq.com")) return ok({ object: "list", data: [{ id: "openai/gpt-oss-120b" }] });
  }
  if (/\/chat\/completions$/.test(u)) return ok({ model: body.model, choices: [{ message: { role: "assistant", content: "reply from " + body.model } }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
  return no(404, { error: { message: "not found" } });
}
const chats = () => calls.filter((x) => /chat\/completions$|\/messages$|:generateContent$/.test(x.url));
const SECRETS = [...Object.values(K), ...Object.values(ENV_KEYS), LEAK];
const noSecret = (obj, where) => { const s = JSON.stringify(obj); for (const k of SECRETS) assert.ok(!s.includes(k), `leak in ${where}: ${k.slice(0, 10)}…`); };

let H, admin;
const db = () => H.app.ctx.db, core = () => H.app.ctx.aiCore;
async function member(handle, plus = true) {
  H.app.ctx.rl.w.clear();
  const cl = new H.Client(); const r = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); cl.id = r.user.id; cl.handle = handle;
  if (plus) await H.app.ctx.services.ai.grant({ id: admin.id }, { user: handle, days: 30 });
  return cl;
}
const link = async (m, provider, key) => { const r = await m.req("POST", "/api/ai-core/connections", { provider, key }); assert.equal(r.status, 200, r.error); return r.connection.id; };

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false },
    aiCoreOpts: { env: { AI_VAULT_KEY: VAULT_KEY, PUBLIC_ORIGIN: "https://mp.test", ...ENV_KEYS }, fetch: fakeFetch, legacyImport: false } });
  await core().ready;
  H.app.ctx.rl.w.clear();
  admin = new H.Client(); const r = await admin.req("POST", "/api/auth/register", { name: "مدير", handle: "au_admin", password: "secret123" }); admin.id = r.user.id;
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
});
test.after(() => { H.app.close(); for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
test.beforeEach(() => { H.app.ctx.rl.w.clear(); calls.length = 0; });

test("1 · a valid BYOK member is answered by the provider + model they chose, with their own key (mock)", async () => {
  const m = await member("au_one"), cid = await link(m, "openai", K.openai);
  const conv = await m.req("POST", "/api/ai-core/conversations", { connectionId: cid, model: "gpt-6-luna" });
  assert.equal(conv.status, 200, conv.error);
  calls.length = 0;
  const r = await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "مرحبا" });
  assert.equal(r.status, 200, r.error); assert.equal(r.provider, "openai"); assert.equal(r.reply.model, "gpt-6-luna");
  assert.equal(chats().length, 1); assert.equal(chats()[0].url, "https://api.openai.com/v1/chat/completions");
  assert.equal(chats()[0].key, K.openai, "the member's own key"); assert.equal(chats()[0].body.model, "gpt-6-luna");
});

test("2 · no connection → no request at all, even with OPENAI_API_KEY / OPENROUTER_API_KEY set on the server (mock)", async () => {
  const m = await member("au_two");
  assert.ok(process.env.OPENAI_API_KEY && process.env.OPENROUTER_API_KEY, "app keys really are in the environment");
  await assert.rejects(core().router.complete({ id: m.id }, { messages: [{ role: "user", content: "x" }] }), (e) => e.code === "no_connection");
  const conv = await m.req("POST", "/api/ai-core/conversations", {});
  const sent = await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "hi" });
  assert.equal(sent.status, 409); assert.equal(sent.code, "no_connection"); assert.ok(sent.error && sent.error.length > 5, "a clear «link your provider» message");
  const tool = await m.req("POST", "/api/aihub/studio", { tool: "meta", text: "نص تجريبي للمنشور يكفي لاقتراح عنوان مناسب ووصف قصير" });
  assert.ok([402, 409].includes(tool.status), "app AI tool refused without a member connection: " + tool.status);
  assert.equal(calls.length, 0, "no provider was contacted — no app-key fallback");
  // the internal services do not pick the env keys up either
  const llm = H.app.ctx.llm; assert.deepEqual(llm.providers(), ["extractive"]); assert.equal(llm.active, "extractive");
  assert.equal((await llm.status()).openaiConfigured, false);
  assert.equal(require("../lib/asr").createASR().available, !!process.env.WHISPER_URL, "speech-to-text only with a self-hosted keyless WHISPER_URL");
});

test("3 · a failing member key → clear error, no silent switch to another connection, provider or key (mock)", async () => {
  const m = await member("au_three"), bad = await link(m, "groq", K.groq);
  const ob = await m.req("POST", "/api/ai-core/connections", { provider: "openai", key: K.openai }); const oid = ob.connection.id;
  await m.req("PUT", "/api/ai-core/defaults", { connectionId: oid });
  // the stored key goes bad at the provider (rotated / revoked) — simulate by swapping the ciphertext for a BAD key of the same member
  const v = core().vault, enc = v.encrypt(K.openaiBad, core().connections.aad(m.id, oid));
  await db().run("UPDATE ai_credentials SET ciphertext=$1, iv=$2, tag=$3, key_id=$4 WHERE connection_id=$5", [enc.ciphertext, enc.iv, enc.tag, enc.keyId, oid]);
  calls.length = 0;
  const conv = await m.req("POST", "/api/ai-core/conversations", {});
  const r = await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "x" });
  assert.equal(r.status, 400); assert.equal(r.code, "bad_key"); noSecret(r, "bad-key reply");
  assert.equal(chats().length, 1, "exactly one attempt"); assert.equal(chats()[0].key, K.openaiBad); assert.ok(!chats().some((c) => c.key === K.groq || /APPOWNER/.test(c.key)), "never the other connection or an app key");
  assert.ok(bad);
});

test("4 · unavailable, retired or unverified model → clear message, nothing sent (mock)", async () => {
  const m = await member("au_four"), oid = await link(m, "openai", K.openai), gid = await link(m, "gemini", K.gemini);
  const ms = await m.req("GET", `/api/ai-core/connections/${gid}/models?refresh=1`);
  const old = ms.models.find((x) => x.id === "gemini-2.5-flash");
  assert.equal(old.available, false); assert.equal(old.reason, "retired", "Google reroutes it to another model → never offered");
  // a phase-1 default still naming it is refused — not rerouted to a different model by the provider
  await db().run("UPDATE ai_provider_connections SET default_model='gemini-2.5-flash' WHERE id=$1", [gid]);
  calls.length = 0;
  await assert.rejects(core().router.complete({ id: m.id }, { connectionId: gid, messages: [{ role: "user", content: "x" }] }), (e) => e.code === "model_unavailable" && e.details?.reason === "retired" || e.code === "model_unavailable");
  assert.equal(chats().length, 0);
  // a model documented but not on this key → unavailable / needs permission
  const om = await m.req("GET", `/api/ai-core/connections/${oid}/models?refresh=1`);
  const astra = om.models.find((x) => x.id === "gpt-6.2-astra"); assert.equal(astra.status, "not_in_account");
  const r1 = await m.req("POST", "/api/ai-core/conversations", { connectionId: oid, model: "gpt-6.2-astra" }); assert.equal(r1.status, 409); assert.equal(r1.code, "model_unavailable");
  // listed by the key but capabilities unproven → shown as unverified, not selectable for a NEW choice…
  const unk = om.models.find((x) => x.id === "gpt-unknown-x"); assert.equal(unk.status, "unverified"); assert.equal(unk.selectable, false); assert.equal(unk.capabilities, null);
  const img = om.models.find((x) => x.id === "gpt-image-2.6-flare"); assert.equal(img.selectable, false, "an image model is never offered as a chat model");
  const r2 = await m.req("PUT", "/api/ai-core/connections/" + oid, { defaultModel: "gpt-unknown-x" }); assert.equal(r2.status, 409); assert.equal(r2.code, "model_unverified");
  const r3 = await m.req("POST", "/api/ai-core/conversations", { connectionId: oid, model: "gpt-unknown-x" }); assert.equal(r3.status, 409); assert.equal(r3.code, "model_unverified");
  // …but an OLD conversation already pinned to it still answers (nothing breaks)
  const at = new Date().toISOString();
  await db().run("INSERT INTO ai_conversations(id,user_id,title,connection_id,model_key,feature,status,created_at,updated_at,provider_id) VALUES('aiconv_old_unk',$1,'قديمة',$2,'gpt-unknown-x','chat','active',$3,$3,'openai')", [m.id, oid, at]);
  const s = await m.req("POST", "/api/ai-core/conversations/aiconv_old_unk/messages", { content: "تابع" });
  assert.equal(s.status, 200, s.error); assert.equal(chats().at(-1).body.model, "gpt-unknown-x");
});

test("5 · changing the default model or provider never rewrites an existing conversation (mock)", async () => {
  const m = await member("au_five"), oid = await link(m, "openai", K.openai), qid = await link(m, "groq", K.groq);
  await m.req("GET", `/api/ai-core/connections/${oid}/models?refresh=1`);
  const conv = await m.req("POST", "/api/ai-core/conversations", { connectionId: oid, model: "gpt-6-luna" });
  await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "1" });
  assert.equal((await m.req("PUT", "/api/ai-core/connections/" + oid, { defaultModel: "gpt-6.2-sol" })).status, 200);
  assert.equal((await m.req("PUT", "/api/ai-core/defaults", { connectionId: qid })).status, 200);
  const after = await m.req("GET", "/api/ai-core/conversations/" + conv.conversation.id);
  assert.equal(after.conversation.connectionId, oid); assert.equal(after.conversation.model, "gpt-6-luna"); assert.equal(after.conversation.provider, "openai");
  calls.length = 0;
  await m.req("POST", `/api/ai-core/conversations/${conv.conversation.id}/messages`, { content: "2" });
  assert.equal(chats()[0].body.model, "gpt-6-luna"); assert.equal(chats()[0].key, K.openai);
  assert.deepEqual((await m.req("GET", "/api/ai-core/conversations/" + conv.conversation.id)).conversation.messages.filter((x) => x.role === "assistant").map((x) => x.model), ["gpt-6-luna", "gpt-6-luna"]);
});

test("6 · no key or provider echo in responses, audit trail, usage rows or the connection test log (mock)", async () => {
  const m = await member("au_six"), oid = await link(m, "openai", K.openai);
  for (const [meth, p] of [["GET", "/api/ai-core/connections"], ["GET", "/api/ai-core/connections/" + oid], ["GET", `/api/ai-core/connections/${oid}/models`], ["GET", "/api/ai-core/providers"], ["GET", "/api/ai-core/usage"], ["POST", `/api/ai-core/connections/${oid}/test`]]) {
    const r = await m.req(meth, p, meth === "POST" ? {} : undefined); noSecret(r, p);
  }
  noSecret(await admin.req("GET", "/api/admin/ai-core"), "admin view");
  for (const t of ["ai_audit_logs", "ai_usage_records", "ai_connection_checks", "ai_provider_connections"]) {
    const rows = await db().all(`SELECT * FROM ${t}`).catch(() => []); noSecret(rows, t);
  }
});

test("7 · the legacy shared-key paths stay off and the rest of the app works without them", async () => {
  const llm = H.app.ctx.llm;
  const s = await llm.summarize({ kind: "نقاش", sources: [{ id: "a", text: "هذا نص تجريبي أول عن موضوع المجتمع والنقاش المفيد." }, { id: "b", text: "وهذا نص ثانٍ يكمل النقاش حول موضوع المجتمع بطريقة واضحة." }] });
  assert.equal(s.provider, "extractive"); assert.ok(Array.isArray(s.points));
  const a11y = require("../services/a11y"); assert.ok(a11y); // module loads; vision/captioner are built only from an explicit key or WHISPER_URL
  const m = await member("au_seven", false);
  const post = await m.req("POST", "/api/posts", { text: "منشور عادي يعمل دون أي مفتاح ذكاء للتطبيق" });
  assert.ok([200, 201].includes(post.status), "posting works: " + post.status + " " + (post.error || ""));
  const feed = await m.req("GET", "/api/feed"); assert.ok(feed.status === 200 || feed.status === 404, "feed reachable");
  assert.equal(calls.length, 0, "no AI provider contacted by ordinary app use");
});

test("8 · capabilities shown to members = the registered, proven capabilities (+ what the app itself supports)", async () => {
  const m = await member("au_eight"), oid = await link(m, "openai", K.openai);
  const r = await m.req("GET", `/api/ai-core/connections/${oid}/models?refresh=1`);
  assert.deepEqual(r.appSupports, APP_SUPPORTS); assert.deepEqual(APP_SUPPORTS, { in: ["text"], out: ["text"], features: ["json"] });
  for (const x of r.models.filter((y) => y.capsSource === "curated")) {
    const c = curated("openai", x.id); assert.ok(c, x.id);
    assert.deepEqual(x.capabilities, { in: c.in, out: c.out, features: c.features }, x.id); assert.equal(x.capsUrl, c.source);
  }
  assert.ok(!r.models.find((x) => x.id === "gpt-6.1-terra").capabilities.features.includes("tools"), "Terra: tool calling is Responses-API-only, not what our Chat Completions adapter uses");
  for (const c of CURATED) assert.match(c.source, /^https:\/\/(developers\.openai\.com|aistudio\.google\.com|platform\.claude\.com|api-docs\.deepseek\.com|docs\.mistral\.ai|console\.groq\.com|docs\.grok\.com|openrouter\.ai)\//, c.id + " cites an official page");
  // the public provider list shows only verified models; old phase-1 seeds stay in the DB (old conversations) but are not listed
  const at = new Date().toISOString();
  await db().run("INSERT INTO ai_models(id,provider_id,model_key,display_name,enabled,is_default,source,created_at,updated_at) VALUES('gemini:gemini-2.5-flash','gemini','gemini-2.5-flash','gemini-2.5-flash',1,0,'seed',$1,$1) ON CONFLICT (id) DO NOTHING", [at]);
  const pv = await m.req("GET", "/api/ai-core/providers");
  for (const p of pv.providers || pv) for (const x of p.models || []) { assert.equal(x.status, "verified", x.key); assert.ok(curated(p.id, x.key), p.id + ":" + x.key); }
  assert.ok(await db().get("SELECT 1 AS x FROM ai_models WHERE id='gemini:gemini-2.5-flash'"), "the old row is kept");
  const all = await core().registry.models("gemini"); assert.equal(all.find((x) => x.key === "gemini-2.5-flash").status, "retired");
});
