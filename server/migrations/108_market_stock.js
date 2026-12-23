/* 108 — v2.211 «السوق M5-4 · المخزون». PURELY ADDITIVE: one new table + two nullable columns + indexes; nothing is renamed, dropped or
 * rewritten and no existing row is touched (no default quantity, no back-filled history).
 *   market_stock_moves     one row per stock change of a product (variant_id NULL) or of one of its options (variant_id set), written in
 *                          the SAME transaction as the quantity change it describes: kind (init · adjust_add · adjust_remove · adjust_set ·
 *                          reserve · release · restock_refund · restock_return · refund_no_restock · late_reserve · oversold), delta,
 *                          qty_before → qty_after (NULL only while the row is being claimed inside its transaction), reason, the order or
 *                          request it belongs to (ref_type / ref_id), who did it (actor_id; NULL = the system) and ikey — UNIQUE, so the same
 *                          operation (a retried request, a repeated payment callback) can never move the stock twice.
 *   market_listings  + low_stock_at   the seller's own low-stock threshold for the product (NULL → the default, 3)
 *   market_variants  + low_stock_at   the same for one option (NULL → the product's threshold, then the default)
 * down() removes exactly these. */
async function columns(db, table) {
  try {
    if (db.dialect === "postgres") return (await db.all("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name=$1", [table])).map((r) => r.name);
    return (await db.all(`PRAGMA table_info(${table})`)).map((r) => r.name);
  } catch { return []; }
}
const ADD = [["market_listings", "low_stock_at", "INTEGER"], ["market_variants", "low_stock_at", "INTEGER"]];
module.exports = {
  id: "108_market_stock",
  async up(db, exec) {
    for (const [t, c, type] of ADD) if (!(await columns(db, t)).includes(c)) await exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
    await exec(`
CREATE TABLE IF NOT EXISTS market_stock_moves (id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, variant_id TEXT, seller_id TEXT NOT NULL, kind TEXT NOT NULL, delta INTEGER NOT NULL DEFAULT 0, qty_before INTEGER, qty_after INTEGER, reason TEXT, ref_type TEXT, ref_id TEXT, actor_id TEXT, ikey TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS market_stock_moves_ikey ON market_stock_moves(ikey);
CREATE INDEX IF NOT EXISTS market_stock_moves_listing ON market_stock_moves(listing_id, created_at);
CREATE INDEX IF NOT EXISTS market_stock_moves_seller ON market_stock_moves(seller_id, created_at);
CREATE INDEX IF NOT EXISTS market_stock_moves_ref ON market_stock_moves(ref_type, ref_id)`);
  },
  async down(db, exec) {
    for (const i of ["market_stock_moves_ref", "market_stock_moves_seller", "market_stock_moves_listing", "market_stock_moves_ikey"]) await exec(`DROP INDEX IF EXISTS ${i}`);
    await exec("DROP TABLE IF EXISTS market_stock_moves");
    for (const [t, c] of [...ADD].reverse()) if ((await columns(db, t)).includes(c)) await exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  }
};
