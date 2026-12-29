/* REPO-P1.2 — Actor Context on the MJT path: the account an operation is written on and the human (or system job) that did
 * it are recorded apart. mjt_tx.actor_id = the human or "system"; mjt_audit.detail.actor = { actingAccountId, actorRole,
 * actorType, via, systemName? }. Owner acting as an organisation → the owner, never the org; editors stay 403 on money routes;
 * automated work names its job; legacy callers and legacy rows keep working; the actor never causes an idempotency conflict
 * and never moves money. SQLite + PostgreSQL (TEST_DATABASE_URL). */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const L = require("../lib/mjt-ledger");
const ACT = require("../lib/actor");

let H, own, ed, p, r, staff, org, now = Date.now();
const DAY = 864e5, U = L.UNIT;
const db = () => H.app.ctx.db, M = () => H.app.ctx.services.mjt, RW = () => H.app.ctx.services.mjtRewards;
const OLD = new Date(Date.now() - 40 * DAY).toISOString();
let seq = 0; const key = () => `p12_${Date.now().toString(36)}_${++seq}`;
async function mk(handle) {
  H.app.ctx.rl.w.clear();
  const cl = new H.Client(); const res = await cl.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(res.status, 200, res.error); cl.id = res.user.id; cl.handle = handle;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [OLD, cl.id]);
  return cl;
}
const bal = (uid) => M().ledger.balanceOf(db(), L.userAcc(uid));
/** legacy caller (no actor): a plain staff-style mint, exactly as before P1.2 */
const fund = (uid, mjt, k = key()) => db().tx(async (t) => { await M().ledger.lock(t, [L.userAcc(uid)]); return M().ledger.post(t, { ikey: "fund:" + k, kind: "adjustment", actorId: "fixture", userId: uid, refType: "staff", allowFrozen: true, lines: [{ account: L.SYS.mint, amount: -mjt * U }, { account: L.userAcc(uid), amount: mjt * U }] }); });
const txOf = (ikey) => db().get("SELECT * FROM mjt_tx WHERE ikey=$1", [ikey]);
const nEntries = async () => Number((await db().get("SELECT COUNT(*) n FROM mjt_reward_entries")).n);
const auditOf = async (txId) => { const a = await db().get("SELECT * FROM mjt_audit WHERE tx_id=$1 AND action LIKE 'tx:%'", [txId]); return { ...a, detail: JSON.parse(a.detail) }; };
const AS = () => ({ "X-Act-As": org });

test.before(async () => {
  H = await boot({ mjtOpts: { autoConvert: false, jobs: false }, mjtSafetyOpts: { testSettings: { identity: { enabled: false }, caps: { enabled: false } } }, pointsOpts: { jobs: false }, miningOpts: { now: () => now } });
  await M().ready;
  own = await mk("p12_owner"); ed = await mk("p12_editor"); p = await mk("p12_person"); r = await mk("p12_recv"); staff = await mk("p12_staff");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [staff.id]);
  await M().dropMinAge();
  org = (await own.req("POST", "/api/orgs", { name: "مؤسسة الهوية", handle: "p12_org" })).org.id;
  await db().run("UPDATE users SET created_at=$1 WHERE id=$2", [OLD, org]);
  assert.equal((await own.req("POST", `/api/orgs/${org}/invites`, { handle: ed.handle, role: "editor" })).status, 200);
  const inv = (await ed.req("GET", "/api/org-invites")).invites.find((i) => i.org === org); await ed.req("POST", `/api/org-invites/${inv.id}/accept`);
  for (const u of [own.id, p.id, org]) await fund(u, 100);
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("personal transfer: the person is the account and the actor", async () => {
  const k = key(), res = await p.req("POST", "/api/mjt/transfers", { to: r.handle, amount: "2", ikey: k });
  assert.equal(res.status, 200, res.error);
  const t = await txOf(`xfer:${p.id}:${k}`); assert.equal(t.user_id, p.id); assert.equal(t.actor_id, p.id);
  const a = await auditOf(t.id); assert.equal(a.actor_id, p.id);
  assert.deepEqual(a.detail.actor, { actingAccountId: p.id, actorRole: "self", actorType: "user", via: "http" });
});

test("owner acting as the organisation: the org owns the transfer and the tip, the owner is the actor", async () => {
  const o0 = await bal(own.id), g0 = await bal(org);
  const k = key(), res = await own.req("POST", "/api/mjt/transfers", { to: r.handle, amount: "3", ikey: k }, AS());
  assert.equal(res.status, 200, res.error);
  const t = await txOf(`xfer:${org}:${k}`); assert.ok(t, "written on the organisation's key");
  assert.equal(t.user_id, org, "the account is the organisation"); assert.equal(t.actor_id, own.id, "the actor is the owner, not the org");
  const a = await auditOf(t.id); assert.equal(a.actor_id, own.id);
  assert.deepEqual(a.detail.actor, { actingAccountId: org, actorRole: "owner", actorType: "owner", via: "http" });
  // a tip on a member's post, as the organisation
  const post = (await r.req("POST", "/api/posts", { text: "منشور للإكرامية " + key() })).post;
  const kt = key(), tip = await own.req("POST", `/api/mjt/posts/${post.id}/tips`, { amount: "1", ikey: kt }, AS());
  assert.equal(tip.status, 200, tip.error);
  const tt = await txOf(`tip:${org}:${kt}`); assert.equal(tt.user_id, org); assert.equal(tt.actor_id, own.id);
  assert.equal((await auditOf(tt.id)).detail.actor.actorType, "owner");
  // money moved on the org wallet only; the owner's personal wallet is untouched
  assert.equal(g0 - (await bal(org)), 4 * U); assert.equal(await bal(own.id), o0);
});

test("editor acting as the organisation: MJT money routes stay 403, nothing is written", async () => {
  const n0 = Number((await db().get("SELECT COUNT(*) n FROM mjt_tx")).n), g0 = await bal(org);
  const post = (await r.req("POST", "/api/posts", { text: "منشور " + key() })).post;
  for (const [path, body] of [["/api/mjt/transfers", { to: r.handle, amount: "1", ikey: key() }], [`/api/mjt/posts/${post.id}/tips`, { amount: "1", ikey: key() }], ["/api/mjt/checkin", {}], ["/api/mjt/mining/start", {}]]) {
    assert.equal((await ed.req("POST", path, body, AS())).status, 403, path);
  }
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM mjt_tx")).n), n0); assert.equal(await bal(org), g0);
  // the editor's own (personal) transfer is the editor's
  await fund(ed.id, 5); const k = key();
  assert.equal((await ed.req("POST", "/api/mjt/transfers", { to: r.handle, amount: "1", ikey: k })).status, 200);
  const t = await txOf(`xfer:${ed.id}:${k}`); assert.equal(t.user_id, ed.id); assert.equal(t.actor_id, ed.id);
});

test("system work: points reward and clawback, check-in, mining, owner grant — actor_id \"system\" with a named job, never the beneficiary", async () => {
  const sys = async (ikey, name, account) => {
    const t = await txOf(ikey); assert.ok(t, ikey); assert.equal(t.actor_id, "system", ikey);
    const a = await auditOf(t.id); assert.equal(a.actor_id, "system");
    assert.equal(a.detail.actor.actorType, "system"); assert.equal(a.detail.actor.systemName, name); assert.equal(a.detail.actor.actorRole, null);
    assert.equal(a.detail.actor.actingAccountId, account); return t;
  };
  // points award → MJT (mjt.onAward) and its clawback
  const aid = "pa_p12_" + key();
  const m = await M().onAward({ id: aid, user_id: p.id, kind: "answer_accepted", points: 2, status: "active", created_at: new Date().toISOString() });
  assert.equal(m.minted, true, JSON.stringify(m));
  const rt = await sys("reward:" + aid, L.MJT_SYSTEM.pointsReward, p.id); assert.equal(rt.user_id, p.id, "the beneficiary stays the account");
  assert.equal((await M().onAwardReversed(aid)).clawed, 2 * U);
  const link = await db().get("SELECT id FROM mjt_point_links WHERE award_id=$1", [aid]);
  await sys("claw:" + link.id, L.MJT_SYSTEM.pointsClawback, p.id);
  assert.equal((await M().onAwardReversed(aid)).clawed, 0, "a second clawback takes nothing");
  // daily check-in (HTTP-triggered, automated reward)
  const ci = await p.req("POST", "/api/mjt/checkin"); assert.equal(ci.status, 200, ci.error); assert.equal(ci.credited, true);
  const day = new Date(now).toISOString().slice(0, 10);
  const ct = await sys(`checkin:${p.id}:${day}`, L.MJT_SYSTEM.checkin, p.id);
  assert.equal((await auditOf(ct.id)).detail.actor.via, "http");
  assert.equal((await p.req("POST", "/api/mjt/checkin")).credited, false, "no second check-in");
  // a finished mining session
  assert.equal((await r.req("POST", "/api/mjt/mining/start")).started, true);
  const s = await db().get("SELECT id FROM mjt_mining WHERE user_id=$1 AND status='active'", [r.id]);
  now += DAY + 1000;
  const cl = await r.req("POST", "/api/mjt/mining/claim"); assert.equal(cl.status, 200, cl.error);
  await sys("mine:" + s.id, L.MJT_SYSTEM.miningClaim, r.id);
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM mjt_tx WHERE ikey=$1", ["mine:" + s.id])).n), 1);
  // the MJT_OWNER_GRANT boot grant and its undo
  const gk = "p12grant" + seq;
  assert.equal((await M().ownerGrant(`3:${gk}:${staff.handle}`)).replayed, false);
  const g = await sys(`owner-grant:${gk}`, L.MJT_SYSTEM.ownerGrant, staff.id);
  assert.equal((await M().ownerGrantUndo(gk)).replayed, false);
  const u = await sys(`owner-grant-undo:${gk}`, L.MJT_SYSTEM.ownerGrantUndo, staff.id); assert.equal(u.reverses, g.id);
});

test("achievement reward (bus) is system, staff approval is staff, the automatic release is system", async () => {
  const k = "p12_rw_" + key();
  // a held earn (pending) written by the engine for an automated source → actor_id "system"
  const held = await RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "اختبار", ikey: k, pending: "test_hold", actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) });
  assert.equal(held.pending, true); assert.equal(held.entry.actor_id, "system");
  // staff approves → the ledger row names the admin as staff
  const ap = await RW().decide({ id: staff.id, role: "admin" }, held.entry.id, { reason: "موافقة" }, true);
  const e = await db().get("SELECT * FROM mjt_reward_entries WHERE decides=$1", [held.entry.id]);
  assert.equal(e.actor_id, staff.id); const t = await db().get("SELECT * FROM mjt_tx WHERE id=$1", [e.tx_id]);
  assert.equal(t.actor_id, staff.id); assert.equal((await auditOf(t.id)).detail.actor.actorType, "staff"); assert.ok(ap.entry);
  // the auto-rules release (user id "system") → system, named
  const k2 = "p12_rw2_" + key();
  const h2 = await RW().credit(p.id, { amount: U, source: "checkin", ref: k2, reason: "اختبار", ikey: k2, pending: "test_hold", actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) });
  await RW().decide({ id: "system", role: "admin", handle: "system" }, h2.entry.id, { reason: "إفراج تلقائي" }, true);
  const e2 = await db().get("SELECT * FROM mjt_reward_entries WHERE decides=$1", [h2.entry.id]);
  const a2 = await auditOf(e2.tx_id); assert.equal(a2.actor_id, "system"); assert.equal(a2.detail.actor.systemName, L.MJT_SYSTEM.rewardRelease);
});

test("community reward and its reversal: system executor, the payer and the beneficiary stay in the account fields", async () => {
  const S = H.app.ctx.services;
  const cid = (await own.req("POST", "/api/communities", { name: "مجتمع المكافآت " + seq, type: "public" })).community.id;
  await db().run("UPDATE communities SET settings=$1 WHERE id=$2", [JSON.stringify({ mjtRewards: { enabled: true, perPost: U, perAnswer: U, memberDailyCap: 5 * U, communityDailyCap: 10 * U } }), cid]);
  await p.req("PUT", `/api/communities/${cid}/membership`);
  const o0 = await bal(own.id), p0 = await bal(p.id);
  const ref = "ps_p12_" + key();
  const out = await S.cintegrations.reward(cid, p.id, "post", ref); assert.equal(out.paid, true, JSON.stringify(out));
  const t = await db().get("SELECT * FROM mjt_tx WHERE id=$1", [out.txId]);
  assert.equal(t.actor_id, "system"); assert.equal(t.user_id, p.id, "beneficiary"); assert.equal(t.other_id, own.id, "payer");
  const a = await auditOf(t.id); assert.equal(a.detail.actor.systemName, L.MJT_SYSTEM.communityReward); assert.equal(a.detail.actor.actingAccountId, own.id);
  assert.equal(o0 - (await bal(own.id)), U); assert.equal((await bal(p.id)) - p0, U);
  assert.equal((await S.cintegrations.reward(cid, p.id, "post", ref)).reason, "duplicate");
  const row = await db().get("SELECT id FROM community_mjt_rewards WHERE tx_id=$1", [t.id]);
  assert.equal((await S.cintegrations.reverse(row.id, "content_removed")).reversed, U);
  const rv = await txOf("crwrev:" + row.id); assert.equal(rv.actor_id, "system"); assert.equal(rv.reverses, t.id);
  assert.equal((await auditOf(rv.id)).detail.actor.systemName, L.MJT_SYSTEM.communityReversal);
  assert.equal((await bal(own.id)), o0); assert.equal(await bal(p.id), p0);
  assert.equal((await S.cintegrations.reverse(row.id, "content_removed")).reversed, 0, "no second reversal");
});

test("ledger: an actor never causes an idempotency conflict, legacy actorId still works, an invalid actor is refused before SQL", async () => {
  const led = M().ledger, k = "p12_idem_" + key();
  const j = (extra) => ({ ikey: k, kind: "transfer", userId: p.id, otherId: r.id, refType: "transfer", lines: [{ account: L.userAcc(p.id), amount: -U }, { account: L.userAcc(r.id), amount: U }], ...extra });
  const first = await db().tx((t) => led.post(t, j({ actor: ACT.personal(p.id) })));
  const again = await db().tx((t) => led.post(t, j({ actor: ACT.staff({ id: staff.id, role: "admin" }, p.id) })));
  assert.equal(again.replayed, true); assert.equal(again.tx.id, first.tx.id); assert.equal(again.tx.actor_id, p.id, "the original actor is kept");
  const legacyReplay = await db().tx((t) => led.post(t, j({ actorId: "someone_else" })));
  assert.equal(legacyReplay.replayed, true);
  await assert.rejects(() => db().tx((t) => led.post(t, j({ amountChanged: 1, lines: [{ account: L.userAcc(p.id), amount: -2 * U }, { account: L.userAcc(r.id), amount: 2 * U }] }))), (e) => e.code === "idempotency_conflict");
  // legacy actorId only: stored exactly as before, no actor block
  const lk = "p12_leg_" + key(), lg = await db().tx((t) => led.post(t, { ...j({ actorId: "legacy_1" }), ikey: lk }));
  assert.equal(lg.tx.actor_id, "legacy_1"); assert.equal((await auditOf(lg.tx.id)).detail.actor, undefined);
  const n0 = Number((await db().get("SELECT COUNT(*) n FROM mjt_tx")).n);
  for (const bad of [{ actor: { ...ACT.personal(p.id), actorType: "staff" } }, { actor: { actorType: "user" } }, { actor: ACT.personal(p.id), actorId: r.id }]) {
    await assert.rejects(() => db().tx((t) => led.post(t, { ...j(bad), ikey: "p12_bad_" + key() })), (e) => /^MJT: /.test(e.message));
  }
  assert.equal(Number((await db().get("SELECT COUNT(*) n FROM mjt_tx")).n), n0, "nothing written");
  // a service refuses an actor context for another account
  const prow = await db().get("SELECT * FROM users WHERE id=$1", [p.id]);
  await assert.rejects(() => M().transfer(prow, { to: r.handle, amount: "1", ikey: key() }, ACT.personal(r.id)), /another account/);
});

test("legacy reward rows (actor_id NULL) replay without 409; other fields still checked", async () => {
  const k = "p12_old_" + key();
  // a pre-P1.2 automated pending entry: no actor
  const old = await RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "قديم", ikey: k, pending: "legacy" });
  assert.equal(old.entry.actor_id ?? null, null);
  const rp = await RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "قديم", ikey: k, pending: "legacy", actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) });
  assert.equal(rp.replayed, true, "a legacy NULL row is replayed by the same automated work as system");
  await assert.rejects(() => RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "قديم", ikey: k, pending: "legacy", actor: ACT.staff({ id: staff.id, role: "admin" }, p.id) }), (e) => e.code === "idempotency_conflict", "a human actor is not the legacy system row");
  await assert.rejects(() => RW().credit(p.id, { amount: U, source: "mining", ref: k, reason: "قديم", ikey: k, pending: "legacy", actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) }), (e) => e.code === "idempotency_conflict", "the rest of the operation is still compared");
});

test("legacy NULL entry replayed by the same automated work as system: replayed, no second payment, no new row", async () => {
  const k = "p12_null_" + key(), n0 = await nEntries(), b0 = await bal(p.id);
  const a = await RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "قديم", ikey: k });
  assert.equal(a.replayed, false); assert.equal(a.entry.actor_id ?? null, null);
  const b1 = await bal(p.id), n1 = await nEntries();
  assert.equal(b1 - b0, U); assert.equal(n1, n0 + 1);
  const rp = await RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "قديم", ikey: k, actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) });
  assert.equal(rp.replayed, true); assert.equal(rp.entry.id, a.entry.id);
  assert.equal(rp.entry.actor_id ?? null, null, "the stored row keeps its legacy NULL actor");
  assert.equal(await bal(p.id), b1, "the reward is not paid twice");
  assert.equal(await nEntries(), n1, "no second journal row");
  assert.equal((await db().get("SELECT COUNT(*) n FROM mjt_tx WHERE ikey=$1", ["rw:" + k])).n, 1);
  // a different amount or a different source is still a conflict
  await assert.rejects(() => RW().credit(p.id, { amount: 2 * U, source: "checkin", ref: k, reason: "قديم", ikey: k, actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) }), (e) => e.status === 409 && e.code === "idempotency_conflict");
  await assert.rejects(() => RW().credit(p.id, { amount: U, source: "mining", ref: k, reason: "قديم", ikey: k, actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) }), (e) => e.status === 409 && e.code === "idempotency_conflict");
  assert.equal(await bal(p.id), b1); assert.equal(await nEntries(), n1);
});

test("a system entry is not matched by a legacy caller that passes no actor: 409, row and balances unchanged", async () => {
  const k = "p12_sys_" + key(), n0 = await nEntries(), b0 = await bal(p.id);
  const a = await RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "جديد", ikey: k, actor: ACT.system(L.MJT_SYSTEM.checkin, p.id) });
  assert.equal(a.replayed, false); assert.equal(a.entry.actor_id, "system");
  const b1 = await bal(p.id), n1 = await nEntries();
  assert.equal(b1 - b0, U); assert.equal(n1, n0 + 1);
  const row = await db().get("SELECT * FROM mjt_reward_entries WHERE idempotency_key=$1", [k]);
  // the compatibility is one-way: NULL ≡ system is not symmetric
  await assert.rejects(() => RW().credit(p.id, { amount: U, source: "checkin", ref: k, reason: "جديد", ikey: k }), (e) => e.status === 409 && e.code === "idempotency_conflict");
  assert.equal(await bal(p.id), b1, "no balance moves");
  assert.equal(await nEntries(), n1, "no second journal row");
  assert.deepEqual(await db().get("SELECT * FROM mjt_reward_entries WHERE idempotency_key=$1", [k]), row, "the original row and its actor never change");
  assert.equal((await db().get("SELECT COUNT(*) n FROM mjt_tx WHERE ikey=$1", ["rw:" + k])).n, 1, "the reward is never paid again");
});

test("reversal: refund of a spend keeps `reverses`, names its own actor, leaves the original untouched", async () => {
  const sp = await M().spend(p.id, U, { ikey: "p12sp" + key() });
  const before = await db().get("SELECT * FROM mjt_tx WHERE id=$1", [sp.tx.id]);
  const rf = await M().refund(sp.tx.id);
  assert.equal(rf.tx.reverses, sp.tx.id); assert.equal(rf.tx.actor_id, "system");
  assert.equal((await auditOf(rf.tx.id)).detail.actor.systemName, L.MJT_SYSTEM.spendRefund);
  assert.deepEqual(await db().get("SELECT * FROM mjt_tx WHERE id=$1", [sp.tx.id]), before, "original unchanged");
  assert.equal((await M().refund(sp.tx.id)).replayed, true);
});

test("the actor alone moves no money: same transfer with and without an actor → same balances and entry counts; verify ok", async () => {
  const x = await mk("p12_x"), y = await mk("p12_y"); await fund(x.id, 10); await fund(y.id, 10);
  const run = async (u, actor) => {
    const row = await db().get("SELECT * FROM users WHERE id=$1", [u.id]), k = key();
    await M().transfer(row, { to: r.handle, amount: "2.5", ikey: k }, actor);
    const t = await txOf(`xfer:${u.id}:${k}`);
    return { bal: await bal(u.id), entries: Number((await db().get("SELECT COUNT(*) n FROM mjt_entries WHERE tx_id=$1", [t.id])).n), actor: t.actor_id };
  };
  const legacy = await run(x), withActor = await run(y, ACT.personal(y.id));
  assert.deepEqual({ ...legacy, actor: null }, { ...withActor, actor: null });
  assert.equal(legacy.actor, x.id); assert.equal(withActor.actor, y.id);
  const v = await M().verify(); assert.equal(v.ok, true, JSON.stringify(v.problems));
});

test("a personal reward never lands on the organisation wallet and an org operation never touches the owner's", async () => {
  const o0 = await bal(own.id), g0 = await bal(org), aid = "pa_p12o_" + key();
  assert.equal((await M().onAward({ id: aid, user_id: own.id, kind: "answer_accepted", points: 1, status: "active", created_at: new Date().toISOString() })).minted, true);
  assert.equal((await bal(own.id)) - o0, U); assert.equal(await bal(org), g0);
  const k = key(); assert.equal((await own.req("POST", "/api/mjt/transfers", { to: r.handle, amount: "1", ikey: k }, AS())).status, 200);
  assert.equal((await bal(own.id)) - o0, U, "owner wallet unchanged by the org transfer"); assert.equal(g0 - (await bal(org)), U);
});
