/* v2.188 «Mujtama+ AI Core» (phase 1) — BYOK infrastructure. No real keys, no network: a fake fetch plays the providers.
 * Covers: migration 100 (up → down → up on the same DB, archives instead of drops, Plus plan feature keys restored by down),
 * vault (AES-256-GCM round trip on the server, AAD binding, no fallback key, key rotation by key_id), registry (providers +
 * models seeded, pluggable provider), connections (create a member test connection, live key check, masked tail only, many per
 * provider, replace, delete removes the credential), isolation (member A cannot read/use/delete member B's connection or
 * conversation), the API never returns a raw key or ciphertext, Plus gate via the CURRENT membership (no new AI subscription),
 * router + usage records, conversations, OAuth PKCE single-use, audit + log redaction, legacy import of v2.77 links, old
 * endpoints answer 410, world hooks are interfaces only. */
const test = require("node:test"), assert = require("node:assert");
const crypto = require("node:crypto");
const { boot } = require("./helpers");
const { createVault, mask } = require("../ai-core/vault");
const { redact } = require("../ai-core/redact");

const VAULT_KEY = crypto.randomBytes(32).toString("base64");
const GROQ = "gsk_" + "g".repeat(40), GROQ2 = "gsk_" + "h".repeat(40), GEMINI = "AIza" + "x".repeat(35), GEMINI_BAD = "AIza" + "y".repeat(35), OR_KEY = "sk-or-v1-" + "o".repeat(40);
const calls = [];
async function fakeFetch(url, o = {}) {
  const u = String(url), auth = o.headers?.Authorization || "", body = o.body ? JSON.parse(o.body) : null;
  calls.push({ url: u, auth, body });
  const ok = (j) => ({ ok: true, status: 200, json: async () => j, text: async () => JSON.stringify(j) });
  const no = (status, t = "") => ({ ok: false, status, json: async () => ({}), text: async () => t });
  // v2.189: Gemini runs on its NATIVE API (x-goog-api-key, /v1beta/models, :generateContent) — no Bearer, no OpenAI shape
  if (u.startsWith("https://generativelanguage.googleapis.com/v1beta/")) {
    if (o.headers?.["x-goog-api-key"] === GEMINI_BAD) return no(400, JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }));
    if (/\/models\?/.test(u)) return ok({ models: [{ name: "models/gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", supportedGenerationMethods: ["generateContent"] }] });
    if (/:generateContent$/.test(u)) return ok({ candidates: [{ content: { role: "model", parts: [{ text: "رد: " + body.contents[body.contents.length - 1].parts[0].text }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 }, modelVersion: "gemini-4-hydrogen" });
  }
  if (u === "https://openrouter.ai/api/v1/key") return ok({ data: { label: "x", limit_remaining: null, expires_at: null, is_free_tier: false } });
  if (u === "https://openrouter.ai/api/v1/auth/keys") return body?.code === "good-code" && body?.code_verifier ? ok({ key: OR_KEY }) : no(403);
  if (/\/models(\/user)?$/.test(u)) {
    if (auth === "Bearer " + GEMINI_BAD) return no(400, "API key not valid");
    if (u.startsWith("https://api.groq.com")) return ok({ data: [{ id: "openai/gpt-oss-120b" }, { id: "llama-3.3-70b-versatile" }] });
    if (u.startsWith("https://generativelanguage")) return ok({ data: [{ id: "models/gemini-2.5-flash" }] });
    return ok({ data: [{ id: "openrouter/auto" }] });
  }
  if (/\/chat\/completions$/.test(u)) {
    const last = body.messages[body.messages.length - 1].content;
    if (last === "QUOTA") return no(429, "You exceeded your current quota");
    return ok({ model: body.model, choices: [{ message: { content: "رد: " + last } }], usage: { prompt_tokens: 7, completion_tokens: 3 } });
  }
  return no(404);
}

let H, admin, a, b, free;
const db = () => H.app.ctx.db;
const core = () => H.app.ctx.aiCore;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; c.handle = handle; return c;
};
const noSecret = (obj) => { const s = JSON.stringify(obj); for (const k of [GROQ, GROQ2, GEMINI, OR_KEY]) assert.ok(!s.includes(k), "raw key leaked"); assert.ok(!/ciphertext|"iv"|"tag"|verifier/i.test(s), "crypto material leaked"); };

test.before(async () => {
  H = await boot({ piOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, aiOpts: { jobs: false },
    aiCoreOpts: { env: { AI_VAULT_KEY: VAULT_KEY, PUBLIC_ORIGIN: "https://mp.test" }, fetch: fakeFetch } });
  await core().ready;
  admin = await mk("core_admin"); a = await mk("core_a"); b = await mk("core_b"); free = await mk("core_free");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [admin.id]);
  for (const u of [a, b]) await H.app.ctx.services.ai.grant({ id: admin.id }, { user: u.handle, days: 30 }); // Plus through the CURRENT membership engine
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("migration 100: up → down → up on the same DB; old tables archived (renamed, rows kept), Plus features restored", async () => {
  const mig = require("../lib/migrations");
  const has = async (t) => db().dialect === "postgres" ? !!(await db().get("SELECT to_regclass($1) AS t", ["public." + t]))?.t : !!(await db().get("SELECT name FROM sqlite_master WHERE type='table' AND name=$1", [t])); // v2.188.1: also on PostgreSQL (TEST_DATABASE_URL)
  for (const t of ["ai_providers", "ai_provider_connections", "ai_credentials", "ai_oauth_states", "ai_models", "ai_model_capabilities", "ai_conversations", "ai_messages", "ai_usage_records", "ai_audit_logs"]) assert.ok(await has(t), t);
  for (const t of ["ai_links", "ai_link_prefs", "ai_link_usage", "ai_usage", "ai_period_stats", "translations_cache", "translate_prefs"]) { assert.ok(await has(t + "_legacy"), t); assert.ok(!(await has(t)), t); }
  assert.ok(await has("ai_oauth_states_legacy"));
  for (const t of ["ai_plans", "ai_subscriptions", "ai_payments", "ui_strings"]) assert.ok(await has(t), "kept " + t);
  // a legacy row survives the round trip
  await db().run("INSERT INTO translate_prefs_legacy(user_id,auto,target,skip,updated_at) VALUES($1,1,'en','[]',$2)", [a.id, new Date().toISOString()]);
  await db().run("UPDATE ai_plans SET features=$1 WHERE slug='ai_plus'", [JSON.stringify(["ai_hub", "studio_extended"])]);
  await db().run("INSERT INTO ai_plan_features_legacy(plan_id,features,archived_at) SELECT id, $1, $2 FROM ai_plans WHERE slug='ai_plus' ON CONFLICT (plan_id) DO NOTHING", [JSON.stringify(["translate", "assistant", "studio_extended"]), new Date().toISOString()]);
  const later = (await db().all("SELECT id FROM schema_migrations WHERE id > '100_ai_core' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db(), later.length + 1), [...[...later].reverse(), "100_ai_core"]);
  assert.ok(await has("translate_prefs") && !(await has("translate_prefs_legacy")) && !(await has("ai_providers")));
  assert.ok(await has("ai_oauth_states") && !(await has("ai_oauth_states_legacy")));
  assert.equal((await db().get("SELECT target FROM translate_prefs WHERE user_id=$1", [a.id])).target, "en", "row kept through down");
  assert.deepEqual(JSON.parse((await db().get("SELECT features FROM ai_plans WHERE slug='ai_plus'")).features), ["translate", "assistant", "studio_extended"]);
  assert.deepEqual(await mig.up(db()), ["100_ai_core", ...later]);
  assert.equal((await db().get("SELECT target FROM translate_prefs_legacy WHERE user_id=$1", [a.id])).target, "en", "row kept through up again");
  assert.deepEqual(JSON.parse((await db().get("SELECT features FROM ai_plans WHERE slug='ai_plus'")).features), ["ai_hub", "studio_extended"]);
  assert.ok(await has("ai_providers"));
  // the Plus subscriptions (members' paid data) were never touched
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_subscriptions WHERE state='active'")).n), 2);
  // re-seed what the down() dropped (the registry seeds at boot; this DB was rebuilt underneath the running app)
  await core().registry.resync();
});

test("vault: AES-256-GCM round trip on the server only, AAD-bound, no fallback key, rotation by key id", () => {
  const v = createVault({ env: { AI_VAULT_KEY: VAULT_KEY } });
  const e = v.encrypt("secret-value-123", "ai_credential|u1|c1");
  assert.notEqual(e.ciphertext, Buffer.from("secret-value-123").toString("base64"));
  assert.equal(v.decrypt({ ...e, key_id: e.keyId }, "ai_credential|u1|c1"), "secret-value-123");
  assert.throws(() => v.decrypt({ ...e, key_id: e.keyId }, "ai_credential|u2|c1"), /decrypt_failed/, "another member's AAD does not open it");
  const off = createVault({ env: {} });
  assert.equal(off.configured(), false);
  assert.throws(() => off.encrypt("x", "a"), /vault_not_configured/);
  assert.equal(createVault({ env: { AI_VAULT_KEY: "too-short" } }).status().misconfigured, true);
  const next = crypto.randomBytes(32).toString("base64");
  const rotated = createVault({ env: { AI_VAULT_KEY: next, AI_VAULT_KEY_VERSION: "2", AI_VAULT_KEY_PREVIOUS: VAULT_KEY } });
  assert.equal(rotated.decrypt({ ...e, key_id: e.keyId }, "ai_credential|u1|c1"), "secret-value-123", "old rows open during rotation");
  assert.equal(rotated.stale({ key_id: e.keyId }), true);
  assert.equal(rotated.encrypt("y", "a").keyVersion, 2);
  assert.equal(mask("gsk_abcdefgh1234"), "••••1234");
});

test("registry: providers + default models seeded; pluggable provider without touching the core", async () => {
  await core().registry.ensure();
  const r = await a.req("GET", "/api/ai-core/providers");
  assert.equal(r.status, 200, r.error);
  const ids = r.providers.map((p) => p.id);
  for (const id of ["openrouter", "gemini", "groq", "openai", "anthropic"]) assert.ok(ids.includes(id), id);
  assert.equal(r.providers.find((p) => p.id === "chatgpt").available, false, "pending OAuth is honest");
  assert.ok(r.providers.every((p) => p.billing === "member" && p.keyPrefix === undefined));
  assert.ok(r.providers.find((p) => p.id === "groq").models.some((m) => m.capabilities.includes("chat")));
  await core().registry.registerProvider({ id: "localtest", name: "Local Test", auth: "api_key", base: "http://localtest/v1", defaultModel: "lt-1", keyPrefix: /^lt_[a-z0-9]{16,}$/ });
  assert.ok((await db().get("SELECT 1 AS x FROM ai_models WHERE id='localtest:lt-1'")).x);
});

test("permissions: Plus is required (current membership), vault must be configured; non-Plus cannot link", async () => {
  const r = await free.req("POST", "/api/ai-core/connections", { provider: "groq", key: GROQ });
  assert.equal(r.status, 402); assert.equal(r.code, "plus_required");
  const st = await free.req("GET", "/api/ai-core/state");
  assert.equal(st.plus.active, false); assert.equal(st.vault.configured, true);
  assert.equal((await new H.Client().req("GET", "/api/ai-core/connections")).status, 401);
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_plans")).n), 1, "no new AI subscription plan was created");
});

let connA, connB;
test("connections: member test connection — live key check, encrypted at rest, masked tail only, many per provider", async () => {
  const bad = await a.req("POST", "/api/ai-core/connections", { provider: "gemini", key: GEMINI_BAD });
  assert.equal(bad.status, 400); assert.equal(bad.code, "bad_key");
  assert.equal((await a.req("POST", "/api/ai-core/connections", { provider: "groq", key: "not-a-key" })).code, "key_format");
  const r = await a.req("POST", "/api/ai-core/connections", { provider: "groq", key: GROQ, label: "شخصي" });
  assert.equal(r.status, 200, r.error); connA = r.connection.id;
  assert.equal(r.connection.masked, "••••gggg"); assert.equal(r.connection.isDefault, true); assert.equal(r.connection.defaultModel, "openai/gpt-oss-120b");
  noSecret(r);
  const second = await a.req("POST", "/api/ai-core/connections", { provider: "groq", key: GROQ2, label: "عمل" });
  assert.equal(second.status, 200, second.error); assert.equal(second.connection.isDefault, false);
  const cred = await db().get("SELECT * FROM ai_credentials WHERE connection_id=$1", [connA]);
  assert.ok(cred.ciphertext && !cred.ciphertext.includes(GROQ) && cred.key_version === 1 && cred.key_id);
  assert.equal(await core().connections.secretOf(a.id, connA), GROQ, "decrypts only server-side");
  const list = await a.req("GET", "/api/ai-core/connections");
  assert.equal(list.connections.length, 2); noSecret(list);
  const rb = await b.req("POST", "/api/ai-core/connections", { provider: "gemini", key: GEMINI });
  assert.equal(rb.status, 200, rb.error); connB = rb.connection.id;
});

test("isolation: member A cannot read, use, change or delete member B's connection", async () => {
  assert.equal((await a.req("GET", "/api/ai-core/connections")).connections.some((c) => c.id === connB), false);
  assert.equal((await a.req("DELETE", "/api/ai-core/connections/" + connB)).status, 404);
  assert.equal((await a.req("PUT", "/api/ai-core/connections/" + connB, { label: "x" })).status, 404);
  assert.equal((await a.req("PUT", "/api/ai-core/connections/" + connB + "/key", { key: GROQ })).status, 404);
  assert.equal((await a.req("GET", "/api/ai-core/connections/" + connB + "/models")).status, 404);
  assert.equal(await core().connections.secretOf(a.id, connB), null, "server-side lookups are scoped by user too");
  const c = await a.req("POST", "/api/ai-core/conversations", { connectionId: connB });
  assert.equal(c.status, 404);
  assert.ok(await db().get("SELECT 1 AS x FROM ai_provider_connections WHERE id=$1", [connB]), "B's connection still there");
});

let convA;
test("router + conversations: chat on the member's own key, usage recorded, conversation isolated", async () => {
  const c = await a.req("POST", "/api/ai-core/conversations", { title: "تجربة" });
  assert.equal(c.status, 200, c.error); convA = c.conversation.id;
  calls.length = 0;
  const m = await a.req("POST", `/api/ai-core/conversations/${convA}/messages`, { content: "مرحبا" });
  assert.equal(m.status, 200, m.error); assert.equal(m.reply.content, "رد: مرحبا"); assert.equal(m.provider, "groq");
  const call = calls.find((x) => /chat\/completions$/.test(x.url));
  assert.equal(call.auth, "Bearer " + GROQ, "the member's own key, default connection"); assert.equal(call.body.messages[0].role, "system");
  const g = await a.req("GET", "/api/ai-core/conversations/" + convA);
  assert.deepEqual(g.conversation.messages.map((x) => x.role), ["user", "assistant"]);
  const u = await db().get("SELECT * FROM ai_usage_records WHERE user_id=$1 AND feature='chat' ORDER BY created_at DESC LIMIT 1", [a.id]);
  assert.equal(u.provider_id, "groq"); assert.equal(u.input_tokens, 7); assert.equal(u.status, "ok");
  // B cannot see, post to or delete A's conversation
  assert.equal((await b.req("GET", "/api/ai-core/conversations/" + convA)).status, 404);
  assert.equal((await b.req("POST", `/api/ai-core/conversations/${convA}/messages`, { content: "x" })).status, 404);
  assert.equal((await b.req("DELETE", "/api/ai-core/conversations/" + convA)).status, 404);
  assert.equal((await b.req("GET", "/api/ai-core/conversations")).conversations.length, 0);
  // quota marks the connection
  const q = await a.req("POST", `/api/ai-core/conversations/${convA}/messages`, { content: "QUOTA" });
  assert.equal(q.code, "quota");
  assert.equal((await db().get("SELECT status FROM ai_provider_connections WHERE id=$1", [connA])).status, "quota");
  const us = await a.req("GET", "/api/ai-core/usage");
  assert.ok(us.items.some((x) => x.provider === "groq" && x.errors >= 1));
});

test("no connection → 409 no_connection; a member without Plus cannot chat even with a conversation id", async () => {
  const fresh = await mk("core_fresh");
  await H.app.ctx.services.ai.grant({ id: admin.id }, { user: fresh.handle, days: 30 });
  const c = await fresh.req("POST", "/api/ai-core/conversations", {});
  const r = await fresh.req("POST", `/api/ai-core/conversations/${c.conversation.id}/messages`, { content: "hi" });
  assert.equal(r.status, 409); assert.equal(r.code, "no_connection");
  await H.app.ctx.services.ai.revoke({ id: admin.id }, { user: fresh.handle });
  assert.equal((await fresh.req("POST", `/api/ai-core/conversations/${c.conversation.id}/messages`, { content: "hi" })).code, "plus_required");
  assert.equal((await fresh.req("DELETE", "/api/ai-core/conversations/" + c.conversation.id)).status, 200, "a lapsed member can still delete their data");
});

test("replace + delete: delete removes the credential; replace re-encrypts in place", async () => {
  const before = await db().get("SELECT ciphertext FROM ai_credentials WHERE connection_id=$1", [connA]);
  const rep = await a.req("PUT", `/api/ai-core/connections/${connA}/key`, { key: GROQ2 });
  assert.equal(rep.status, 200, rep.error); assert.equal(rep.connection.masked, "••••hhhh"); assert.equal(rep.connection.status, "active"); noSecret(rep);
  assert.notEqual((await db().get("SELECT ciphertext FROM ai_credentials WHERE connection_id=$1", [connA])).ciphertext, before.ciphertext);
  const del = await a.req("DELETE", "/api/ai-core/connections/" + connA);
  assert.equal(del.status, 200, del.error);
  assert.equal(await db().get("SELECT 1 AS x FROM ai_credentials WHERE connection_id=$1", [connA]), undefined);
  assert.equal(await db().get("SELECT 1 AS x FROM ai_provider_connections WHERE id=$1", [connA]), undefined);
  assert.equal((await db().get("SELECT connection_id FROM ai_conversations WHERE id=$1", [convA])).connection_id, null, "conversation kept, unlinked");
  const left = await a.req("GET", "/api/ai-core/connections");
  assert.equal(left.connections.length, 1); assert.equal(left.connections[0].isDefault, true, "the next connection becomes the default");
});

test("OAuth PKCE (OpenRouter): S256 challenge, verifier encrypted at rest, single-use state, then a connection", async () => {
  const s = await a.req("POST", "/api/ai-core/oauth/openrouter/start", {});
  assert.equal(s.status, 200, s.error);
  const u = new URL(s.url); assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("callback_url"), "https://mp.test/api/ai-core/oauth/openrouter/callback");
  const state = u.searchParams.get("state");
  const row = await db().get("SELECT * FROM ai_oauth_states WHERE state=$1", [state]);
  assert.ok(row && row.verifier_enc.split(".").length === 4, "verifier sealed");
  const go = (q) => fetch(H.base + "/api/ai-core/oauth/openrouter/callback?" + q, { redirect: "manual" });
  const r1 = await go(`code=good-code&state=${state}`);
  assert.equal(r1.status, 302); assert.equal(r1.headers.get("location"), "/#/aihub?linked=openrouter");
  const r2 = await go(`code=good-code&state=${state}`);
  assert.equal(r2.headers.get("location"), "/#/aihub?link_error=expired", "single use");
  const or = (await a.req("GET", "/api/ai-core/connections")).connections.find((c) => c.provider === "openrouter");
  assert.equal(or.method, "oauth"); assert.equal(or.masked, "••••oooo");
  const ex = calls.find((x) => x.url === "https://openrouter.ai/api/v1/auth/keys");
  assert.ok(ex.body.code_verifier && ex.body.code_verifier.length >= 43);
});

test("API never returns a raw key: every member route, admin view and audit trail", async () => {
  const outs = [await a.req("GET", "/api/ai-core/connections"), await a.req("GET", "/api/ai-core/state"), await a.req("GET", "/api/ai-core/usage"),
    await a.req("GET", "/api/ai-core/audit"), await admin.req("GET", "/api/admin/ai-core"), await a.req("GET", "/api/ai-core/providers")];
  for (const o of outs) { assert.equal(o.status, 200, o.error); noSecret(o); }
  const adm = outs[4];
  assert.equal(adm.vault.configured, true); assert.ok(adm.providers.find((p) => p.id === "groq").connections >= 1);
  assert.equal((await a.req("GET", "/api/admin/ai-core")).status, 403);
  const rows = await db().all("SELECT meta FROM ai_audit_logs");
  assert.ok(rows.length >= 4); noSecret(rows);
  assert.ok((await db().all("SELECT action FROM ai_audit_logs")).some((r) => r.action === "connection_delete"));
});

test("admin: provider switch is audited and enforced by the router", async () => {
  assert.equal((await admin.req("PUT", "/api/admin/ai-core/providers/gemini", { enabled: false })).status, 200);
  const c = await b.req("POST", "/api/ai-core/conversations", {});
  const r = await b.req("POST", `/api/ai-core/conversations/${c.conversation.id}/messages`, { content: "hi" });
  assert.ok([403, 409].includes(r.status), r.code);
  assert.ok(await db().get("SELECT 1 AS x FROM ai_audit_logs WHERE action='provider_toggle' AND target_id='gemini'"));
  await admin.req("PUT", "/api/admin/ai-core/providers/gemini", { enabled: true });
  const ok = await b.req("POST", `/api/ai-core/conversations/${c.conversation.id}/messages`, { content: "hi" });
  assert.equal(ok.status, 200, ok.error);
});

test("redaction: keys, bearer tokens and verifier fields never reach logs or audit metadata", () => {
  const r = redact({ key: GROQ, msg: "failed with Bearer " + OR_KEY, nested: { apiKey: "x", api_key: GEMINI, ok: "fine" }, err: new Error("bad " + GROQ) });
  const s = JSON.stringify(r);
  for (const k of [GROQ, OR_KEY, GEMINI]) assert.ok(!s.includes(k));
  assert.equal(r.nested.ok, "fine");
  const lines = []; const orig = process.stdout.write.bind(process.stdout), prevSilent = process.env.LOG_SILENT;
  process.env.LOG_SILENT = "0"; process.stdout.write = (l) => { lines.push(String(l)); return true; };
  try { require("../lib/log").log.info("provider said " + GROQ, { token: OR_KEY, provider: "groq" }); } finally { process.stdout.write = orig; process.env.LOG_SILENT = prevSilent; }
  assert.ok(lines.length && !lines.join("").includes(GROQ) && !lines.join("").includes(OR_KEY) && lines.join("").includes("groq"));
});

test("vault not configured: endpoints answer a clear 503, nothing is stored", async () => {
  const createCore = require("../ai-core");
  const fakeCtx = { db: db(), router: { get() { }, post() { }, put() { }, del() { } }, requireUser: (f) => f, services: H.app.ctx.services, audit: () => { } };
  const off = createCore(fakeCtx, { env: {}, fetch: fakeFetch, legacyImport: false });
  assert.equal(off.vault.configured(), false);
  await assert.rejects(off.connections.createWithKey({ id: a.id }, { provider: "groq", key: GROQ }), (e) => e.status === 503 && e.code === "vault_not_configured");
  await assert.rejects(off.router.complete({ id: a.id }, { messages: [{ role: "user", content: "x" }] }), (e) => e.code === "vault_not_configured");
});

test("legacy import: v2.77 links (sealed with the old key) re-encrypted into the vault once; unreadable ones → needs_relink", async () => {
  const P = require("../lib/providers");
  const old = crypto.randomBytes(32).toString("base64url");
  await db().run("INSERT INTO notify_keys(name,value,created_at) VALUES('aihub_seal',$1,$2) ON CONFLICT (name) DO UPDATE SET value=$1", [old, new Date().toISOString()]);
  const at = new Date().toISOString();
  await db().run("INSERT INTO ai_links_legacy(user_id,provider,method,secret,hint,model,state,created_at,updated_at) VALUES($1,'gemini','key',$2,'••••xxxx','gemini-2.5-flash','ok',$3,$3)", [free.id, P.seal(old, GEMINI), at]);
  await db().run("INSERT INTO ai_links_legacy(user_id,provider,method,secret,hint,model,state,created_at,updated_at) VALUES($1,'groq','key','v1.garbage','••••gggg',NULL,'ok',$2,$2)", [free.id, at]);
  await db().run("INSERT INTO ai_link_prefs_legacy(user_id,default_provider,features,updated_at) VALUES($1,'gemini',$2,$3)", [free.id, JSON.stringify({ assistant: "gemini" }), at]);
  const imp = require("../ai-core/legacy-import");
  const c = core();
  const args = { db: db(), vault: c.vault, registry: c.registry, connections: c.connections, audit: c.audit, now: () => new Date().toISOString(), newId: require("../lib/core").id, secret: () => null };
  assert.deepEqual(await imp(args), { imported: 1, relink: 1 });
  assert.deepEqual(await imp(args), { imported: 0, relink: 0 }, "idempotent");
  const rows = await db().all("SELECT * FROM ai_provider_connections WHERE user_id=$1 ORDER BY provider_id", [free.id]);
  const gem = rows.find((r) => r.provider_id === "gemini"), gq = rows.find((r) => r.provider_id === "groq");
  assert.equal(gem.status, "active"); assert.equal(Number(gem.is_default), 1); assert.deepEqual(typeof gem.features === "string" ? JSON.parse(gem.features) : gem.features, ["assistant"]); // JSONB on PostgreSQL
  assert.equal(await c.connections.secretOf(free.id, gem.id), GEMINI);
  assert.equal(gq.status, "needs_relink"); assert.equal(await db().get("SELECT 1 AS x FROM ai_credentials WHERE connection_id=$1", [gq.id]), undefined);
  assert.equal(Number((await db().get("SELECT COUNT(*) AS n FROM ai_links_legacy WHERE user_id=$1", [free.id])).n), 2, "legacy rows untouched");
});

test("old endpoints: clean 410 (no crash); translate removed; hooks are interfaces only", async () => {
  for (const [m, p] of [["GET", "/api/aihub"], ["POST", "/api/aihub/links/groq"], ["POST", "/api/aihub/chat"], ["PUT", "/api/aihub/prefs"], ["POST", "/api/ai/translate"], ["GET", "/api/ai/translate/prefs"], ["POST", "/api/translate"], ["POST", "/api/admin/assistant/reindex"]]) {
    const r = await (p.includes("admin") ? admin : a).req(m, p, m === "GET" ? undefined : {});
    assert.equal(r.status, 410, `${m} ${p} → ${r.status}`); assert.equal(r.code, "gone");
  }
  assert.equal((await admin.req("GET", "/api/admin/activation/translate")).status, 410);
  const studio = await a.req("POST", "/api/aihub/studio", { tool: "translate", text: "hello world" });
  assert.equal(studio.status, 410);
  const h = await a.req("GET", "/api/ai-core/consumers");
  const ids = h.consumers.map((c) => c.id);
  for (const id of ["developers", "creators", "investors", "knowledge", "business_jobs", "files_documents", "community"]) assert.ok(ids.includes(id), id);
  assert.ok(h.consumers.every((c) => c.status === "planned"));
  await assert.rejects(core().consumers.invoke(core(), "developers", { id: a.id }, {}), (e) => e.code === "not_implemented");
});

test("app AI tools run on AI Core: assistant write on the member's own connection; non-Plus gets plus_required", async () => {
  const w = await b.req("POST", "/api/assistant/write", { mode: "polite", text: "ارسل الملف" });
  assert.equal(w.status, 200, w.error); assert.ok(w.text.startsWith("رد:"));
  const nf = await free.req("POST", "/api/assistant/write", { mode: "polite", text: "ارسل الملف" });
  assert.equal(nf.status, 402); assert.equal(nf.code, "plus_required");
  const st = await b.req("GET", "/api/assistant/chat/state");
  assert.equal(st.available, true); assert.equal(st.via, "own"); assert.equal(st.free, null);
  const cfg = await a.req("GET", "/api/ai/config");
  assert.equal(cfg.features.ai_hub.available, true); assert.equal(cfg.features.translate, undefined);
});

test("v2.191.1 OAuth from Pi Browser: external start marks the state, the callback shows a page instead of redirecting", async () => {
  const s = await b.req("POST", "/api/ai-core/oauth/openrouter/start", { external: true });
  assert.equal(s.status, 200, s.error);
  const state = new URL(s.url).searchParams.get("state");
  assert.ok(state.startsWith("ext."), "external flow marked");
  const go = (q) => fetch(H.base + "/api/ai-core/oauth/openrouter/callback?" + q, { redirect: "manual" });
  const r1 = await go(`code=good-code&state=${encodeURIComponent(state)}`);
  assert.equal(r1.status, 200); assert.match(r1.headers.get("content-type"), /text\/html/);
  const html = await r1.text(); assert.match(html, /تم الربط/); assert.ok(!html.includes("sk-or-v1-"), "no key in the page");
  const r2 = await go(`code=good-code&state=${encodeURIComponent(state)}`);
  assert.equal(r2.status, 400, "single use, still a page"); assert.match(await r2.text(), /تعذّر إكمال الربط/);
  assert.ok((await b.req("GET", "/api/ai-core/connections")).connections.some((c) => c.provider === "openrouter" && c.method === "oauth"));
  const plain = await b.req("POST", "/api/ai-core/oauth/openrouter/start", {});
  assert.ok(!new URL(plain.url).searchParams.get("state").startsWith("ext."), "in-app flow unchanged");
});
