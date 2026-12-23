/* v2.175 «استكشف — نبض الآن» (Explore phase 5, mockup A): the server side of «يحدث الآن», «فعاليات الرواد», the Explore event
 * view and «صمّم استكشافك». Explore is a discovery layer here: it reads the app's own live rooms (rooms / room_members) and
 * events (events / event_rsvps / event_tickets) and links out to them — #/rooms, #/room/<id>, #/events, #/event/<id>. Joining a
 * room, «سأحضر» (the event's free ticket) and the calendar file stay on their own routes; nothing is copied. Migration 099.
 * • GET  /api/explore/now — the greeting counts, the live strip (live public rooms — never study or mentoring rooms — and
 *   events happening right now, in person or online) with listeners / attendees, hosts and a topic, the next 30 days of events
 *   the member may see (cover, kind, city, organizer, attendee faces, people they follow who are going, their own ticket and
 *   reminder, «ليش أشوف هذا؟» reasons), the cities, and the member's taste. Ordered by the member's own signals: phase-2
 *   pins / hides and what the deck learned (explore_topic_prefs, explore_feedback), the levels and nudges of «صمّم استكشافك»;
 *   «لك اليوم» off → events by date. Blocked / muted hosts and organizers leave.
 * • GET  /api/explore/now/event/:id — one event as Explore draws it (agenda, place, attendees, friends going, my reminder);
 *   404 when the member may not see it (private communities) — the same rule as the events service.
 * • PUT  /api/explore/taste {levels, foryou, picks?} — levels per content type (-1 / 0 / 1), «لك اليوم»; picks (3–8 topics)
 *   become the phase-2 pins through the discover service (no second interests store; «مركز الاهتمامات» stays the full one).
 *   DELETE /api/explore/taste — «ابدأ من جديد»: levels, «لك اليوم» and nudges back to the defaults (pins untouched).
 * • POST /api/explore/now/nudge {kind: room|event, id, dir: more|less} — «أكثر / أقل من هذا» moves that item's topic.
 * • PUT  /api/explore/now/event/:id/remind {lead: day|hour|start|null} — «ذكّرني»: the event's own «reminder» RSVP plus the
 *   chosen time; the events service sends day / hour reminders (it honours the choice), and «عند البدء» is sent here, through
 *   the notifications service (`event_starting`), once.
 * Rate limits: explore_read, explore_swipe. No prices of any kind. */
const { E, str, now, TOPICS } = require("../lib/core");

const DAY = 864e5, HOUR = 3600e3;
const LEVELS = ["rooms", "meet", "online", "success"];
const LEADS = ["day", "hour", "start"];
const TOPIC_EN = { ai: "AI", dev: "Programming", startups: "Success stories", invest: "Investing", pi: "Pi apps", design: "Design", games: "Games", learn: "Learning", events: "Events", cities: "Pioneer cities", merchants: "Pi merchants" };
const TOPIC_AR = { startups: "قصص نجاح", pi: "تطبيقات الباي", events: "فعاليات", cities: "مدن الرواد", merchants: "تجار الباي", ai: "ذكاء اصطناعي", dev: "تقنية" };
const TOPIC_IMG = { ai: "ai", dev: "dev", startups: "cafe", invest: "market", pi: "phone", design: "design", games: "games", learn: "mentor", events: "meetup", cities: "street", merchants: "market" };
const ONLINE = /^(أونلاين|اونلاين|online|عن بعد|عن بُعد)$/i;
const KEY = /^[a-z]{2,20}$/;
const J = (v, d) => { if (v == null || v === "") return d; if (typeof v === "object") return v; try { return JSON.parse(v); } catch { return d; } };
const avatarOf = (u) => { const a = u && u.avatar; return !a ? null : typeof a === "string" ? a : a["200"] || a["400"] || a["64"] || null; };
const person = (u) => (u ? { id: u.id, name: u.name, handle: u.handle, color: u.color, avatar: avatarOf(u), verified: !!u.verified } : null);
const MEDIA = /^\/media\/[\w.-]{6,80}$/, STATIC = /^\/assets\/explore\/img\/([a-z]+)-[lms]\.webp$/;
const picOf = (u) => (!u || typeof u !== "string" ? null : MEDIA.test(u) ? { src: u } : STATIC.test(u) ? { key: STATIC.exec(u)[1] } : null);
const topicName = (s) => TOPIC_AR[s] || TOPICS.find((t) => t.slug === s)?.name || s;
/* Explore's own topics ↔ the phase-2 topics / community tags they stand for (a pin on «#فعاليات» counts for events) */
const ALIAS = { events: ["tag:فعاليات"], cities: ["tag:مدن_الرواد"], merchants: ["invest"], startups: ["tag:ريادة"] };
const keys = (t) => [t, ...(ALIAS[t] || [])];
const isOnline = (e) => !!e.online_url || ONLINE.test(String(e.place || "").trim());

module.exports = (ctx) => {
  const { db, rl } = ctx;
  const ph = (a, k = 0) => a.map((_, i) => "$" + (i + 1 + k)).join(",");
  const disc = () => ctx.services.exploreDiscover;

  /* ---------- the member's taste ---------- */
  async function taste(uid) {
    const r = await db.get("SELECT levels, foryou, nudges FROM explore_taste WHERE user_id=$1", [uid]);
    const lv = J(r?.levels, {}), levels = {}; for (const k of LEVELS) levels[k] = [-1, 0, 1].includes(+lv[k]) ? +lv[k] : 0;
    return { levels, foryou: r ? !!r.foryou : true, nudges: J(r?.nudges, {}), saved: !!r };
  }
  async function facts(uid) {
    const V = await disc().viewerFacts(uid), T = await taste(uid);
    const fol = new Set((await db.all("SELECT dst FROM follows WHERE src=$1", [uid])).map((r) => r.dst));
    const me = await db.get("SELECT id, name, location FROM users WHERE id=$1", [uid]);
    return { V, T, fol, me };
  }
  /** how much the member likes a topic: phase-2 pins / likes / learning, minus hides, plus the «أكثر / أقل» nudges */
  const tw1 = (F, t) => (F.V.prefs.pinned.includes(t) ? 2 : 0) + (F.V.likes.has(t) ? 1.2 : 0) + Math.max(-2, Math.min(2, F.V.learned[t] || 0)) + (F.V.hidden.has(t) ? -4 : 0);
  const tw = (F, t) => !t ? 0 : Math.max(...keys(t).map((k) => tw1(F, k))) + Math.max(-3, Math.min(3, +F.T.nudges[t] || 0));
  const lvl = (F, kind, topic) => (F.T.levels[kind === "room" ? "rooms" : kind] || 0) + (topic === "startups" ? F.T.levels.success || 0 : 0);

  /* ---------- live now ---------- */
  async function liveRooms(F) {
    const rows = await db.all(`SELECT r.id, r.title, r.topic, r.started_at, r.host, u.name, u.handle, u.avatar, u.color, u.verified, u.cover,
        (SELECT COUNT(*) FROM room_members m WHERE m.room=r.id AND m.left_at IS NULL) n
      FROM rooms r JOIN users u ON u.id=r.host WHERE r.status='live' AND NOT EXISTS (SELECT 1 FROM study_sessions s WHERE s.room_id=r.id) AND NOT EXISTS (SELECT 1 FROM mentor_sessions ms WHERE ms.room_id=r.id)
      ORDER BY r.started_at DESC LIMIT 40`);
    const vis = rows.filter((r) => !F.V.blocked.has(r.host));
    if (!vis.length) return [];
    const ids = vis.map((r) => r.id);
    const sp = await db.all(`SELECT m.room, u.id, u.name, u.handle, u.avatar, u.color, u.verified FROM room_members m JOIN users u ON u.id=m.user_id WHERE m.room IN (${ph(ids)}) AND m.left_at IS NULL AND m.role IN ('host','speaker') ORDER BY CASE m.role WHEN 'host' THEN 0 ELSE 1 END, m.joined_at`, ids);
    return vis.map((r) => {
      const topic = TOPICS.some((t) => t.slug === r.topic) || TOPIC_AR[r.topic] ? r.topic : null;
      const hosts = sp.filter((s) => s.room === r.id && !F.V.blocked.has(s.id)).slice(0, 3).map(person);
      return { kind: "room", id: r.id, title: r.title, topic, topicName: topic ? topicName(topic) : null, topicNameEn: TOPIC_EN[topic] || null, n: Number(r.n) || 0, hosts: hosts.length ? hosts : [person({ id: r.host, name: r.name, handle: r.handle, avatar: r.avatar, color: r.color, verified: r.verified })],
        img: avatarOf(r) ? { src: avatarOf(r) } : { key: TOPIC_IMG[topic] || "street" }, cover: picOf(r.cover) || { key: TOPIC_IMG[topic] || "street" }, href: `#/room/${r.id}`, startedAt: r.started_at };
    });
  }

  /* ---------- events ---------- */
  async function eventRows(F, { from, to, onlyId } = {}) {
    const rows = onlyId ? await db.all("SELECT * FROM events WHERE id=$1", [onlyId])
      : await db.all("SELECT * FROM events WHERE status='upcoming' AND COALESCE(ends_at, starts_at) >= $1 AND starts_at <= $2 ORDER BY starts_at LIMIT 120", [from, to]);
    const vis = (await ctx.services.communities.visibleEvents(rows, F.me.id)).filter((e) => !F.V.blocked.has(e.organizer));
    if (!vis.length) return [];
    const ids = vis.map((e) => e.id);
    const rs = await db.all(`SELECT event_id, user_id, kind, at FROM event_rsvps WHERE event_id IN (${ph(ids)}) ORDER BY at`, ids);
    const tk = await db.all(`SELECT event, user_id, status FROM event_tickets WHERE event IN (${ph(ids)}) AND status <> 'cancelled'`, ids);
    const art = new Map((await db.all(`SELECT event_id, cover, topic, agenda FROM explore_event_art WHERE event_id IN (${ph(ids)})`, ids)).map((a) => [a.event_id, a]));
    const rem = new Map((await db.all(`SELECT event_id, lead FROM explore_event_reminders WHERE user_id=$1 AND event_id IN (${ph(ids, 1)})`, [F.me.id, ...ids])).map((r) => [r.event_id, r.lead]));
    const cids = [...new Set(vis.map((e) => e.community).filter(Boolean))];
    const comms = new Map(cids.length ? (await db.all(`SELECT id, name, topic FROM communities WHERE id IN (${ph(cids)})`, cids)).map((c) => [c.id, c]) : []);
    const uids = [...new Set([...vis.map((e) => e.organizer), ...rs.map((r) => r.user_id), ...tk.map((t) => t.user_id)])];
    const users = new Map((await db.all(`SELECT id, name, handle, avatar, color, verified, status FROM users WHERE id IN (${ph(uids)})`, uids)).map((u) => [u.id, u]));
    // what the member went to before (their city habit, «لأنك حضرت لقاءين في جدة»)
    const past = await db.all("SELECT e.place FROM event_rsvps r JOIN events e ON e.id=r.event_id WHERE r.user_id=$1 AND r.kind='going' AND e.starts_at < $2", [F.me.id, now()]);
    const pastCity = {}; for (const p of past) if (p.place && !ONLINE.test(p.place)) pastCity[p.place] = (pastCity[p.place] || 0) + 1;
    return vis.map((e) => {
      const going = new Set([...rs.filter((r) => r.event_id === e.id && r.kind === "going").map((r) => r.user_id), ...tk.filter((t) => t.event === e.id && t.status !== "waitlist").map((t) => t.user_id)]);
      going.delete(e.organizer);
      const list = [...going].map((u) => users.get(u)).filter((u) => u && u.status !== "deleted" && !F.V.blocked.has(u.id));
      const friends = list.filter((u) => F.fol.has(u.id));
      const a = art.get(e.id), c = e.community ? comms.get(e.community) : null;
      const topic = (a && a.topic) || (c && c.topic) || "events", online = isOnline(e);
      const mine = tk.find((t) => t.event === e.id && t.user_id === F.me.id);
      return { id: e.id, title: e.name, kind: online ? "online" : "meet", city: online ? null : String(e.place || "").trim() || null, address: e.address || null,
        startsAt: e.starts_at, endsAt: e.ends_at || null, status: e.status, topic, topicName: topicName(topic), topicNameEn: TOPIC_EN[topic] || null,
        cover: a && KEY.test(a.cover || "") ? { key: a.cover } : { key: TOPIC_IMG[topic] || "meetup" }, color: e.color,
        organizer: person(users.get(e.organizer)), community: c ? { id: c.id, name: c.name } : null,
        going: list.length, faces: [...friends, ...list.filter((u) => !F.fol.has(u.id))].slice(0, 4).map(person), friends: friends.length, friendNames: friends.slice(0, 3).map((u) => u.name),
        mine: { going: mine ? mine.status !== "waitlist" : going.has(F.me.id) || rs.some((r) => r.event_id === e.id && r.user_id === F.me.id && r.kind === "going"), waitlist: mine?.status === "waitlist",
          remind: rem.get(e.id) || (rs.some((r) => r.event_id === e.id && r.user_id === F.me.id && r.kind === "reminder") ? "hour" : null), organizer: e.organizer === F.me.id },
        agenda: a ? J(a.agenda, []) : [], _pastCity: pastCity[String(e.place || "").trim()] || 0, _raw: e };
    });
  }
  /** «ليش أشوف هذا؟»: the strongest true reasons, worded by the client */
  function why(F, e) {
    const out = [];
    if (keys(e.topic).some((k) => F.V.prefs.pinned.includes(k) || F.V.likes.has(k))) out.push({ c: "topic", t: e.topicName, te: e.topicNameEn });
    if ((+F.T.nudges[e.topic] || 0) > 0) out.push({ c: "more", t: e.topicName, te: e.topicNameEn });
    if (e.friends) out.push({ c: "friends", n: e.friends });
    if (e._pastCity >= 2) out.push({ c: "city", city: e.city, n: e._pastCity });
    if (e.kind !== "online" && F.me.location && e.city && String(F.me.location).includes(e.city)) out.push({ c: "near", city: e.city });
    if ((F.T.levels[e.kind] || 0) > 0) out.push({ c: "level", k: e.kind });
    if (!out.length) out.push(Date.parse(e.startsAt) - Date.now() < 3 * DAY ? { c: "soon" } : e.going >= 3 ? { c: "popular", n: e.going } : { c: "new" });
    return out.slice(0, 3);
  }
  const evScore = (F, e) => tw(F, e.topic) * 1.4 + lvl(F, e.kind, e.topic) * 1.6 + Math.log2(1 + e.friends) * 1.5 + Math.log2(1 + e.going) * 0.5 + (e._pastCity >= 2 ? 1 : 0) + 2 / (1 + Math.max(0, Date.parse(e.startsAt) - Date.now()) / DAY);
  const clean = (e) => { const { _pastCity, _raw, ...x } = e; void _pastCity; void _raw; return x; };

  async function pulse(user) {
    const F = await facts(user.id), t = Date.now();
    const rooms = await liveRooms(F);
    const all = await eventRows(F, { from: new Date(t - 6 * HOUR).toISOString(), to: new Date(t + 30 * DAY).toISOString() });
    const liveEv = all.filter((e) => { const s = Date.parse(e.startsAt), en = e.endsAt ? Date.parse(e.endsAt) : s + 2 * HOUR; return s <= t && en > t; });
    const live = [...rooms.map((r) => ({ ...r, _s: Math.log2(1 + r.n) + tw(F, r.topic) + lvl(F, "room", r.topic) * 1.5 })),
      ...liveEv.map((e) => ({ kind: e.kind, id: e.id, title: e.title, topic: e.topic, topicName: e.topicName, topicNameEn: e.topicNameEn, n: e.going, hosts: [e.organizer, ...e.faces].filter(Boolean).slice(0, 3), img: e.cover, cover: e.cover, href: `#/explore/event/${e.id}`, startedAt: e.startsAt, city: e.city,
        _s: Math.log2(1 + e.going) + tw(F, e.topic) + lvl(F, e.kind, e.topic) * 1.5 + 0.5 }))]
      .filter((x) => !F.V.hidden.has(x.topic) || x.n > 50).sort((a, b) => b._s - a._s || b.n - a.n).slice(0, 12).map(({ _s, ...x }) => (void _s, x));
    const upcoming = all.filter((e) => Date.parse(e.startsAt) > t);
    const ranked = F.T.foryou ? [...upcoming].sort((a, b) => evScore(F, b) - evScore(F, a) || Date.parse(a.startsAt) - Date.parse(b.startsAt)) : upcoming;
    const events = ranked.map((e) => ({ ...clean(e), why: why(F, e) }));
    const cities = [...new Set(upcoming.filter((e) => e.city).map((e) => e.city))];
    const roomsW = F.T.levels.rooms, evW = Math.max(F.T.levels.meet, F.T.levels.online);
    const pins = F.V.prefs.pinned;
    return { me: { name: F.me.name, city: cities.find((c) => F.me.location && String(F.me.location).includes(c)) || null },
      counts: { live: live.length, week: upcoming.filter((e) => Date.parse(e.startsAt) - t < 7 * DAY).length },
      order: evW > roomsW ? ["events", "live"] : ["live", "events"], live, events, cities,
      taste: { levels: F.T.levels, foryou: F.T.foryou, picks: pins, saved: F.T.saved } };
  }

  async function eventView(user, eid) {
    const F = await facts(user.id);
    const [e] = await eventRows(F, { onlyId: str(String(eid || ""), 40, { required: true }) });
    if (!e) throw E.nf("الفعالية غير موجودة");
    const d = await ctx.services.eventsPlus.details(e._raw, user.id);
    const org = e.organizer ? await db.get("SELECT 1 x FROM follows WHERE src=$1 AND dst=$2", [user.id, e.organizer.id]) : null;
    return { event: { ...clean(e), why: why(F, e), desc: e._raw.descr || "", lat: e._raw.lat ?? null, lng: e._raw.lng ?? null, onlineUrl: d.onlineUrl || null, ics: d.ics, capacity: d.capacity || null,
      tickets: d.tickets, myTicket: d.myTicket, canManage: d.canManage, following: !!org, recurrence: d.recurrence || null } };
  }

  /* ---------- «صمّم استكشافك» ---------- */
  async function setTaste(user, b) {
    if (!rl.hit("explore_swipe", user.id)) throw E.rate();
    b = b || {}; const cur = await taste(user.id), levels = { ...cur.levels };
    for (const k of LEVELS) if (b.levels && b.levels[k] != null) { const v = +b.levels[k]; if (![-1, 0, 1].includes(v)) throw E.bad(); levels[k] = v; }
    const foryou = b.foryou == null ? cur.foryou : !!b.foryou;
    if (b.picks != null) {
      if (!Array.isArray(b.picks)) throw E.bad();
      const picks = [...new Set(b.picks.map((s) => String(s)))];
      if (picks.length < 3) throw E.bad("اختر ثلاثة اهتمامات على الأقل");
      if (picks.length > 8) throw E.bad("اختر ثمانية اهتمامات على الأكثر");
      const was = (await disc().topicPrefs(user.id)).pinned;
      for (const s of was) if (!picks.includes(s)) await disc().setPref(user.id, { slug: s, state: "none" });
      for (const s of picks) if (!was.includes(s)) await disc().setPref(user.id, { slug: s, state: "pin" });
    }
    await db.run("INSERT INTO explore_taste(user_id,levels,foryou,nudges,updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT (user_id) DO UPDATE SET levels=$2, foryou=$3, updated_at=$5", [user.id, levels, foryou ? 1 : 0, cur.nudges, now()]);
    return { ok: true, taste: { levels, foryou, picks: (await disc().topicPrefs(user.id)).pinned, saved: true } };
  }
  async function resetTaste(user) {
    await db.run("DELETE FROM explore_taste WHERE user_id=$1", [user.id]);
    const T = await taste(user.id);
    return { ok: true, taste: { levels: T.levels, foryou: T.foryou, picks: (await disc().topicPrefs(user.id)).pinned, saved: false } };
  }
  async function nudge(user, b) {
    if (!rl.hit("explore_swipe", user.id)) throw E.rate();
    b = b || {}; const dir = b.dir === "more" ? 1 : b.dir === "less" ? -1 : 0; if (!dir) throw E.bad();
    let topic = null;
    if (b.kind === "event") { const F = await facts(user.id); const [e] = await eventRows(F, { onlyId: str(String(b.id || ""), 40, { required: true }) }); if (!e) throw E.nf(); topic = e.topic; }
    else if (b.kind === "room") { const r = await db.get("SELECT topic FROM rooms WHERE id=$1", [str(String(b.id || ""), 40, { required: true })]); if (!r) throw E.nf(); topic = r.topic || "startups"; }
    else throw E.bad();
    const cur = await taste(user.id), nudges = { ...cur.nudges }; nudges[topic] = Math.max(-3, Math.min(3, (+nudges[topic] || 0) + dir));
    if (!nudges[topic]) delete nudges[topic];
    await db.run("INSERT INTO explore_taste(user_id,levels,foryou,nudges,updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT (user_id) DO UPDATE SET nudges=$4, updated_at=$5", [user.id, cur.levels, cur.foryou ? 1 : 0, nudges, now()]);
    return { ok: true, topic, topicName: topicName(topic), topicNameEn: TOPIC_EN[topic] || null, weight: nudges[topic] || 0 };
  }

  /* ---------- «ذكّرني» ---------- */
  async function remind(user, eid, lead) {
    if (!rl.hit("explore_swipe", user.id)) throw E.rate();
    eid = str(String(eid || ""), 40, { required: true });
    if (lead != null && !LEADS.includes(lead)) throw E.bad();
    const e = await db.get("SELECT * FROM events WHERE id=$1", [eid]); if (!e || !(await ctx.services.communities.canSeeEvent(e, user.id))) throw E.nf("الفعالية غير موجودة");
    if (lead && e.status !== "upcoming") throw E.bad("انتهت الفعالية");
    await ctx.services.communities.rsvp(user, eid, "reminder", !!lead); // the event's own reminder RSVP
    if (lead) await db.run("INSERT INTO explore_event_reminders(event_id,user_id,lead,at) VALUES($1,$2,$3,$4) ON CONFLICT (event_id,user_id) DO UPDATE SET lead=$3, at=$4, sent_at=NULL", [eid, user.id, lead, now()]);
    else await db.run("DELETE FROM explore_event_reminders WHERE event_id=$1 AND user_id=$2", [eid, user.id]);
    return { ok: true, remind: lead || null };
  }
  /** «عند البدء»: once, when the event starts (day / hour reminders are the events service's own) */
  async function tick() {
    const t = Date.now();
    const due = await db.all(`SELECT r.event_id, r.user_id, e.organizer FROM explore_event_reminders r JOIN events e ON e.id=r.event_id
      WHERE r.lead='start' AND r.sent_at IS NULL AND e.status='upcoming' AND e.starts_at <= $1 AND e.starts_at > $2`, [new Date(t + 60e3).toISOString(), new Date(t - 15 * 60e3).toISOString()]);
    let sent = 0;
    for (const d of due) {
      const up = await db.run("UPDATE explore_event_reminders SET sent_at=$1 WHERE event_id=$2 AND user_id=$3 AND sent_at IS NULL", [now(), d.event_id, d.user_id]);
      if (up.changes) { sent++; await ctx.services.notify?.notify(d.user_id, "event_starting", { actor: d.organizer === d.user_id ? null : d.organizer, ref: d.event_id }).catch(() => null); }
    }
    return sent;
  }
  ctx.scheduler.every("explorePulse", 60e3, tick);

  const r = ctx.router, AU = ctx.requireUser;
  const read = (fn) => AU(async (req) => { if (!rl.hit("explore_read", req.user.id)) throw E.rate(); return fn(req); });
  r.get("/api/explore/now", read((req) => pulse(req.user)));
  r.get("/api/explore/now/event/:id", read((req) => eventView(req.user, req.params.id)));
  r.put("/api/explore/taste", AU((req) => setTaste(req.user, req.body)));
  r.del("/api/explore/taste", AU((req) => resetTaste(req.user)));
  r.post("/api/explore/now/nudge", AU((req) => nudge(req.user, req.body)));
  r.put("/api/explore/now/event/:id/remind", AU((req) => remind(req.user, req.params.id, (req.body || {}).lead ?? null)));
  return { pulse, eventView, setTaste, resetTaste, nudge, remind, tick, taste };
};
Object.assign(module.exports, { LEVELS, LEADS, TOPIC_IMG });
