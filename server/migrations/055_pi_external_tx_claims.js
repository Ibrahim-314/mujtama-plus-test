/* 055 — globally claim verified Pi Platform transactions before external funding or payout ledger entries.
 * A transaction/payment identifier can be consumed only once across charity and points.
 * Existing historical records are preserved; this table governs new verified external transactions. */
module.exports = {
  id: "055_pi_external_tx_claims",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS pi_external_tx_claims (
  txid TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  amount BIGINT NOT NULL,
  direction TEXT NOT NULL,
  network TEXT NOT NULL,
  user_uid TEXT,
  from_address TEXT NOT NULL,
  to_address TEXT NOT NULL,
  claimed_at {TS} NOT NULL
);
CREATE INDEX IF NOT EXISTS pi_external_tx_claims_ref ON pi_external_tx_claims(purpose, reference_id);
CREATE INDEX IF NOT EXISTS pi_external_tx_claims_user ON pi_external_tx_claims(user_id)`);
  },
  async down(db, exec) { await exec("DROP TABLE IF EXISTS pi_external_tx_claims"); }
};
