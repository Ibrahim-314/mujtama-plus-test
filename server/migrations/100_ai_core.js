/* 100 — v2.188 «Mujtama+ AI Core» (phase 1): one BYOK AI engine replaces the old AI systems (server/ai-core/).
 * Every member uses THEIR OWN provider account (OpenRouter one-tap OAuth PKCE, or an API key); the app pays nothing and
 * sells no AI credits. Keys are encrypted server-side (AES-256-GCM, AI_VAULT_KEY) and never leave the server.
 *
 * NEW tables (all keyed to the real users.id, server-side isolation by user_id on every query):
 *   ai_providers              the provider registry (pluggable: adapter + auth type), seeded by the registry at boot
 *   ai_models                 the model registry per provider (global, not per member)
 *   ai_model_capabilities     capability rows per model (chat, json, vision, …)
 *   ai_provider_connections   a member's connection to a provider — MANY per provider per member
 *   ai_credentials            the encrypted secret of one connection (ciphertext + iv + tag + key_id/key_version for rotation)
 *   ai_oauth_states           short-lived PKCE states (verifier encrypted by the vault), single use
 *   ai_conversations          a member's AI conversations
 *   ai_messages               the messages of a conversation
 *   ai_usage_records          one row per AI request (tokens, status) — for the member's own view and operator totals
 *   ai_audit_logs             sensitive / admin AI operations (redacted metadata, never secrets)
 *
 * ARCHIVED (renamed to *_legacy, NOT dropped — rows kept, reversible by down()):
 *   ai_links, ai_link_prefs, ai_link_usage, ai_oauth_states (v2.77 «مركز الذكاء», migration 076)
 *   ai_usage, ai_period_stats (app-paid AI metering, migration 024)
 *   translations_cache, translate_prefs (the removed translate feature, migration 024)
 * COPIED: ai_link_usage_legacy rows → ai_usage_records (id 'legacy:…', feature 'legacy'). The sealed keys of ai_links_legacy are
 *   re-encrypted into the new vault at boot by server/ai-core/legacy-import.js (needs the old seal key + AI_VAULT_KEY; idempotent).
 * PLUS PLAN (Plus Pro membership engine untouched): the plan feature keys `translate` / `assistant` (app-paid AI) are replaced by
 *   `ai_hub` («مركز الذكاء بحسابك الخاص»); the old list is kept in ai_plan_features_legacy and restored by down().
 * KEPT as is: ai_plans, ai_subscriptions, ai_payments (the Plus membership + Pi payments), ui_strings, ui_string_misses (i18n),
 *   assistant_vectors, assistant_meta, provider_settings. */
const NEW = ["ai_audit_logs", "ai_usage_records", "ai_messages", "ai_conversations", "ai_oauth_states", "ai_credentials", "ai_provider_connections", "ai_model_capabilities", "ai_models", "ai_providers"];
const ARCHIVE = ["ai_oauth_states", "ai_links", "ai_link_prefs", "ai_link_usage", "ai_usage", "ai_period_stats", "translations_cache", "translate_prefs"];

async function exists(db, name) {
  if (db.dialect === "postgres") return !!(await db.get("SELECT to_regclass($1) AS t", ["public." + name]))?.t;
  return !!(await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name=$1", [name]));
}
const parse = (v) => { try { const x = JSON.parse(v); return Array.isArray(x) ? x : []; } catch { return []; } };

module.exports = {
  id: "100_ai_core",
  async up(db, exec) {
    // 1. archive the old AI tables (rename; rows kept). ai_oauth_states first: its name is reused below.
    for (const t of ARCHIVE) if ((await exists(db, t)) && !(await exists(db, t + "_legacy"))) {
      await exec(`ALTER TABLE ${t} RENAME TO ${t}_legacy`);
      // PostgreSQL keeps the primary-key index name (<t>_pkey) on rename; free it so a new table may reuse the old name
      if (db.dialect === "postgres") await exec(`ALTER INDEX IF EXISTS ${t}_pkey RENAME TO ${t}_legacy_pkey`);
    }

    // 2. the new AI Core schema
    await exec(`
CREATE TABLE IF NOT EXISTS ai_providers (id TEXT PRIMARY KEY, name TEXT NOT NULL, maker TEXT, auth_type TEXT NOT NULL CHECK (auth_type IN ('oauth_pkce','api_key','oauth_pending')), adapter TEXT NOT NULL DEFAULT 'openai_compatible', base_url TEXT, enabled INTEGER NOT NULL DEFAULT 1, meta {JSON}, created_at {TS} NOT NULL, updated_at {TS} NOT NULL);
CREATE TABLE IF NOT EXISTS ai_models (id TEXT PRIMARY KEY, provider_id TEXT NOT NULL REFERENCES ai_providers(id) ON DELETE CASCADE, model_key TEXT NOT NULL, display_name TEXT, enabled INTEGER NOT NULL DEFAULT 1, is_default INTEGER NOT NULL DEFAULT 0, context_window INTEGER, source TEXT NOT NULL DEFAULT 'seed', meta {JSON}, created_at {TS} NOT NULL, updated_at {TS} NOT NULL, UNIQUE (provider_id, model_key));
CREATE INDEX IF NOT EXISTS ai_models_provider ON ai_models(provider_id, enabled);
CREATE TABLE IF NOT EXISTS ai_model_capabilities (model_id TEXT NOT NULL REFERENCES ai_models(id) ON DELETE CASCADE, capability TEXT NOT NULL, PRIMARY KEY (model_id, capability));
CREATE TABLE IF NOT EXISTS ai_provider_connections (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider_id TEXT NOT NULL REFERENCES ai_providers(id), label TEXT, method TEXT NOT NULL CHECK (method IN ('oauth','api_key')), status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','invalid','quota','needs_relink','revoked')), default_model TEXT, is_default INTEGER NOT NULL DEFAULT 0, features {JSON}, legacy_ref TEXT UNIQUE, created_at {TS} NOT NULL, updated_at {TS} NOT NULL, last_used_at {TS});
CREATE INDEX IF NOT EXISTS ai_conn_user ON ai_provider_connections(user_id, provider_id);
CREATE TABLE IF NOT EXISTS ai_credentials (id TEXT PRIMARY KEY, connection_id TEXT NOT NULL UNIQUE REFERENCES ai_provider_connections(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'api_key', ciphertext TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL, key_id TEXT NOT NULL, key_version INTEGER NOT NULL, masked_tail TEXT NOT NULL, created_at {TS} NOT NULL, rotated_at {TS});
CREATE INDEX IF NOT EXISTS ai_cred_user ON ai_credentials(user_id);
CREATE INDEX IF NOT EXISTS ai_cred_key ON ai_credentials(key_id, key_version);
CREATE TABLE IF NOT EXISTS ai_oauth_states (state TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider_id TEXT NOT NULL REFERENCES ai_providers(id), verifier_enc TEXT NOT NULL, expires_at {TS} NOT NULL, created_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS ai_oauth_user ON ai_oauth_states(user_id, expires_at);
CREATE TABLE IF NOT EXISTS ai_conversations (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT, connection_id TEXT REFERENCES ai_provider_connections(id) ON DELETE SET NULL, model_key TEXT, feature TEXT NOT NULL DEFAULT 'chat', status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')), created_at {TS} NOT NULL, updated_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS ai_conv_user ON ai_conversations(user_id, updated_at);
CREATE TABLE IF NOT EXISTS ai_messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK (role IN ('user','assistant','system')), content TEXT NOT NULL, model_key TEXT, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, created_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS ai_msg_conv ON ai_messages(conversation_id, created_at);
CREATE TABLE IF NOT EXISTS ai_usage_records (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, connection_id TEXT, provider_id TEXT NOT NULL, model_key TEXT, feature TEXT NOT NULL, requests INTEGER NOT NULL DEFAULT 1, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','error')), error_code TEXT, day TEXT NOT NULL, created_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS ai_usage_user ON ai_usage_records(user_id, day);
CREATE INDEX IF NOT EXISTS ai_usage_provider ON ai_usage_records(provider_id, day);
CREATE TABLE IF NOT EXISTS ai_audit_logs (id TEXT PRIMARY KEY, actor_id TEXT, subject_user_id TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT, meta {JSON}, created_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS ai_audit_subject ON ai_audit_logs(subject_user_id, created_at);
CREATE INDEX IF NOT EXISTS ai_audit_action ON ai_audit_logs(action, created_at);
CREATE TABLE IF NOT EXISTS ai_plan_features_legacy (plan_id TEXT PRIMARY KEY, features TEXT NOT NULL, archived_at {TS} NOT NULL)`);

    // 2b. seed the provider + model registry from the catalogue (the same rows registry.ensure() upserts at boot), so the schema is
    //     usable right after up() — also after a down() → up() while the app runs. DO NOTHING keeps an admin's switches.
    {
      const { CATALOG, CAPS } = require("../ai-core/catalog");
      const at = new Date().toISOString();
      for (const p of CATALOG) {
        const meta = JSON.stringify({ keyUrl: p.keyUrl || null, freeTier: !!p.freeTier, color: p.color || null, mono: p.mono || null });
        await db.run("INSERT INTO ai_providers(id,name,maker,auth_type,adapter,base_url,enabled,meta,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,1,$7,$8,$8) ON CONFLICT (id) DO NOTHING",
          [p.id, p.name, p.maker || null, p.auth, p.adapter || "openai_compatible", p.base || null, meta, at]);
        if (!p.defaultModel) continue;
        const mid = p.id + ":" + p.defaultModel;
        await db.run("INSERT INTO ai_models(id,provider_id,model_key,display_name,enabled,is_default,source,created_at,updated_at) VALUES($1,$2,$3,$3,1,1,'seed',$4,$4) ON CONFLICT (id) DO NOTHING", [mid, p.id, p.defaultModel, at]);
        for (const c of p.caps || CAPS) await db.run("INSERT INTO ai_model_capabilities(model_id,capability) VALUES($1,$2) ON CONFLICT DO NOTHING", [mid, c]);
      }
    }

    // 3. copy the old per-day request counts (no message text ever existed) into the new usage records
    if (await exists(db, "ai_link_usage_legacy")) {
      const at = new Date().toISOString();
      for (const r of await db.all("SELECT u.user_id, u.day, u.provider, u.requests FROM ai_link_usage_legacy u JOIN users x ON x.id=u.user_id")) {
        await db.run("INSERT INTO ai_usage_records(id,user_id,connection_id,provider_id,model_key,feature,requests,status,day,created_at) VALUES($1,$2,NULL,$3,NULL,'legacy',$4,'ok',$5,$6) ON CONFLICT (id) DO NOTHING",
          [`legacy:${r.user_id}:${r.day}:${r.provider}`, r.user_id, r.provider, Number(r.requests) || 0, r.day, at]);
      }
    }

    // 4. Plus plan: app-paid AI feature keys → ai_hub (BYOK access). The old list is archived for down().
    if (await exists(db, "ai_plans")) {
      const at = new Date().toISOString();
      for (const p of await db.all("SELECT id, features FROM ai_plans")) {
        const f = parse(p.features);
        if (!f.some((k) => k === "translate" || k === "assistant")) continue;
        await db.run("INSERT INTO ai_plan_features_legacy(plan_id,features,archived_at) VALUES($1,$2,$3) ON CONFLICT (plan_id) DO NOTHING", [p.id, p.features, at]);
        const next = [...new Set(f.map((k) => (k === "translate" || k === "assistant" ? "ai_hub" : k)))];
        await db.run("UPDATE ai_plans SET features=$1, updated_at=$2 WHERE id=$3", [JSON.stringify(next), at, p.id]);
      }
    }
  },
  /* down(): restores every archived table under its old name and the Plus plan's old feature list. It DROPS the ten AI Core
   * tables, so rows created after the upgrade (connections, encrypted keys, conversations, usage) are discarded — export first. */
  async down(db, exec) {
    // Plus plan features back to what they were
    if ((await exists(db, "ai_plan_features_legacy")) && (await exists(db, "ai_plans"))) {
      for (const r of await db.all("SELECT plan_id, features FROM ai_plan_features_legacy")) await db.run("UPDATE ai_plans SET features=$1 WHERE id=$2", [r.features, r.plan_id]);
    }
    await exec("DROP TABLE IF EXISTS ai_plan_features_legacy");
    for (const t of NEW) await exec(`DROP TABLE IF EXISTS ${t}`);
    for (const t of ARCHIVE) if ((await exists(db, t + "_legacy")) && !(await exists(db, t))) {
      await exec(`ALTER TABLE ${t}_legacy RENAME TO ${t}`);
      if (db.dialect === "postgres") await exec(`ALTER INDEX IF EXISTS ${t}_legacy_pkey RENAME TO ${t}_pkey`);
    }
  }
};
