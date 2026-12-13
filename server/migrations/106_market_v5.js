/* 106 — v2.201 «السوق v5 · المرحلة ١». PURELY ADDITIVE: new tables only, no existing column, row or index changes.
 * market_banners        admin-run promo banners on the market home (image, title, link, start / end, order, on / off, season tag).
 * market_variants       a listing's options (size / colour / capacity) with their own stock and an optional price delta (Pi units).
 * market_order_meta     what an order carried besides the listing: the chosen variant and a snapshot of the shipping address.
 * market_listing_media  an optional short product video (an uploaded media id, or an https link opened outside the app).
 * market_review_photos  photos a buyer attached to their review (media ids, in order).
 * market_watch          «نبّهني»: tell me when this listing's price drops / it is back in stock (without saving it).
 * market_views          who opened a listing recently (user id or an anonymous hash) → the honest «N يشاهدونه الآن».
 * market_cart           a buyer's cart lines (listing + variant + qty); market_cart_state: when it last changed / was reminded.
 * market_addresses      a buyer's saved shipping addresses (quick pick at checkout). */
module.exports = {
  id: "106_market_v5",
  async up(db, exec) {
    await exec(`
CREATE TABLE IF NOT EXISTS market_banners (id TEXT PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT, image TEXT, link TEXT, season TEXT, position INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, starts_at TEXT, ends_at TEXT, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_banners_pos ON market_banners(active, position);
CREATE TABLE IF NOT EXISTS market_variants (id TEXT PRIMARY KEY, listing_id TEXT NOT NULL, label TEXT NOT NULL, attrs TEXT NOT NULL DEFAULT '{}', stock INTEGER NOT NULL DEFAULT 0, price_delta BIGINT NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_variants_listing ON market_variants(listing_id, position);
CREATE TABLE IF NOT EXISTS market_order_meta (order_id TEXT PRIMARY KEY, variant_id TEXT, variant_label TEXT, ship_to TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS market_listing_media (listing_id TEXT PRIMARY KEY, video_media TEXT, video_url TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS market_review_photos (review_id TEXT NOT NULL, media_id TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (review_id, media_id));
CREATE TABLE IF NOT EXISTS market_watch (user_id TEXT NOT NULL, listing_id TEXT NOT NULL, price_at BIGINT NOT NULL, want_price INTEGER NOT NULL DEFAULT 1, want_stock INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, PRIMARY KEY (user_id, listing_id));
CREATE INDEX IF NOT EXISTS market_watch_listing ON market_watch(listing_id);
CREATE TABLE IF NOT EXISTS market_views (listing_id TEXT NOT NULL, viewer TEXT NOT NULL, seen_at TEXT NOT NULL, PRIMARY KEY (listing_id, viewer));
CREATE INDEX IF NOT EXISTS market_views_seen ON market_views(seen_at);
CREATE TABLE IF NOT EXISTS market_cart (user_id TEXT NOT NULL, listing_id TEXT NOT NULL, variant_id TEXT NOT NULL DEFAULT '', qty INTEGER NOT NULL DEFAULT 1, added_at TEXT NOT NULL, PRIMARY KEY (user_id, listing_id, variant_id));
CREATE TABLE IF NOT EXISTS market_cart_state (user_id TEXT PRIMARY KEY, changed_at TEXT NOT NULL, reminded_at TEXT);
CREATE TABLE IF NOT EXISTS market_addresses (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT, name TEXT NOT NULL, phone TEXT, city TEXT NOT NULL, district TEXT, street TEXT, notes TEXT, is_default INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS market_addresses_user ON market_addresses(user_id)`);
  },
  async down(db, exec) {
    for (const i of ["market_addresses_user", "market_views_seen", "market_watch_listing", "market_variants_listing", "market_banners_pos"]) await exec(`DROP INDEX IF EXISTS ${i}`);
    for (const t of ["market_addresses", "market_cart_state", "market_cart", "market_views", "market_watch", "market_review_photos", "market_listing_media", "market_order_meta", "market_variants", "market_banners"]) await exec(`DROP TABLE IF EXISTS ${t}`);
  }
};
