/* 105 — v2.198 «متجري العالمي»: store design + store visits. PURELY ADDITIVE: new tables only, no existing column, row or index changes.
 * market_store_design  a seller's storefront design as one validated JSON document (theme, sections order + visibility, banner / logo
 *                      media ids, announcement bar, featured listings, collections, FAQ, policies, hours, vacation mode, store coupons).
 *                      Validated and size-capped in services/market-store.js before it is written.
 * market_store_views   storefront visits per seller per day (the seller's own visits are not counted) → store stats. */
module.exports = {
  id: "105_market_store",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS market_store_design (user_id TEXT PRIMARY KEY, design TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS market_store_views (user_id TEXT NOT NULL, day TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, day))`);
  },
  async down(db, exec) {
    for (const t of ["market_store_views", "market_store_design"]) await exec(`DROP TABLE IF EXISTS ${t}`);
  }
};
