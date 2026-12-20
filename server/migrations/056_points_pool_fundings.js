/* 056 — durable tracking for Pi-verified rewards-pool funding intents.
 * A U2A payment may complete just before a process restart. Keep the intent and pending state so the verified
 * completion event can be applied exactly once and the outstanding funding can be audited/reconciled. */
module.exports = {
  id: "056_points_pool_fundings",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS points_pool_fundings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pi_uid TEXT NOT NULL,
  intent_id TEXT NOT NULL UNIQUE,
  amount BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_id TEXT UNIQUE,
  txid TEXT UNIQUE,
  created_at {TS} NOT NULL,
  completed_at {TS}
);
CREATE INDEX IF NOT EXISTS points_pool_fundings_status ON points_pool_fundings(status, created_at);
CREATE INDEX IF NOT EXISTS points_pool_fundings_user ON points_pool_fundings(user_id)`);
  },
  async down(db, exec) { await exec("DROP TABLE IF EXISTS points_pool_fundings"); }
};
