/* v2.176 «أبواب الاكتشاف» (Explore phase 6, mockup A): the live hints on the five doors of Explore and their hub pages
 * (#/explore/door/<theme>). Explore is a discovery layer: the hub links to each page's own route and copies nothing.
 * • GET /api/explore/doors — members only. Small, cheap counts read from the pages' own tables, one number (or a tag) per page:
 *   new open jobs (7 days), new published courses / knowledge articles / exams (14 days), open mentors, study sessions in the next
 *   24 hours, live public rooms (never study or mentoring rooms), upcoming events in the next 7 days that the member may see (the
 *   events service's own visibility rule), live charity campaigns, approved places added this week, the member's own places,
 *   the running video challenge's tag, open fund rounds, new market listings (7 days), new digital products (14 days), local
 *   businesses that accept Pi. A count that is zero or whose table is missing is left out, so the client hides that hint.
 *   Never a price or an amount. Rate limit: explore_read. */
const { E } = require("../lib/core");

const DAY = 864e5;

module.exports = (ctx) => {
  const { db, rl } = ctx;
  const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
  const ahead = (d) => new Date(Date.now() + d * DAY).toISOString();
  const one = async (sql, args = []) => { try { const r = await db.get(sql, args); return Number(r && r.n) || 0; } catch { return 0; } };

  async function events(uid) {
    try {
      const rows = await db.all("SELECT * FROM events WHERE status='upcoming' AND starts_at >= $1 AND starts_at <= $2 ORDER BY starts_at LIMIT 300", [new Date().toISOString(), ahead(7)]);
      if (!rows.length) return 0;
      return (await ctx.services.communities.visibleEvents(rows, uid)).length;
    } catch { return 0; }
  }
  async function challenge() {
    try {
      const t = new Date().toISOString();
      const r = await db.get("SELECT tag FROM clip_challenges WHERE status='active' AND starts_at <= $1 AND ends_at > $1 ORDER BY starts_at DESC LIMIT 1", [t]);
      return r && r.tag ? String(r.tag).replace(/^#/, "").slice(0, 40) : null;
    } catch { return null; }
  }

  async function doors(user) {
    const uid = user.id;
    const [jobs, courses, mentors, knowledge, exams, study, rooms, ev, giving, cities, places, tag, fund, market, digital, biz] = await Promise.all([
      one("SELECT COUNT(*) n FROM jobs WHERE status='open' AND COALESCE(published_at, created_at) >= $1", [ago(7)]),
      one("SELECT COUNT(*) n FROM courses WHERE status='published' AND COALESCE(published_at, created_at) >= $1", [ago(14)]),
      one("SELECT COUNT(*) n FROM mentor_profiles WHERE open=1 AND status='active' AND user_id<>$1", [uid]),
      one("SELECT COUNT(*) n FROM kb_articles WHERE status='published' AND COALESCE(published_at, created_at) >= $1", [ago(14)]),
      one("SELECT COUNT(*) n FROM exams WHERE status='published' AND COALESCE(published_at, created_at) >= $1", [ago(14)]),
      one("SELECT COUNT(*) n FROM study_sessions WHERE status='scheduled' AND starts_at >= $1 AND starts_at <= $2", [new Date().toISOString(), ahead(1)]),
      one("SELECT COUNT(*) n FROM rooms r WHERE r.status='live' AND NOT EXISTS (SELECT 1 FROM study_sessions s WHERE s.room_id=r.id) AND NOT EXISTS (SELECT 1 FROM mentor_sessions ms WHERE ms.room_id=r.id)"),
      events(uid),
      one("SELECT COUNT(*) n FROM charity_campaigns WHERE status='live'"),
      one("SELECT COUNT(*) n FROM places WHERE status='approved' AND created_at >= $1", [ago(7)]),
      one("SELECT COUNT(*) n FROM places WHERE submitted_by=$1 AND status<>'rejected'", [uid]),
      challenge(),
      one("SELECT COUNT(*) n FROM fund_rounds WHERE status='open'"),
      one("SELECT COUNT(*) n FROM market_listings WHERE status='active' AND created_at >= $1", [ago(7)]),
      one("SELECT COUNT(*) n FROM digital_products WHERE status='active' AND created_at >= $1", [ago(14)]),
      one("SELECT COUNT(*) n FROM businesses WHERE accepts_pi=1"),
    ]);
    const raw = { jobs, courses, mentors, knowledge, exams, study, rooms, events: ev, giving, cities, places, fund, market, digital, biz };
    const hints = {};
    for (const [k, n] of Object.entries(raw)) if (n > 0) hints[k] = { n };
    if (tag) hints["clips/challenges"] = { tag };
    return { hints, at: new Date().toISOString() };
  }

  const r = ctx.router, AU = ctx.requireUser;
  r.get("/api/explore/doors", AU(async (req) => { if (!rl.hit("explore_read", req.user.id)) throw E.rate(); return doors(req.user); }));
  return { doors };
};
