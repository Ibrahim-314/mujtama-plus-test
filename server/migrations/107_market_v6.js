/* 107 — v2.202 «السوق v6 · المرحلتان ٢ و٣». PURELY ADDITIVE: new tables only, no existing column, row or index changes.
 * market_order_progress  the seller's «جاري التجهيز» mark on a paid order (the visual timeline مدفوع ← تجهيز ← شُحن ← وصل; the other
 *                        steps are the order's own paid_at / shipped_at / delivered_at, untouched).
 * market_returns         a buyer's return request on a delivered / completed order: reason, details, photos (media ids), status
 *                        requested → accepted | rejected → sent_back → received → closed (records only — no money moves here).
 * market_visits          product page visits per listing per day per traffic source (the seller's own visits are not counted)
 *                        → seller dashboard charts, conversion and «مصادر الزيارات».
 * market_schedule        a draft listing the seller asked to publish at a given time (published by a leased scheduler job).
 * market_store_profile   the seller's story («من نحن»: story, founded year, city) and the unique short link slug (/s/<slug>). */
module.exports = {
  id: "107_market_v6",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS market_order_progress (order_id TEXT PRIMARY KEY, preparing_at TEXT, note TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS market_returns (id TEXT PRIMARY KEY, order_id TEXT NOT NULL UNIQUE, buyer_id TEXT NOT NULL, seller_id TEXT NOT NULL, reason TEXT NOT NULL, details TEXT, photos TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'requested', seller_note TEXT, admin_note TEXT, tracking TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_returns_seller ON market_returns(seller_id, status);
CREATE TABLE IF NOT EXISTS market_visits (listing_id TEXT NOT NULL, seller_id TEXT NOT NULL, day TEXT NOT NULL, src TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (listing_id, day, src));
CREATE INDEX IF NOT EXISTS market_visits_seller ON market_visits(seller_id, day);
CREATE TABLE IF NOT EXISTS market_schedule (listing_id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, publish_at TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_schedule_at ON market_schedule(publish_at);
CREATE TABLE IF NOT EXISTS market_store_profile (user_id TEXT PRIMARY KEY, slug TEXT UNIQUE, story TEXT, founded INTEGER, city TEXT, updated_at TEXT NOT NULL)`);
  },
  async down(db, exec) {
    for (const i of ["market_schedule_at", "market_visits_seller", "market_returns_seller"]) await exec(`DROP INDEX IF EXISTS ${i}`);
    for (const t of ["market_store_profile", "market_schedule", "market_visits", "market_returns", "market_order_progress"]) await exec(`DROP TABLE IF EXISTS ${t}`);
  }
};
