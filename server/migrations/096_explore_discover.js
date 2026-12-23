/* 096 — v2.172 «استكشف — بطاقات الاكتشاف ومجرّة المواضيع» (Explore phase 2, mockup A):
 * • explore_feedback: the member's answer to one discovery card (a pioneer, a topic or a community) — follow / later /
 *   not_interested, the card's topics (what the deck learns from) and when. One row per member per card; a later answer
 *   replaces the earlier one.
 * • explore_topic_prefs: topics (or trending tags) the member pinned or hid in «مجرّة المواضيع». One row per member per topic.
 * Additive only: two new tables + one index. Nothing existing is renamed, retyped, dropped or rewritten; no backfill.
 * IF NOT EXISTS makes a re-run a no-op; down() drops only what this file created. */
module.exports = {
  id: "096_explore_discover",
  async up(db, exec) {
    await exec(`CREATE TABLE IF NOT EXISTS explore_feedback (user_id TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, action TEXT NOT NULL, topics {JSON}, at {TS} NOT NULL, PRIMARY KEY (user_id, kind, ref));
CREATE INDEX IF NOT EXISTS explore_feedback_at ON explore_feedback(user_id, at);
CREATE TABLE IF NOT EXISTS explore_topic_prefs (user_id TEXT NOT NULL, slug TEXT NOT NULL, state TEXT NOT NULL, at {TS} NOT NULL, PRIMARY KEY (user_id, slug))`);
  },
  async down(db, exec) {
    await exec("DROP INDEX IF EXISTS explore_feedback_at; DROP TABLE IF EXISTS explore_feedback; DROP TABLE IF EXISTS explore_topic_prefs");
  }
};
