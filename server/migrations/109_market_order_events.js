/* 109 — v2.212 «السوق M5-5 · إدارة الطلبات». PURELY ADDITIVE: one new append-only table + indexes; nothing is renamed, dropped or
 * rewritten and no existing row is touched (no back-filled history: an order placed before v2.212 keeps showing its timeline from the
 * timestamps on market_orders, exactly as before).
 *   market_order_events   one row per thing that happened to an order, written in the SAME transaction as the change it describes:
 *                         kind (created · paid · preparing · shipped · tracking · delivered · completed · auto_completed · cancelled ·
 *                         expired · refunded · disputed · dispute_resolved · return_<status>), from_status → to_status (NULL when the
 *                         order status did not change), actor_id (NULL = the system), reason, meta (small JSON: tracking, delivery,
 *                         resolution…) and ikey — UNIQUE, so a retried request, a repeated payment callback or a second concurrent
 *                         click can never log the same event twice.
 * down() removes exactly these. */
module.exports = {
  id: "109_market_order_events",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS market_order_events (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, kind TEXT NOT NULL, from_status TEXT, to_status TEXT, actor_id TEXT, reason TEXT, meta TEXT NOT NULL DEFAULT '{}', ikey TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS market_order_events_ikey ON market_order_events(ikey);
CREATE INDEX IF NOT EXISTS market_order_events_order ON market_order_events(order_id, created_at)`);
  },
  async down(db, exec) {
    for (const i of ["market_order_events_order", "market_order_events_ikey"]) await exec(`DROP INDEX IF EXISTS ${i}`);
    await exec("DROP TABLE IF EXISTS market_order_events");
  }
};
