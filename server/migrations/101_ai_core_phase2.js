/* 101 — v2.189 «Mujtama+ AI Core» phase 2: provider integration & connection management. PURELY ADDITIVE (nullable columns + new
 * tables + indexes); nothing is renamed, dropped or rewritten, no row is touched.
 *   ai_provider_connections + last_check_at / last_check_status / last_check_code / last_check_latency_ms   the last connection test
 *                           + last_error_code / last_error_at                                                the last provider error
 *                           + expires_at                                                                     key expiry when the provider reports it
 *                           + models_checked_at                                                              when the member's model list was read
 *   ai_oauth_states         + connection_id   a re-link of an EXISTING connection (OpenRouter PKCE) replaces that connection's key
 *   ai_conversations        + provider_id     the provider a conversation runs on, so it never silently moves to another provider
 *   ai_connection_models    the models ONE member connection can use (read from the provider with that member's key): available or
 *                           not (reason), capabilities + where they came from (provider list / curated official page), the price only
 *                           when the provider's list states it. Per member and connection, deleted with the connection (FK cascade).
 *   ai_connection_checks    the history of connection tests: stage, ok, stable error code, latency, whether a live (token-spending)
 *                           request was made with consent. Never a key, a prompt or a provider message.
 * down() removes exactly these (and needs no export: the data is a cache and a test log, re-created by the next check). */
async function columns(db, table) {
  try {
    if (db.dialect === "postgres") return (await db.all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name=$1", [table])).map((r) => r.name);
    return (await db.all(`PRAGMA table_info(${table})`)).map((r) => r.name);
  } catch { return []; }
}
const ADD = [
  ["ai_provider_connections", "last_check_at", "{TS}"], ["ai_provider_connections", "last_check_status", "TEXT"], ["ai_provider_connections", "last_check_code", "TEXT"],
  ["ai_provider_connections", "last_check_latency_ms", "INTEGER"], ["ai_provider_connections", "last_error_code", "TEXT"], ["ai_provider_connections", "last_error_at", "{TS}"],
  ["ai_provider_connections", "expires_at", "{TS}"], ["ai_provider_connections", "models_checked_at", "{TS}"],
  ["ai_oauth_states", "connection_id", "TEXT"], ["ai_conversations", "provider_id", "TEXT"]
];
module.exports = {
  id: "101_ai_core_phase2",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS ai_connection_models (connection_id TEXT NOT NULL REFERENCES ai_provider_connections(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, model_key TEXT NOT NULL, display_name TEXT, available INTEGER NOT NULL DEFAULT 1, reason TEXT, capabilities {JSON}, caps_source TEXT, context_window INTEGER, pricing {JSON}, fetched_at {TS} NOT NULL, PRIMARY KEY (connection_id, model_key));
CREATE INDEX IF NOT EXISTS ai_conn_models_user ON ai_connection_models(user_id, connection_id);
CREATE TABLE IF NOT EXISTS ai_connection_checks (id TEXT PRIMARY KEY, connection_id TEXT REFERENCES ai_provider_connections(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, provider_id TEXT NOT NULL, stage TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0, code TEXT, latency_ms INTEGER, model_key TEXT, live INTEGER NOT NULL DEFAULT 0, created_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS ai_conn_checks_conn ON ai_connection_checks(connection_id, created_at);
CREATE INDEX IF NOT EXISTS ai_conn_checks_provider ON ai_connection_checks(provider_id, created_at)`);
    const cache = {};
    for (const [t, c, type] of ADD) {
      cache[t] ||= await columns(db, t);
      if (!cache[t].includes(c)) await exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    }
  },
  async down(db, exec) {
    await exec("DROP TABLE IF EXISTS ai_connection_checks");
    await exec("DROP TABLE IF EXISTS ai_connection_models");
    for (const [t, c] of [...ADD].reverse()) if ((await columns(db, t)).includes(c)) await exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  }
};
