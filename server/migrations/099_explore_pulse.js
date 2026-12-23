/* 099 — v2.175 «استكشف — نبض الآن» (Explore phase 5, mockup A): live rooms + pioneer events on Explore, «صمّم استكشافك».
 * • explore_taste: how the member tuned Explore's own order («صمّم استكشافك»): the level per content type (rooms, meetups,
 *   online sessions, success stories: -1 أقل / 0 عادي / 1 أكثر), «لك اليوم» on/off, and the topic nudges left by
 *   «أكثر من هذا» / «أقل من هذا». The picked interests themselves are the phase-2 pins (explore_topic_prefs) — not copied here.
 * • explore_event_reminders: the reminder time a member chose for an event from Explore («قبل يوم / قبل ساعة / عند البدء»);
 *   the reminder itself is the event's own «reminder» RSVP (event_rsvps) and the events service sends it.
 * • explore_event_art: how Explore draws an existing event (cover photo by album key, topic, an agenda) — staff / demo only;
 *   the event, its RSVPs, tickets and page stay in the events tables.
 * Additive only: three new tables; nothing existing is renamed, retyped, dropped or rewritten; no backfill.
 * IF NOT EXISTS makes a re-run a no-op; down() drops only what this file created. No prices anywhere. */
module.exports = {
  id: "099_explore_pulse",
  async up(db, exec) {
    await exec(`CREATE TABLE IF NOT EXISTS explore_taste (user_id TEXT PRIMARY KEY, levels {JSON}, foryou INTEGER NOT NULL DEFAULT 1, nudges {JSON}, updated_at {TS} NOT NULL);
CREATE TABLE IF NOT EXISTS explore_event_reminders (event_id TEXT NOT NULL, user_id TEXT NOT NULL, lead TEXT NOT NULL, sent_at {TS}, at {TS} NOT NULL, PRIMARY KEY (event_id, user_id));
CREATE TABLE IF NOT EXISTS explore_event_art (event_id TEXT PRIMARY KEY, cover TEXT, topic TEXT, agenda {JSON}, updated_at {TS} NOT NULL)`);
  },
  async down(db, exec) {
    await exec("DROP TABLE IF EXISTS explore_event_art; DROP TABLE IF EXISTS explore_event_reminders; DROP TABLE IF EXISTS explore_taste");
  }
};
