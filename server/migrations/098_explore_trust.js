/* 098 — v2.174 «استكشف — تطبيقات وتجّار + مركز الأمان» (Explore phase 4, mockup A «سوق الثقة»):
 * • explore_apps: Pi apps Explore spotlights (name AR/EN, category, one line, about, glyph + two colours for the duotone tile,
 *   cover / photos by album key, link out, developer, pioneers using it and gained this week, verified, listed / hidden).
 * • explore_merchants: verified merchants (name, owner, city, category, about, photos, the member it belongs to, active since,
 *   completed orders carried over at verification, listed / hidden).
 * • explore_trust_signals: what staff verified about an app or a merchant (identity, commercial record, developer review…).
 * • explore_trust_reviews: one review per member per app / merchant (stars + text).
 * • explore_scam_list: links and usernames confirmed as scams («احتيال معروف») or flagged («مشبوه»), with their reasons.
 * • explore_scam_reports: «بلّغ عن احتيال» — type, link / username, note, optional screenshot, hide-my-name, the moderation state.
 * • explore_scam_alerts: «تنبيهات احتيال» cards (title, how it works, how to protect yourself — Arabic + English).
 * • explore_shield: «درع الرائد» — the checklist items a member completed (and the alerts they read).
 * Additive only: eight new tables + indexes; nothing existing is renamed, retyped, dropped or rewritten; no backfill.
 * IF NOT EXISTS makes a re-run a no-op; down() drops only what this file created. No prices anywhere. */
module.exports = {
  id: "098_explore_trust",
  async up(db, exec) {
    await exec(`CREATE TABLE IF NOT EXISTS explore_apps (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_en TEXT, cat TEXT NOT NULL, line TEXT, line_en TEXT, about TEXT, about_en TEXT, glyph TEXT, c1 TEXT, c2 TEXT, cover TEXT, photos {JSON}, url TEXT, developer TEXT, developer_name TEXT, developer_name_en TEXT, pioneers INTEGER NOT NULL DEFAULT 0, pioneers_week INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'listed', since {TS}, created_at {TS} NOT NULL, updated_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS explore_apps_cat ON explore_apps(status, cat);
CREATE TABLE IF NOT EXISTS explore_merchants (id TEXT PRIMARY KEY, name TEXT NOT NULL, name_en TEXT, owner_name TEXT, owner_name_en TEXT, user_id TEXT, city TEXT, city_en TEXT, cat TEXT NOT NULL, cat_label TEXT, cat_label_en TEXT, about TEXT, about_en TEXT, cover TEXT, cover_pos TEXT, photos {JSON}, orders INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'listed', since {TS}, created_at {TS} NOT NULL, updated_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS explore_merchants_cat ON explore_merchants(status, cat);
CREATE TABLE IF NOT EXISTS explore_trust_signals (kind TEXT NOT NULL, ref TEXT NOT NULL, signal TEXT NOT NULL, score INTEGER NOT NULL, note TEXT, note_en TEXT, by_user TEXT, at {TS} NOT NULL, PRIMARY KEY (kind, ref, signal));
CREATE TABLE IF NOT EXISTS explore_trust_reviews (kind TEXT NOT NULL, ref TEXT NOT NULL, user_id TEXT NOT NULL, stars INTEGER NOT NULL, text TEXT, status TEXT NOT NULL DEFAULT 'shown', created_at {TS} NOT NULL, PRIMARY KEY (kind, ref, user_id));
CREATE TABLE IF NOT EXISTS explore_trust_tallies (kind TEXT NOT NULL, ref TEXT NOT NULL, reviews INTEGER NOT NULL DEFAULT 0, stars_sum INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (kind, ref));
CREATE TABLE IF NOT EXISTS explore_scam_list (target TEXT PRIMARY KEY, type TEXT NOT NULL, verdict TEXT NOT NULL, reasons {JSON}, source TEXT, added_by TEXT, created_at {TS} NOT NULL, updated_at {TS} NOT NULL);
CREATE TABLE IF NOT EXISTS explore_scam_reports (id TEXT PRIMARY KEY, ref INTEGER NOT NULL, user_id TEXT NOT NULL, type TEXT NOT NULL, target TEXT NOT NULL, raw TEXT, note TEXT, shot TEXT, anon INTEGER NOT NULL DEFAULT 0, subject_kind TEXT, subject_id TEXT, status TEXT NOT NULL DEFAULT 'open', handled_by TEXT, handled_at {TS}, created_at {TS} NOT NULL);
CREATE INDEX IF NOT EXISTS explore_scam_reports_status ON explore_scam_reports(status, created_at);
CREATE INDEX IF NOT EXISTS explore_scam_reports_target ON explore_scam_reports(target);
CREATE TABLE IF NOT EXISTS explore_scam_alerts (id TEXT PRIMARY KEY, tag TEXT NOT NULL, title TEXT NOT NULL, title_en TEXT, how TEXT NOT NULL, how_en TEXT, tips {JSON}, img TEXT, color TEXT, status TEXT NOT NULL DEFAULT 'published', created_by TEXT, created_at {TS} NOT NULL);
CREATE TABLE IF NOT EXISTS explore_shield (user_id TEXT NOT NULL, item TEXT NOT NULL, at {TS} NOT NULL, PRIMARY KEY (user_id, item))`);
  },
  async down(db, exec) {
    await exec("DROP TABLE IF EXISTS explore_shield; DROP TABLE IF EXISTS explore_scam_alerts; DROP INDEX IF EXISTS explore_scam_reports_target; DROP INDEX IF EXISTS explore_scam_reports_status; DROP TABLE IF EXISTS explore_scam_reports; DROP TABLE IF EXISTS explore_scam_list; DROP TABLE IF EXISTS explore_trust_tallies; DROP TABLE IF EXISTS explore_trust_reviews; DROP TABLE IF EXISTS explore_trust_signals; DROP INDEX IF EXISTS explore_merchants_cat; DROP TABLE IF EXISTS explore_merchants; DROP INDEX IF EXISTS explore_apps_cat; DROP TABLE IF EXISTS explore_apps");
  }
};
