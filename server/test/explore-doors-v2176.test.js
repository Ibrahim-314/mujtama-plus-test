/* v2.176 «استكشف — أبواب الاكتشاف» (services/explore-doors.js).
 * • GET /api/explore/doors — members only; live hints read from the pages' own tables: live public rooms (never study or
 *   mentoring rooms, never ended ones), upcoming events in the next 7 days the member may see (private-community events stay
 *   out), new published courses (14 days), open mentors, the running video challenge's tag, the member's own places, new
 *   market listings; zero counts are left out so the client hides that hint; never a price or an amount.
 * Runs on SQLite and on PostgreSQL (TEST_DATABASE_URL). */
process.env.SMTP_URL = "memory:";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
let H, db, V, O; const iso = (ms) => new Date(Date.now() + ms).toISOString(), DAY = 864e5;
const mk = async (handle, name) => {
  H.app.ctx.rl.w.clear(); const c = new H.Client();
  await c.req("POST", "/api/auth/register", { name: name || "عضو " + handle, handle, password: "secret123" });
  c.id = (await c.req("GET", "/api/me")).user.id; return c;
};
const call = async (c, m, p, b) => { H.app.ctx.rl.w.clear(); return c.req(m, p, b); };
const PRICE = /\d\s*(Pi|π|ر\.?\s?س|SAR|ريال|\$)|(Pi|π|\$)\s*\d|price|سعر|amount|budget|goal/i;

test.before(async () => {
  H = await boot(); db = H.app.ctx.db;
  await mk("xd_first", "أول حساب");
  V = await mk("xd_viewer", "ريم"); O = await mk("xd_org", "منظّم");
});
test.after(() => H.app.close());

test("guests get 401; an empty app has no hints (no invented numbers)", async () => {
  const g = new H.Client();
  assert.equal((await g.req("GET", "/api/explore/doors")).status, 401, "guest refused");
  const d = await call(V, "GET", "/api/explore/doors");
  assert.equal(typeof d.hints, "object");
  for (const k of ["rooms", "events", "courses", "market", "places"]) assert.equal(d.hints[k], undefined, k + " has no data → no hint");
});

test("counts come from the pages' own tables and respect each page's rules", async () => {
  // rooms: two live public rooms, one ended, one study room
  for (const [id, st] of [["xr1", "live"], ["xr2", "live"], ["xr3", "ended"], ["xr4", "live"]]) await db.run("INSERT INTO rooms(id,host,title,topic,status,started_at) VALUES($1,$2,$3,'dev',$4,$5)", [id, O.id, "غرفة " + id, st, iso(-60e3)]);
  await db.run("INSERT INTO communities(id,name,descr,owner,created_at) VALUES('xd_c1','حلقة','',$1,$2)", [O.id, iso(-DAY)]).catch(() => null);
  await db.run("INSERT INTO study_sessions(id,community_id,title,starts_at,status,room_id,created_by,created_at) VALUES('xs1','xd_c1','جلسة',$1,'live','xr4',$2,$3)", [iso(-60e3), O.id, iso(-DAY)]).catch(async () => {
    await db.run("INSERT INTO study_sessions(id,community_id,title,starts_at,status,room_id,created_by) VALUES('xs1','xd_c1','جلسة',$1,'live','xr4',$2)", [iso(-60e3), O.id]);
  });
  // events: two upcoming this week (public), one far away
  for (const [id, at] of [["xe1", DAY], ["xe2", 3 * DAY], ["xe3", 20 * DAY]]) await db.run("INSERT INTO events(id,name,descr,starts_at,place,organizer,status,created_at) VALUES($1,$2,'',$3,'جدة',$4,'upcoming',$5)", [id, "فعالية " + id, iso(at), O.id, iso(-DAY)]);
  // a place the viewer added
  await db.run("INSERT INTO places(id,name,category,lat,lng,geohash,city,status,submitted_by,created_at,updated_at) VALUES('xp1','مقهى','cafe',21.5,39.2,'sgc','جدة','approved',$1,$2,$2)", [V.id, iso(-DAY)]);
  // a running video challenge
  await db.run("INSERT INTO clip_challenges(id,title,tag,body,starts_at,ends_at,status,created_by,created_at,updated_at) VALUES('xc1','قهوتي','قهوتي','',$1,$2,'active',$3,$1,$1)", [iso(-DAY), iso(5 * DAY), O.id]);

  const d = await call(V, "GET", "/api/explore/doors");
  assert.deepEqual(d.hints.rooms, { n: 2 }, "live public rooms only (ended and study rooms stay out)");
  assert.deepEqual(d.hints.events, { n: 2 }, "the next 7 days only");
  assert.deepEqual(d.hints.places, { n: 1 }, "the viewer's own places");
  assert.deepEqual(d.hints.cities, { n: 1 }, "approved places added this week");
  assert.deepEqual(d.hints["clips/challenges"], { tag: "قهوتي" });
  assert.doesNotMatch(JSON.stringify(d), PRICE, "never a price or an amount");
});

test("private-community events the member may not see are not counted", async () => {
  const before = (await call(V, "GET", "/api/explore/doors")).hints.events?.n || 0;
  const ok = await db.run("INSERT INTO communities(id,name,descr,owner,type,created_at) VALUES('xd_priv','سرّي','',$1,'private',$2)", [O.id, iso(-DAY)]).then(() => true, () => false);
  assert.ok(ok);
  await db.run("INSERT INTO events(id,name,descr,starts_at,place,organizer,community,status,created_at) VALUES('xe_priv','خاصة','',$1,'جدة',$2,'xd_priv','upcoming',$3)", [iso(2 * DAY), O.id, iso(-DAY)]);
  const after = (await call(V, "GET", "/api/explore/doors")).hints.events?.n || 0;
  const seen = await H.app.ctx.services.communities.canSeeEvent(await db.get("SELECT * FROM events WHERE id='xe_priv'"), V.id);
  assert.equal(after, before + (seen ? 1 : 0));
});
