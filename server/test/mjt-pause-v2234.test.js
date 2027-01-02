/* v2.234.0 (M1) — «إيقاف مجتمع كوين مؤقتاً» (server/lib/mjt-pause.js, app-defaults mjt.pause). Owner decisions 2027-01-02:
 *  1 · a finished mining session is NOT claimed while paused; it stays active with its fixed amount and pays exactly that after
 *  2 · the automatic 72 h release of held rewards is frozen (no balance moves) and pause time does not count toward the 72 h
 *  3 · the 14-day deadline of held transfers does not run during the pause (a hold 13 days old before a 10-day pause survives)
 *  4 · no new MJT is earned while paused: achievements, offers, the daily sign-in reward, points rewards are dropped, not accrued
 *  + spending / purchases / transfers / tips / «تقدير» refused with the Arabic message; entitlements already owned keep working
 *  + nothing is deleted or changed by any write path while paused (fingerprint of every MJT table before = after; verify() ok)
 *  + ensureSources() and a boot on a wiped database write nothing while paused; the ledger itself refuses a new transaction
 *  + flag off = the old behaviour (transfers, rewards, ensureSources work again; the existing MJT suites run un-paused).
 * The pause is injected with createApp({ mjtPause: () => PAUSED }) — never through env. SQLite and TEST_DATABASE_URL. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const DEF = require("../config/app-defaults");
const { UNIT } = require("../lib/mjt-ledger");

const HOUR = 3600e3, DAY = 24 * HOUR;
const T0 = Math.floor(Date.now() / 1000) * 1000;
let H, owner, now = T0, PAUSED = false;
const clock = () => now;
const db = () => H.app.ctx.db, S = () => H.app.ctx.services, AR = () => S().autoRules;
const clear = () => H.app.ctx.rl.w.clear();
const iso = (ms) => new Date(ms).toISOString();
const bal = async (u) => Number((await db().get("SELECT balance FROM mjt_accounts WHERE id=$1", ["user:" + u.id]))?.balance || 0);
let seq = 0; const key = (p = "k") => `${p}${T0.toString(36)}_${++seq}_pz`;
const SYSU = { id: "system", role: "admin", handle: "system", name: "النظام" };
async function mk(handle, { ageDays = 40, pi = true } = {}) {
  clear(); const cl = new H.Client(); const r = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); cl.id = r.user.id; cl.handle = handle;
  await db().run("UPDATE users SET created_at=$1, pi_uid=$2 WHERE id=$3", [iso(now - ageDays * DAY), pi ? "pi_" + handle : null, cl.id]);
  return cl;
}
const sweep = () => AR().sweep({ now: new Date(now) });
async function pause() { PAUSED = true; await sweep(); } // the sweep records the pause window at `now`
async function resume() { PAUSED = false; await sweep(); }
const fund = async (u, amount) => { clear(); const r = await S().mjt.adjust(owner, { ikey: key("f"), handle: u.handle, amount: String(amount), reason: "رصيد اختبار الإيقاف" }); assert.ok(r.txId); };
const rejects = async (p, code) => { let e = null; try { await p; } catch (x) { e = x; } assert.ok(e, "expected a refusal"); assert.equal(e.code, code, e.message); return e; };

test.before(async () => {
  const o = { now: clock };
  H = await boot({ mjtPause: () => PAUSED, mjtOpts: { autoConvert: false, jobs: false, now: clock }, pointsOpts: { jobs: false }, miningOpts: o, mjtRewardsOpts: o, mjtSafetyOpts: o, mjtServicesOpts: o, autoRulesOpts: { jobs: false, now: clock } });
  await S().mjt.ready; await S().mjtRewards.ready; await S().mjtServices.ready;
  owner = await mk("pz_owner");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [owner.id]); owner.role = "admin";
});
test.after(() => H.app.close());
test.beforeEach(clear);

test("0 · the switch lives in the code: production default is ON; createApp({ mjtPause }) overrides it for tests only", async () => {
  assert.equal(DEF.mjt.pause.on, true, "app-defaults mjt.pause.on ships true");
  const { createMjtPause, CODE } = require("../lib/mjt-pause");
  assert.equal(createMjtPause({ override: undefined }).on(), true, "no override (createApp without mjtPause) → the code default");
  assert.equal(createMjtPause({ override: false }).on(), false);
  assert.equal(createMjtPause({ override: () => true }).on(), true);
  const p = createMjtPause({ override: true }), e = p.error("تحويل");
  assert.equal(e.status, 409); assert.equal(e.code, CODE); assert.match(e.message, /موقوف مؤقتاً/); assert.match(e.message, /رصيدك/);
  assert.equal(p.info().paused, true);
  assert.equal(H.app.ctx.mjtPause.on(), false, "this suite starts un-paused");
});

test("1 · mining: a finished session is held during the pause (409, stays active, amount kept) and pays the same amount once after", async () => {
  const a = await mk("pz_mine");
  const st = await a.req("POST", "/api/mjt/mining/start"); assert.equal(st.started, true, st.error); assert.equal(st.state.session.amount, "5");
  now += 25 * HOUR; await pause();
  const c = await a.req("POST", "/api/mjt/mining/claim");
  assert.equal(c.status, 409); assert.equal(c.code, "mjt_paused"); assert.match(c.error, /رصيدك/);
  const s2 = await a.req("POST", "/api/mjt/mining/start"); assert.equal(s2.status, 409); assert.equal(s2.code, "mjt_paused", "no new session and no settle-on-start");
  const row = await db().get("SELECT status, amount FROM mjt_mining WHERE user_id=$1", [a.id]);
  assert.equal(row.status, "active"); assert.equal(Number(row.amount), 5 * UNIT);
  assert.equal(await bal(a), 0);
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM mjt_tx WHERE user_id=$1 AND kind='mining'", [a.id])).n), 0);
  const g = await a.req("GET", "/api/mjt/mining"); assert.equal(g.status, 200); assert.equal(g.session.ready, true); assert.equal(g.pause.paused, true); assert.equal(g.enabled, false);
  now += 48 * HOUR; await resume();
  const c2 = await a.req("POST", "/api/mjt/mining/claim"); assert.equal(c2.status, 200, c2.error); assert.equal(c2.claimed, "5");
  assert.equal(await bal(a), 5 * UNIT);
  const c3 = await a.req("POST", "/api/mjt/mining/claim"); assert.equal(c3.code, "no_session");
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM mjt_tx WHERE user_id=$1 AND kind='mining'", [a.id])).n), 1, "paid exactly once");
  assert.equal((await S().mjt.verify()).ok, true);
});

test("2 · held rewards: no automatic release while paused, and pause time does not count toward the 72 h", async () => {
  const y = await mk("pz_young", { ageDays: 1 });
  const t0 = now;
  await S().achievements.record(y.id, "quiz_passed", "pz_les_" + y.handle); await S().mjtRewards.settle();
  const e = await db().get("SELECT * FROM mjt_reward_entries WHERE user_id=$1 AND source='quiz_passed'", [y.id]);
  assert.equal(e.status, "pending"); assert.match(e.reason, /account_too_new/);
  now = t0 + 10 * HOUR; await pause();
  now = t0 + 100 * HOUR; const r = await sweep();
  assert.equal(r.holds.paused, true); assert.equal(r.holds.earns, 0);
  await rejects(S().mjtRewards.decide(SYSU, e.id, { reason: "اختبار" }, true), "mjt_paused");
  assert.equal(await bal(y), 0, "nothing released during the pause");
  assert.equal(await db().get("SELECT id FROM mjt_reward_entries WHERE decides=$1", [e.id]), undefined, "no decision row");
  await resume(); // 90 h of pause recorded: [t0+10h, t0+100h]
  now = t0 + 161 * HOUR; let s = await sweep(); // 161 − 90 = 71 h of non-paused age
  assert.equal(s.holds.earns, 0, "71 h of non-paused age: still waiting"); assert.equal(await bal(y), 0);
  now = t0 + 163 * HOUR; s = await sweep(); // 73 h
  assert.ok(s.holds.earns >= 1); assert.equal(await bal(y), DEF.mjt.sources.quiz_passed.amount * UNIT, "released once, after 72 h of non-paused time");
  assert.equal((await S().mjt.verify()).ok, true);
});

test("3 · held transfers: the 14-day deadline is paused — 13 days before a 10-day pause → not cancelled after it; cancelled at 14 days", async () => {
  const snd = await mk("pz_snd", { ageDays: 1 }), rcv = await mk("pz_rcv");
  await fund(snd, 20);
  const x = await snd.req("POST", "/api/mjt/transfers", { to: rcv.handle, amount: "5", ikey: key("x") });
  assert.equal(x.status, 200, x.error); assert.ok(x.pending, "held by the identity checks");
  const h = await db().get("SELECT * FROM mjt_transfer_holds WHERE from_id=$1", [snd.id]);
  const t1 = Date.parse(h.created_at instanceof Date ? h.created_at.toISOString() : h.created_at);
  clear(); assert.equal((await rcv.req("PUT", "/api/mjt/receive", { receive: false })).receive, false); // the hold cannot be sent
  now = t1 + 80 * HOUR; let r = await sweep(); assert.equal(r.holds.transfers, 0); assert.equal(r.holds.cancelled, 0);
  now = t1 + 13 * DAY; await pause();
  now = t1 + 23 * DAY; r = await sweep(); assert.equal(r.holds.paused, true);
  await rejects(S().mjtSafety.decideHold(SYSU, h.id, { reason: "إلغاء أثناء الإيقاف" }, false), "mjt_paused");
  assert.equal((await db().get("SELECT status FROM mjt_transfer_holds WHERE id=$1", [h.id])).status, "pending");
  await resume(); // 10 days of pause
  now = t1 + 23 * DAY + HOUR; r = await sweep();
  assert.equal(r.holds.cancelled, 0, "13 days + 1 hour of non-paused age — not cancelled");
  assert.equal((await db().get("SELECT status FROM mjt_transfer_holds WHERE id=$1", [h.id])).status, "pending");
  now = t1 + 24 * DAY + HOUR; r = await sweep();
  assert.equal(r.holds.cancelled, 1, "14 days of non-paused age — cancelled as before");
  assert.equal((await db().get("SELECT status FROM mjt_transfer_holds WHERE id=$1", [h.id])).status, "rejected");
  assert.equal(await bal(snd), 20 * UNIT, "nothing moved"); assert.equal(await bal(rcv), 0);
});

test("4 · no new MJT is earned while paused (dropped, not accrued) — achievements, offers, sign-in reward, points rewards", async () => {
  const m = await mk("pz_earn");
  await pause(); const pausedAt = now;
  await S().achievements.record(m.id, "quiz_passed", "pz_q1"); await S().mjtRewards.settle();
  assert.equal(await db().get("SELECT id FROM mjt_reward_entries WHERE user_id=$1", [m.id]), undefined, "no journal row at all");
  assert.equal((await S().mjtRewards.offer("wiki_edit", m.id, "pz_page:1", { at: iso(now) })).reason, "mjt_paused");
  const ci = await m.req("POST", "/api/mjt/checkin"); assert.equal(ci.status, 200); assert.equal(ci.credited, false); assert.equal(ci.reason, "mjt_paused");
  assert.equal(await db().get("SELECT day FROM mjt_checkins WHERE user_id=$1", [m.id]), undefined);
  await db().run("INSERT INTO points_awards(id,user_id,kind,source_id,points,status,day,created_at) VALUES($1,$2,'answer_accepted','pz_src',5,'active',$3,$4)", ["pa_pz1", m.id, iso(now).slice(0, 10), iso(now)]);
  const aw = await db().get("SELECT * FROM points_awards WHERE id='pa_pz1'");
  const o = await S().mjt.onAward(aw); assert.equal(o.minted, false); assert.equal(o.reason, "mjt_paused");
  assert.equal((await db().get("SELECT status FROM mjt_point_links WHERE award_id='pa_pz1'")).status, "skipped");
  now += 2 * HOUR; await resume();
  await S().mjtRewards.settle(); await sweep(); await S().mjt.reconcile();
  assert.equal(await bal(m), 0, "nothing of the pause period is paid afterwards");
  assert.equal((await S().mjtRewards.offer("wiki_edit", m.id, "pz_page:2", { at: iso(pausedAt + HOUR) })).reason, "during_pause", "an event that happened during the pause never pays later");
  assert.equal((await S().mjt.onAward(aw)).reason, "duplicate");
  // flag off = old behaviour: a new achievement pays again
  await S().achievements.record(m.id, "quiz_passed", "pz_q2"); await S().mjtRewards.settle();
  const q2 = await db().get("SELECT status, amount FROM mjt_reward_entries WHERE user_id=$1 AND ref='pz_q2'", [m.id]);
  assert.equal(q2.status, "posted"); assert.equal(Number(q2.amount), DEF.mjt.sources.quiz_passed.amount * UNIT);
  assert.ok(await bal(m) >= DEF.mjt.sources.quiz_passed.amount * UNIT, "paid (plus the daily-activity bonus, as before)");
});

test("5 · spending refused with the Arabic message; what a member already owns keeps working; reads stay open", async () => {
  const b = await mk("pz_buy"), r = await mk("pz_other");
  await fund(b, 400);
  const list = await b.req("GET", "/api/mjt/services"); assert.equal(list.status, 200, list.error);
  const st = list.services.find((s) => s.key === "studio_extended"); assert.ok(st && st.canBuy, "studio_extended purchasable before the pause");
  const p = await b.req("POST", `/api/mjt/services/${st.id}/purchase`, { priceVersion: st.priceVersion, ikey: key("buy") }); assert.equal(p.purchased, true, p.error);
  await db().run("INSERT INTO mjt_entitlements(id,user_id,service_id,target_key,purchase_id,starts_at,expires_at,status,created_at) VALUES('ent_pz_course',$1,$2,'course:c_pz',NULL,$3,NULL,'active',$3)", [b.id, st.id, iso(now)]);
  const balBefore = await bal(b);
  await pause();
  clear(); const ov = await b.req("GET", "/api/studio/overview?days=180"); assert.equal(ov.status, 200, "studio_extended bought before the pause still works");
  assert.equal(await S().mjtServices.allows(b.id, "course:c_pz"), true, "a course unlocked with MJT stays open");
  const l2 = await b.req("GET", "/api/mjt/services"); assert.equal(l2.pause.paused, true); assert.ok(l2.services.every((s) => !s.canBuy));
  const q = l2.services.find((s) => s.key === "quota_collections");
  clear(); const p2 = await b.req("POST", `/api/mjt/services/${q.id}/purchase`, { priceVersion: q.priceVersion, ikey: key("buy") }); assert.equal(p2.status, 409); assert.equal(p2.code, "mjt_paused"); assert.match(p2.error, /موقوف مؤقتاً/);
  clear(); const t = await b.req("POST", "/api/mjt/transfers", { to: r.handle, amount: "5", ikey: key("x") }); assert.equal(t.status, 409); assert.equal(t.code, "mjt_paused"); assert.match(t.error, /رصيدك/);
  clear(); const tp = await b.req("POST", "/api/mjt/posts/p_any/tips", { amount: "5", ikey: key("t") }); assert.equal(tp.status, 409); assert.equal(tp.code, "mjt_paused");
  clear(); const ap = await b.req("POST", "/api/mjt/posts/p_any/appreciate", { amount: 5, ikey: key("a") }); assert.equal(ap.status, 409); assert.equal(ap.code, "mjt_paused");
  await rejects(S().mjt.adjust(owner, { ikey: key("adj"), handle: b.handle, amount: "1", reason: "تعديل أثناء الإيقاف" }), "mjt_paused");
  await rejects(S().mjt.spend(b.id, UNIT, { ikey: key("sp") }), "mjt_paused");
  const me = await b.req("GET", "/api/mjt/me"); assert.equal(me.status, 200); assert.equal(me.balance.units, balBefore); assert.equal(me.send.allowed, false); assert.match(me.send.note, /موقوف مؤقتاً/); assert.equal(me.pause.paused, true);
  assert.equal((await b.req("GET", "/api/mjt/history")).status, 200);
  const w = await b.req("GET", "/api/mjt/wallet"); assert.equal(w.status, 200); assert.equal(w.pause.paused, true); assert.deepEqual(w.ways, []);
  const cfg = await b.req("GET", "/api/mjt/config"); assert.equal(cfg.pause.paused, true); assert.equal(cfg.earn.enabled, false);
  assert.equal(await bal(b), balBefore);
  await resume();
  clear(); const t2 = await b.req("POST", "/api/mjt/transfers", { to: r.handle, amount: "5", ikey: key("x") }); assert.equal(t2.status, 200, "flag off: transfers work as before — " + t2.error);
  assert.equal(await bal(r), 5 * UNIT);
});

const TABLES = [
  ["mjt_accounts", "SELECT id, balance, status, receive FROM mjt_accounts ORDER BY id"],
  ["mjt_tx", "SELECT id, ikey, kind, amount FROM mjt_tx ORDER BY id"],
  ["mjt_entries", "SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM mjt_entries"],
  ["mjt_audit", "SELECT COUNT(*) n FROM mjt_audit"],
  ["mjt_reward_entries", "SELECT id, status, amount, decides FROM mjt_reward_entries ORDER BY id"],
  ["mjt_mining", "SELECT id, status, amount FROM mjt_mining ORDER BY id"],
  ["mjt_checkins", "SELECT user_id, day FROM mjt_checkins ORDER BY user_id, day"],
  ["mjt_transfer_holds", "SELECT id, status FROM mjt_transfer_holds ORDER BY id"],
  ["mjt_service_purchases", "SELECT id, status FROM mjt_service_purchases ORDER BY id"],
  ["mjt_entitlements", "SELECT id, status, expires_at FROM mjt_entitlements ORDER BY id"],
  ["mjt_services", "SELECT id, enabled, cost, price_version FROM mjt_services ORDER BY id"],
  ["mjt_reward_sources", "SELECT key, enabled, amount, updated_at FROM mjt_reward_sources ORDER BY key"],
  ["mjt_settings", "SELECT key, value FROM mjt_settings WHERE key <> 'pause_windows' ORDER BY key"],
  ["mjt_point_links", "SELECT id, status, amount, clawed FROM mjt_point_links ORDER BY id"],
  ["community_mjt_rewards", "SELECT id, status, reversed FROM community_mjt_rewards ORDER BY id"]
];
const fingerprint = async () => { const out = {}; for (const [k, sql] of TABLES) out[k] = JSON.stringify(await db().all(sql)); return out; };

test("6 · no data loss: every MJT write path tried while paused leaves every MJT table exactly as it was; verify() stays ok", async () => {
  const y = await mk("pz_keep", { ageDays: 1 }), z = await mk("pz_keep2"), old = await mk("pz_keep3");
  await fund(y, 30); await fund(z, 30);
  await S().achievements.record(y.id, "quiz_passed", "pz_keep_les"); await S().mjtRewards.settle(); // pending earn
  const x = await y.req("POST", "/api/mjt/transfers", { to: z.handle, amount: "3", ikey: key("x") }); assert.ok(x.pending, x.error); // pending hold
  clear(); assert.equal((await old.req("POST", "/api/mjt/mining/start")).started, true); // a session that finishes during the pause
  await db().run("INSERT INTO points_awards(id,user_id,kind,source_id,points,status,day,created_at) VALUES('pa_pz2',$1,'answer_accepted','pz_src2',4,'active',$2,$3)", [z.id, iso(now).slice(0, 10), iso(now)]);
  assert.equal((await S().mjt.onAward(await db().get("SELECT * FROM points_awards WHERE id='pa_pz2'"))).minted, true);
  await db().run("UPDATE points_awards SET status='reversed' WHERE id='pa_pz2'"); // content removed later → a clawback is owed
  await db().run("INSERT INTO community_mjt_rewards(id,community,user_id,payer_id,kind,ref_id,amount,tx_id,status,created_at) VALUES('cr_pz1','c_pz',$1,$2,'post','p_pz_gone',10000000,NULL,'paid',$3)", [z.id, y.id, iso(now)]);
  const hold = await db().get("SELECT id FROM mjt_transfer_holds WHERE from_id=$1", [y.id]);
  const entry = await db().get("SELECT id FROM mjt_reward_entries WHERE user_id=$1 AND status='pending'", [y.id]);
  now += 30 * HOUR; await pause();
  const before = await fingerprint();
  const tries = [
    () => old.req("POST", "/api/mjt/mining/claim"), () => old.req("POST", "/api/mjt/mining/start"), () => z.req("POST", "/api/mjt/checkin"),
    () => z.req("POST", "/api/mjt/transfers", { to: y.handle, amount: "1", ikey: key("x") }), () => z.req("POST", "/api/mjt/posts/p_any/tips", { amount: "5", ikey: key("t") }),
    () => z.req("POST", "/api/mjt/posts/p_any/appreciate", { amount: 5, ikey: key("a") }), () => z.req("POST", "/api/mjt/services/svc_studio_extended/purchase", { priceVersion: 1, ikey: key("b") }),
    () => S().mjtRewards.decide(SYSU, entry.id, { reason: "اختبار" }, true), () => S().mjtRewards.decide(SYSU, entry.id, { reason: "رفض اختبار" }, false),
    () => S().mjtSafety.decideHold(SYSU, hold.id, { reason: "اختبار" }, true), () => S().mjtSafety.decideHold(SYSU, hold.id, { reason: "رفض اختبار" }, false),
    () => AR().sweep({ now: new Date(now + 20 * DAY) }), () => AR().sweep({ now: new Date(now + 40 * DAY) }),
    () => S().mjtRewards.ensureSources(), () => S().mjtServices.syncCourses(), () => S().mjt.convert("system"), () => S().mjt.reconcile(),
    () => S().mjt.onAwardReversed("pa_pz2"), () => S().cintegrations.reverse("cr_pz1", "content_removed"), () => S().cintegrations.reconcileRewards(),
    () => S().mjt.ownerGrant("100:pzgrant"), () => S().mjt.adjust(owner, { ikey: key("adj"), handle: z.handle, amount: "-1", reason: "خصم أثناء الإيقاف" }),
    () => S().mjt.spend(z.id, UNIT, { ikey: key("sp") }), () => S().mjtRewards.refundCredit(z.id, { amount: UNIT, ref: "x", reason: "x", ikey: key("rf") }),
    async () => { await S().achievements.record(z.id, "quiz_passed", "pz_keep_q"); await S().mjtRewards.settle(); }, () => S().mjtRewards.offer("wiki_edit", z.id, "pz_keep_w", { at: iso(now) })
  ];
  for (const f of tries) { clear(); try { await f(); } catch { /* refusals are expected */ } }
  const after = await fingerprint();
  for (const [k] of TABLES) assert.equal(after[k], before[k], k + " changed while paused");
  assert.equal((await S().mjt.verify()).ok, true);
  await resume();
  // after the pause the rights kept are honoured: the session pays its fixed amount, the owed clawback runs in reconcile
  clear(); const c = await old.req("POST", "/api/mjt/mining/claim"); assert.equal(c.claimed, "5", c.error);
  await S().mjt.reconcile();
  assert.equal((await db().get("SELECT status FROM mjt_point_links WHERE award_id='pa_pz2'")).status, "clawed");
  assert.equal((await S().mjt.verify()).ok, true);
});

test("7 · ensureSources() writes nothing while paused (a boot cannot undo the pause); the ledger refuses a new transaction", async () => {
  await pause();
  await db().run("UPDATE mjt_reward_sources SET enabled=0 WHERE key='wiki_edit'");
  const since0 = (await db().get("SELECT value FROM mjt_settings WHERE key='reward_since'"))?.value ?? null;
  const r = await S().mjtRewards.ensureSources(); assert.equal(r.paused, true);
  assert.equal(Number((await db().get("SELECT enabled FROM mjt_reward_sources WHERE key='wiki_edit'")).enabled), 0, "not re-enabled during the pause");
  assert.equal((await db().get("SELECT value FROM mjt_settings WHERE key='reward_since'"))?.value ?? null, since0, "reward_since untouched");
  const led = S().mjt.ledger, ik = key("led");
  await rejects(db().tx((t) => led.post(t, { ikey: ik, kind: "adjustment", actorId: "system", userId: owner.id, lines: [{ account: "sys:mint", amount: -UNIT }, { account: "user:" + owner.id, amount: UNIT }] })), "mjt_paused");
  assert.equal(await db().get("SELECT id FROM mjt_tx WHERE ikey=$1", [ik]), undefined);
  await resume();
  await S().mjtRewards.ensureSources();
  assert.equal(Number((await db().get("SELECT enabled FROM mjt_reward_sources WHERE key='wiki_edit'")).enabled), 1, "flag off: ensureSources works as before");
  const w = await db().get("SELECT value FROM mjt_settings WHERE key='pause_windows'"); assert.ok(w, "pause windows are recorded");
  assert.ok(JSON.parse(w.value).every((x) => x.from && x.to), "every window closed after resume");
});

test("8 · a boot with the CODE default (no override) on a fresh database is paused and writes no reward source", async () => {
  await H.app.close();
  H = await boot({ mjtPause: undefined, mjtOpts: { autoConvert: false, jobs: false }, pointsOpts: { jobs: false }, autoRulesOpts: { jobs: false } });
  await S().mjt.ready; await S().mjtRewards.ready;
  assert.equal(H.app.ctx.mjtPause.on(), true);
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM mjt_reward_sources")).n), 0, "nothing seeded / enabled while paused");
  const w = await db().get("SELECT value FROM mjt_settings WHERE key='pause_windows'"); assert.ok(w && JSON.parse(w.value)[0].to === null, "the boot opened the pause window");
  const cfg = await new H.Client().req("GET", "/api/mjt/config"); assert.equal(cfg.pause.paused, true); assert.match(cfg.pause.message, /رصيدك/);
});
