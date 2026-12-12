/* 104 — v2.197 «السوق بلس»: buyer and seller extras. PURELY ADDITIVE: new tables only, no existing column, row or index changes.
 * market_saves          a buyer's saved listings (المفضلة) with the price when saved → price-drop / back-in-stock alerts.
 * market_follows        a buyer follows a seller's store → alert on every new listing.
 * market_offers         «قدّم عرضاً»: pending | accepted | declined | countered | withdrawn | used. An accepted offer lets that buyer
 *                       order one piece at the agreed price until expires_at (48 h).
 * market_questions      public questions under a listing; the seller answers; hidden by the seller or staff.
 * market_saved_searches a buyer's saved search (text, category, max price, city) → alert on a matching new listing.
 * market_stores         a seller's store profile (tagline, about, accent) and their quick replies.
 * market_sales          a timed discount on a listing: the price before the sale and when the sale ends (price restored after).
 * market_buyer_reviews  the seller rates the buyer after a completed order (1–5, optional text). */
module.exports = {
  id: "104_market_plus",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS market_saves (user_id TEXT NOT NULL, listing_id TEXT NOT NULL, price_at BIGINT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, listing_id));
CREATE INDEX IF NOT EXISTS market_saves_listing ON market_saves(listing_id);
CREATE TABLE IF NOT EXISTS market_follows (user_id TEXT NOT NULL, seller_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, seller_id));
CREATE INDEX IF NOT EXISTS market_follows_seller ON market_follows(seller_id);
CREATE TABLE IF NOT EXISTS market_offers (id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, buyer_id TEXT NOT NULL, seller_id TEXT NOT NULL, price BIGINT NOT NULL, counter BIGINT, note TEXT, status TEXT NOT NULL DEFAULT 'pending', expires_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_offers_listing ON market_offers(listing_id, buyer_id);
CREATE INDEX IF NOT EXISTS market_offers_seller ON market_offers(seller_id, status);
CREATE TABLE IF NOT EXISTS market_questions (id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, asker_id TEXT NOT NULL, seller_id TEXT NOT NULL, text TEXT NOT NULL, answer TEXT, answered_at TEXT, hidden INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_questions_listing ON market_questions(listing_id, created_at);
CREATE TABLE IF NOT EXISTS market_saved_searches (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, q TEXT, category TEXT, max_price BIGINT, city TEXT, created_at TEXT NOT NULL, last_hit_at TEXT);
CREATE INDEX IF NOT EXISTS market_saved_searches_user ON market_saved_searches(user_id);
CREATE TABLE IF NOT EXISTS market_stores (user_id TEXT PRIMARY KEY, tagline TEXT, about TEXT, accent TEXT, replies TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS market_sales (listing_id TEXT PRIMARY KEY, old_price BIGINT NOT NULL, ends_at TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS market_buyer_reviews (order_id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, buyer_id TEXT NOT NULL, rating INTEGER NOT NULL, text TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_buyer_reviews_buyer ON market_buyer_reviews(buyer_id)`);
  },
  async down(db, exec) {
    for (const i of ["market_buyer_reviews_buyer", "market_saved_searches_user", "market_questions_listing", "market_offers_seller", "market_offers_listing", "market_follows_seller", "market_saves_listing"]) await exec(`DROP INDEX IF EXISTS ${i}`);
    for (const t of ["market_buyer_reviews", "market_sales", "market_stores", "market_saved_searches", "market_questions", "market_offers", "market_follows", "market_saves"]) await exec(`DROP TABLE IF EXISTS ${t}`);
  }
};
