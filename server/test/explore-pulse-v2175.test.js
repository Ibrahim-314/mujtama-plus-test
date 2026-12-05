/* v2.175 «استكشف — نبض الآن» (services/explore-pulse.js, migration 099).
 * • GET /api/explore/now — members only; the live strip is built from the app's own live rooms (listeners, hosts) and events
 *   happening right now (in person / online); ended rooms, blocked hosts and private-community events stay out; upcoming events
 *   with attendee faces, people you follow who are going, your ticket and reminder, «ليش أشوف هذا؟» reasons; «لك اليوم» off →
 *   by date; the levels of «صمّم استكشافك» reorder the sections and the shelf.
 * • GET /api/explore/now/event/:id — agenda, place, .ics link of the events service; 404 when the member may not see it.
 * • PUT / DELETE /api/explore/taste — validation, picks become the phase-2 pins (no second store), reset.
 * • POST /api/explore/now/nudge — «أكثر / أقل من هذا» moves the topic.
 * • PUT /api/explore/now/event/:id/remind — the event's own «reminder» RSVP + the chosen time; the events service honours it
 *   (day / hour), «عند البدء» goes out once through the notifications service (`event_starting`).
 * • «سأحضر» stays the events service's own ticket; migration 099 additive and reversible; no prices of any kind.
 * Runs on SQLite and on PostgreSQL (TEST_DATABASE_URL). */
process.env.SMTP_URL = "memory:";
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
let H, db, V, F, B, O; const iso = (ms) => new Date(Date.now() + ms).toISOString(), HR = 3600e3, DAY = 864e5;
const mk = async (handle, name) => {
  H.app.ctx.rl.w.clear(); const c = new H.Client();
  await c.req("POST", "/api/auth/register", { name: name || "عضو " + handle, handle, password: "secret123" });
  c.id = (await c.req("GET", "/api/me")).user.id; return c;
};
const call = async (c, m, p, b) => { H.app.ctx.rl.w.clear(); return c.req(m, p, b); };
const PRICE = /\d\s*(Pi|π|ر\.?\s?س|SAR|ريال|\$)|(Pi|π|\$)\s*\d|price|سعر/i;
async function room(id, host, o = {}) {
  await db.run("INSERT INTO rooms(id,host,title,topic,status,started_at,ended_at) VALUES($1,$2,$3,$4,$5,$6,$7)", [id, host, o.title || "غرفة " + id, o.topic || "startups", o.status || "live", iso(-(o.ago || 20) * 60e3), o.status === "ended" ? iso(-60e3) : null]);
  await db.run("INSERT INTO room_members(room,user_id,role,muted,joined_at) VALUES($1,$2,'host',0,$3)", [id, host, iso(-60e3)]);
  for (const u of o.listeners || []) await db.run("INSERT INTO room_members(room,user_id,role,muted,joined_at) VALUES($1,$2,'listener',1,$3)", [id, u, iso(-30e3)]);
}
async function event(id, org, o = {}) {
  await db.run("INSERT INTO events(id,name,descr,starts_at,place,organizer,community,color,status,created_at,ends_at,lat,lng,address,online_url) VALUES($1,$2,'وصف',$3,$4,$5,$6,'linear-gradient(135deg,#8f55e8,#ff4f8b)','upcoming',$7,$8,$9,$10,$11,$12)",
    [id, o.name || "فعالية " + id, iso(o.at ?? DAY), o.place || "جدة", org, o.community || null, iso(-DAY), o.end != null ? iso(o.end) : null, o.lat ?? null, o.lng ?? null, o.address || null, o.online || null]);
  for (const u of o.going || []) await db.run("INSERT INTO event_rsvps(event_id,user_id,kind,at) VALUES($1,$2,'going',$3) ON CONFLICT DO NOTHING", [id, u, iso(-HR)]);
  if (o.art) await db.run("INSERT INTO explore_event_art(event_id,cover,topic,agenda,updated_at) VALUES($1,$2,$3,$4,$5)", [id, o.art.cover, o.art.topic, o.art.agenda || [], iso(0)]);
}

test.before(async () => {
  H = await boot(); db = H.app.ctx.db;
  await mk("xp_first", "أول حساب");
  V = await mk("xp_viewer", "ريم الغامدي"); F = await mk("xp_friend", "نورة"); B = await mk("xp_blocked", "محظور"); O = await mk("xp_org", "منظّم");
  await db.run("UPDATE users SET prefs=$1, location='جدة' WHERE id=$2", [{ onboarded: true, blocked: [B.id], interests: ["dev"] }, V.id]);
  await db.run("INSERT INTO follows(src,dst,at) VALUES($1,$2,$3)", [V.id, F.id, iso(-DAY)]);
  await room("rm_a", F.id, { title: "سوالف: أول محل في حيّك يقبل الباي", topic: "startups", listeners: [O.id, V.id] });
  await room("rm_b", O.id, { title: "تصميم واجهات", topic: "design" });
  await room("rm_blk", B.id, { title: "غرفة محظور" });
  await room("rm_end", B.id, { status: "ended" });
  await event("e_now", O.id, { name: "لقاء الآن", at: -HR, end: 2 * HR, going: [F.id], art: { cover: "crowd", topic: "events" } });
  await event("e_onl", O.id, { name: "بث الآن", at: -10 * 60e3, end: HR, place: "أونلاين", online: "https://meet.example/x", art: { cover: "host", topic: "dev" } });
  await event("e_balad", O.id, { name: "ليلة الرواد في البلد", at: 6 * DAY, end: 6 * DAY + 2.5 * HR, going: [F.id, B.id], lat: 21.48, lng: 39.18, address: "بيت نصيف", art: { cover: "balad", topic: "events", agenda: [{ m: 0, title: "استقبال", titleEn: "Welcome" }, { m: 30, title: "قصص" }] } });
  await event("e_shop", O.id, { name: "ورشة متجر", at: 2 * DAY, place: "أونلاين", online: "https://meet.example/shop", art: { cover: "workshop", topic: "dev" } });
  await event("e_far", O.id, { name: "بعيدة", at: 45 * DAY });
  await db.run("INSERT INTO communities(id,name,descr,topic,type,color,owner,rules,settings,created_at) VALUES('cm_priv','خاص','','startups','invite','#000',$1,$2,$3,$4)", [O.id, [], {}, iso(-DAY)]);
  await event("e_priv", O.id, { name: "خاصة", at: 3 * DAY, community: "cm_priv" });
  await event("e_blk", B.id, { name: "من محظور", at: 3 * DAY });
});
test.after(() => H.app.close());

test("live strip: real live rooms + events happening now; ended rooms, blocked hosts stay out; members only; no prices", async () => {
  assert.equal((await new H.Client().req("GET", "/api/explore/now")).status, 401);
  const r = await call(V, "GET", "/api/explore/now");
  assert.equal(r.status, 200, r.error);
  const ids = r.live.map((l) => l.id);
  assert.ok(ids.includes("rm_a") && ids.includes("rm_b") && ids.includes("e_now") && ids.includes("e_onl"), ids.join());
  assert.ok(!ids.includes("rm_blk") && !ids.includes("rm_end"), "blocked host / ended room");
  const a = r.live.find((l) => l.id === "rm_a");
  assert.equal(a.kind, "room"); assert.equal(a.n, 3, "host + two listeners"); assert.equal(a.href, "#/room/rm_a"); assert.equal(a.hosts[0].id, F.id); assert.equal(a.topicName, "قصص نجاح");
  assert.equal(r.live.find((l) => l.id === "e_now").kind, "meet"); assert.equal(r.live.find((l) => l.id === "e_onl").kind, "online");
  assert.equal(r.live.find((l) => l.id === "e_onl").href, "#/explore/event/e_onl");
  assert.equal(r.counts.live, r.live.length);
  assert.doesNotMatch(JSON.stringify(r), PRICE);
});

test("events: the next 30 days the member may see — faces, friends going, reasons; private / blocked / far stay out; «لك اليوم» off = by date", async () => {
  const r = await call(V, "GET", "/api/explore/now");
  const ids = r.events.map((e) => e.id);
  assert.ok(ids.includes("e_balad") && ids.includes("e_shop"), ids.join());
  for (const x of ["e_priv", "e_blk", "e_far", "e_now", "e_onl"]) assert.ok(!ids.includes(x), x);
  const b = r.events.find((e) => e.id === "e_balad");
  assert.equal(b.kind, "meet"); assert.equal(b.city, "جدة"); assert.equal(b.going, 1, "the blocked member is not counted"); assert.equal(b.friends, 1); assert.deepEqual(b.friendNames, ["نورة"]);
  assert.deepEqual(b.cover, { key: "balad" }); assert.equal(b.organizer.id, O.id);
  assert.ok(b.why.some((w) => w.c === "friends" && w.n === 1)); assert.ok(b.why.some((w) => w.c === "near" && w.city === "جدة"));
  const s = r.events.find((e) => e.id === "e_shop"); assert.equal(s.kind, "online"); assert.equal(s.city, null); assert.ok(s.why.some((w) => w.c === "topic"), "follows «dev»");
  assert.deepEqual(r.cities, ["جدة"]); assert.equal(r.me.city, "جدة");
  assert.equal((await call(V, "PUT", "/api/explore/taste", { foryou: false })).status, 200);
  const c = await call(V, "GET", "/api/explore/now");
  const dates = c.events.map((e) => Date.parse(e.startsAt)); assert.deepEqual(dates, [...dates].sort((x, y) => x - y), "by date");
  await call(V, "DELETE", "/api/explore/taste");
});

test("«سأحضر» = the events service's ticket; «ذكّرني» = the event's reminder RSVP + the chosen time; the event view", async () => {
  const t = await call(V, "POST", "/api/events/e_balad/tickets"); assert.equal(t.status, 200, t.error); assert.equal(t.event.myTicket.status, "confirmed");
  let r = await call(V, "GET", "/api/explore/now"); let b = r.events.find((e) => e.id === "e_balad");
  assert.equal(b.mine.going, true); assert.equal(b.going, 2);
  assert.equal((await call(V, "PUT", "/api/explore/now/event/e_balad/remind", { lead: "soon" })).status, 400);
  const m = await call(V, "PUT", "/api/explore/now/event/e_balad/remind", { lead: "day" }); assert.equal(m.status, 200, m.error); assert.equal(m.remind, "day");
  assert.ok(await db.get("SELECT 1 x FROM event_rsvps WHERE event_id='e_balad' AND user_id=$1 AND kind='reminder'", [V.id]), "the event's own reminder RSVP");
  r = await call(V, "GET", "/api/explore/now"); assert.equal(r.events.find((e) => e.id === "e_balad").mine.remind, "day");
  assert.equal((await call(V, "PUT", "/api/explore/now/event/e_priv/remind", { lead: "hour" })).status, 404);
  const d = await call(V, "GET", "/api/explore/now/event/e_balad");
  assert.equal(d.status, 200, d.error); assert.equal(d.event.ics, "/e/e_balad.ics"); assert.equal(d.event.agenda.length, 2); assert.equal(d.event.lat, 21.48); assert.equal(d.event.address, "بيت نصيف");
  assert.equal(d.event.myTicket.status, "confirmed"); assert.equal(d.event.mine.remind, "day");
  assert.equal((await call(V, "GET", "/api/explore/now/event/e_priv")).status, 404);
  assert.equal((await call(V, "GET", "/api/explore/now/event/nope_x")).status, 404);
  assert.doesNotMatch(JSON.stringify(d), PRICE);
  const off = await call(V, "PUT", "/api/explore/now/event/e_balad/remind", { lead: null }); assert.equal(off.remind, null);
  assert.equal(await db.get("SELECT 1 x FROM explore_event_reminders WHERE event_id='e_balad' AND user_id=$1", [V.id]) || null, null);
});

test("reminders: the events service honours the chosen time; «عند البدء» once through the notifications service", async () => {
  await event("e_rem1h", O.id, { name: "بعد نصف ساعة", at: 30 * 60e3 });
  await event("e_rem24", O.id, { name: "بعد ٢٠ ساعة", at: 20 * HR });
  await call(V, "PUT", "/api/explore/now/event/e_rem1h/remind", { lead: "day" }); // chose «قبل يوم» → no 1-hour reminder
  await call(F, "PUT", "/api/explore/now/event/e_rem1h/remind", { lead: "hour" });
  await call(V, "PUT", "/api/explore/now/event/e_rem24/remind", { lead: "day" });
  await H.app.ctx.services.eventsPlus.reminders();
  const got = async (u, kind, ref) => !!(await db.get("SELECT 1 x FROM notifications WHERE user_id=$1 AND kind=$2 AND ref=$3", [u, kind, ref]));
  assert.equal(await got(V.id, "event_1h", "e_rem1h"), false, "chose a day before");
  assert.equal(await got(F.id, "event_1h", "e_rem1h"), true);
  assert.equal(await got(V.id, "event_24h", "e_rem24"), true);
  await event("e_start", O.id, { name: "تبدأ الآن", at: 20e3 });
  await call(V, "PUT", "/api/explore/now/event/e_start/remind", { lead: "start" });
  assert.equal(await H.app.ctx.services.explorePulse.tick(), 1);
  assert.equal(await H.app.ctx.services.explorePulse.tick(), 0, "once");
  assert.equal(await got(V.id, "event_starting", "e_start"), true);
  const L = require("../lib/notify-lib"); assert.equal(L.hrefFor({ kind: "event_starting", ref: "e_start" }), "/#/event/e_start");
});

test("«صمّم استكشافك»: validation, picks = the phase-2 pins, levels reorder Explore, nudges, reset", async () => {
  for (const b of [{ picks: ["dev", "design"] }, { picks: ["ai", "dev", "startups", "invest", "pi", "design", "games", "learn", "tag:x"] }, { levels: { rooms: 3 } }, { picks: "dev" }]) assert.equal((await call(V, "PUT", "/api/explore/taste", b)).status, 400, JSON.stringify(b));
  assert.equal((await call(V, "PUT", "/api/explore/taste", { picks: ["dev", "design", "nope_topic"] })).status, 404);
  const s = await call(V, "PUT", "/api/explore/taste", { levels: { rooms: -1, meet: 1, online: 1, success: 0 }, picks: ["dev", "design", "startups"] });
  assert.equal(s.status, 200, s.error); assert.deepEqual(s.taste.picks.sort(), ["design", "dev", "startups"]);
  assert.deepEqual((await db.all("SELECT slug FROM explore_topic_prefs WHERE user_id=$1 AND state='pin' ORDER BY slug", [V.id])).map((x) => x.slug), ["design", "dev", "startups"], "the phase-2 pins");
  let r = await call(V, "GET", "/api/explore/now");
  assert.deepEqual(r.order, ["events", "live"], "fewer rooms, more events → events first"); assert.equal(r.taste.levels.meet, 1); assert.equal(r.taste.saved, true);
  await call(V, "PUT", "/api/explore/taste", { picks: ["dev", "design", "games"] });
  assert.deepEqual((await db.all("SELECT slug FROM explore_topic_prefs WHERE user_id=$1 AND state='pin' ORDER BY slug", [V.id])).map((x) => x.slug), ["design", "dev", "games"], "unpicked → unpinned");
  // nudges
  assert.equal((await call(V, "POST", "/api/explore/now/nudge", { kind: "event", id: "e_balad", dir: "sideways" })).status, 400);
  assert.equal((await call(V, "POST", "/api/explore/now/nudge", { kind: "event", id: "e_priv", dir: "more" })).status, 404);
  const n = await call(V, "POST", "/api/explore/now/nudge", { kind: "event", id: "e_balad", dir: "more" });
  assert.equal(n.status, 200, n.error); assert.equal(n.topic, "events"); assert.equal(n.weight, 1);
  r = await call(V, "GET", "/api/explore/now"); assert.ok(r.events.find((e) => e.id === "e_balad").why.some((w) => w.c === "more"));
  assert.equal((await call(V, "POST", "/api/explore/now/nudge", { kind: "room", id: "rm_b", dir: "less" })).topic, "design");
  // reset keeps the pins, clears levels and nudges
  const z = await call(V, "DELETE", "/api/explore/taste"); assert.equal(z.status, 200);
  assert.deepEqual(z.taste.levels, { rooms: 0, meet: 0, online: 0, success: 0 }); assert.equal(z.taste.foryou, true); assert.equal(z.taste.saved, false); assert.equal(z.taste.picks.length, 3);
  r = await call(V, "GET", "/api/explore/now"); assert.deepEqual(r.order, ["live", "events"]); assert.ok(!r.events.find((e) => e.id === "e_balad").why.some((w) => w.c === "more"));
});

test("nothing live → an empty strip (the client hides it)", async () => {
  await db.run("UPDATE rooms SET status='ended' WHERE status='live'"); await db.run("UPDATE events SET status='past' WHERE id IN ('e_now','e_onl')");
  const r = await call(V, "GET", "/api/explore/now"); assert.deepEqual(r.live, []); assert.equal(r.counts.live, 0);
});

test("migration 099: additive and reversible; personal data is in the data map", async () => {
  const mig = require("../lib/migrations");
  const later = (await db.all("SELECT id FROM schema_migrations WHERE id > '099_explore_pulse' ORDER BY id")).map((r) => r.id);
  assert.deepEqual(await mig.down(db, later.length + 1), [...[...later].reverse(), "099_explore_pulse"]);
  await assert.rejects(db.get("SELECT 1 FROM explore_taste"));
  assert.ok(await db.get("SELECT 1 x FROM explore_apps LIMIT 1").then(() => true, () => false), "098 untouched");
  assert.ok(await db.get("SELECT 1 x FROM events WHERE id='e_balad'"), "events untouched");
  assert.deepEqual(await mig.up(db), ["099_explore_pulse", ...later]);
  const { DATA_MAP } = require("../lib/compliance-lib");
  for (const t of ["explore_taste", "explore_event_reminders"]) assert.ok(DATA_MAP.some((m) => m.t === t), t);
});
