/* 095 — v2.171 «استكشف — ألبوم مشرق»: the pioneer guide («دليل الرائد») progress, one row per finished step per member.
 * Additive only: one new table + its primary key. Nothing existing is renamed, retyped, dropped or rewritten; no backfill
 * (steps a member already did — a photo, three followed topics, a community, a first post — are detected at read time and
 * written here then). IF NOT EXISTS makes a re-run a no-op; down() drops only what this file created. */
module.exports = {
  id: "095_explore_guide",
  async up(db, exec) {
    await exec(`CREATE TABLE IF NOT EXISTS explore_guide (user_id TEXT NOT NULL, step TEXT NOT NULL, done_at {TS} NOT NULL, PRIMARY KEY (user_id, step))`);
  },
  async down(db, exec) {
    await exec("DROP TABLE IF EXISTS explore_guide");
  }
};
