/* 097 — v2.173 «استكشف — ملفات الأسبوع» (Explore phase 3, mockup A «رف المجلة»):
 * • explore_collections: one weekly collection («ملف الأسبوع») — an ISO week (`2026-W49`, Riyadh time), editorial («منتقى بعناية»,
 *   made by staff) or auto («جمعناه لك», built from the week's strong and rising topics), draft / published, title (Arabic +
 *   optional English), topic, colour, cover picture, the editor and their note.
 * • explore_collection_chapters: the collection's pages in order — a story (post), a pioneer spotlight (member), a pull-quote or a
 *   full-bleed photo — with their own small data (quote text, caption, facts…).
 * • explore_collection_follows: members who follow a collection (notified when stories are added).
 * • explore_collection_saves: collections a member saved («محفوظاتي» in the archive — not the saved-posts page).
 * • explore_collection_reads: who opened a collection and the last page they reached (the reader count and «resume»).
 * Additive only: five new tables + one index. Nothing existing is renamed, retyped, dropped or rewritten; no backfill.
 * IF NOT EXISTS makes a re-run a no-op; down() drops only what this file created. */
module.exports = {
  id: "097_explore_collections",
  async up(db, exec) {
    await exec(`CREATE TABLE IF NOT EXISTS explore_collections (id TEXT PRIMARY KEY, week TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, title TEXT NOT NULL, title_en TEXT, topic TEXT, color TEXT, cover TEXT, cover_pos TEXT, note TEXT, note_en TEXT, editor TEXT, data {JSON}, created_by TEXT, created_at {TS} NOT NULL, updated_at {TS} NOT NULL, published_at {TS});
CREATE INDEX IF NOT EXISTS explore_collections_week ON explore_collections(week, status);
CREATE TABLE IF NOT EXISTS explore_collection_chapters (collection_id TEXT NOT NULL, idx INTEGER NOT NULL, type TEXT NOT NULL, ref TEXT, data {JSON}, added_at {TS} NOT NULL, PRIMARY KEY (collection_id, idx));
CREATE TABLE IF NOT EXISTS explore_collection_follows (user_id TEXT NOT NULL, collection_id TEXT NOT NULL, at {TS} NOT NULL, PRIMARY KEY (user_id, collection_id));
CREATE TABLE IF NOT EXISTS explore_collection_saves (user_id TEXT NOT NULL, collection_id TEXT NOT NULL, at {TS} NOT NULL, PRIMARY KEY (user_id, collection_id));
CREATE TABLE IF NOT EXISTS explore_collection_reads (user_id TEXT NOT NULL, collection_id TEXT NOT NULL, page INTEGER NOT NULL, at {TS} NOT NULL, PRIMARY KEY (user_id, collection_id))`);
  },
  async down(db, exec) {
    await exec("DROP TABLE IF EXISTS explore_collection_reads; DROP TABLE IF EXISTS explore_collection_saves; DROP TABLE IF EXISTS explore_collection_follows; DROP TABLE IF EXISTS explore_collection_chapters; DROP INDEX IF EXISTS explore_collections_week; DROP TABLE IF EXISTS explore_collections");
  }
};
