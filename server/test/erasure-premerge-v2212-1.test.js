/* v2.212.1 (pre-merge round, PR #66) — two last fixes:
 *  (R) a worker whose erasure lease has EXPIRED can no longer reschedule the request (nor revive its lease with a late renewal),
 *      even when no other worker has claimed it yet; the next worker recovers it and completes it.
 *  (M) the buyers' retention after a seller's erasure is 12 CALENDAR months (month ends, February, leap years), and the 30-day
 *      notice and the final purge both follow that computed date.
 * Runs on SQLite, and on an isolated PostgreSQL schema when TEST_DATABASE_URL is set. Never touches production. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { piStub, users, DAY } = require("./pi-stub");
const { addCalendarMonths } = require("../services/digital");
const path = require("node:path"), os = require("node:os");
const STDIR = path.join(os.tmpdir(), "mp-premerge-v22121-" + process.pid + "-" + Date.now());

process.env.LOG_SILENT = "1";
const stub = piStub("sk_test_premerge_2212_1");
let H, U;
const db = () => H.app.ctx.db, S = () => H.app.ctx.services;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const ts = (v) => (v == null ? null : new Date(v).toISOString());
const meta = (d) => (typeof d.meta === "string" ? JSON.parse(d.meta || "{}") : d.meta || {});
const dsrOf = (uid) => db().get("SELECT * FROM dsr_requests WHERE user_id=$1 AND kind='delete' ORDER BY created_at DESC LIMIT 1", [uid]);
async function scheduleDue(c) {
  const r = await c.req("POST", "/api/me/privacy/deletion", { confirm: "حذف", password: "secret123" }); assert.equal(r.status, 200, r.error);
  await db().run("UPDATE dsr_requests SET scheduled_for=$1 WHERE id=$2", [iso(-1000), r.id]);
  return r.id;
}
/** hold the seller-retention step of the next erasure on a gate; then let it fail or pass */
function holdRetain() {
  const d = S().digital, orig = d.retainForErasedSeller; let open; const h = { hit: false, fail: false };
  const gate = new Promise((r) => { open = r; });
  d.retainForErasedSeller = async (uid) => { d.retainForErasedSeller = orig; h.hit = true; await gate; if (h.fail) throw new Error("simulated step failure"); return orig(uid); };
  h.release = ({ fail }) => { h.fail = fail; open(); };
  h.restore = () => { d.retainForErasedSeller = orig; };
  return h;
}

test.before(async () => {
  delete process.env.COMPLIANCE_DELETION_GRACE_DAYS; delete process.env.DIGITAL_RETENTION_DAYS; delete process.env.DIGITAL_RETENTION_MONTHS;
  H = await boot({ piOpts: { env: stub.env, fetch: stub.fetch, jobs: false }, tipsOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, creatorSubsOpts: { jobs: false }, pricingOpts: { jobs: false }, digitalOpts: { jobs: false }, storageDir: STDIR });
  U = users(H, stub);
  await U.mk("v2_admin"); // the first account is admin on this branch
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

/* ---------------- R: reschedule only with a valid lease ---------------- */
test("R1: the lease expires while a step that then FAILS is running → the old worker changes nothing; a new worker recovers and completes", async () => {
  const u = await U.mk("v2_r1"); const rid = await scheduleDue(u);
  const h = holdRetain();
  try {
    const A = S().compliance.processDueDeletions({ worker: "w_old", leaseMs: 60e3 }); // its first renewal is 20 s away
    while (!h.hit) await sleep(10);
    const expired = iso(-1000); // the lease runs out; nobody has claimed the request yet
    await db().run("UPDATE dsr_requests SET lease_until=$1 WHERE id=$2", [expired, rid]);
    const before = await dsrOf(u.id);
    h.release({ fail: true });
    assert.deepEqual(await A, [], "nothing completed");
    const d = await dsrOf(u.id);
    assert.equal(d.status, "processing", "not rescheduled by a worker that no longer owns it");
    assert.equal(d.lease_owner, "w_old"); assert.equal(ts(d.lease_until), ts(expired), "lease left as it was");
    assert.equal(ts(d.updated_at), ts(before.updated_at)); assert.equal(meta(d).lastError, undefined, "no error written");
    assert.equal(Number(d.attempts), 1);
    // the next worker takes the expired lease over and finishes the erasure
    assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_new" }), [u.id]);
    const e = await dsrOf(u.id);
    assert.equal(e.status, "completed"); assert.equal(e.lease_owner, "w_new"); assert.equal(Number(e.attempts), 2);
    assert.equal((await db().get("SELECT status FROM users WHERE id=$1", [u.id])).status, "deleted");
  } finally { h.restore(); }
});

test("R2: with a valid lease the failure path still reschedules (unchanged behaviour)", async () => {
  const u = await U.mk("v2_r2"); await scheduleDue(u);
  const h = holdRetain();
  try {
    const A = S().compliance.processDueDeletions({ worker: "w_ok", leaseMs: 60e3 });
    while (!h.hit) await sleep(10);
    h.release({ fail: true });
    assert.deepEqual(await A, []);
    const d = await dsrOf(u.id);
    assert.equal(d.status, "scheduled"); assert.equal(d.lease_owner, null); assert.equal(d.lease_until, null); assert.ok(meta(d).lastError);
    assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_ok2" }), [u.id]);
    assert.equal((await dsrOf(u.id)).status, "completed");
  } finally { h.restore(); }
});

test("R3: a late renewal never revives an expired lease; the stalled worker neither completes nor reschedules", async () => {
  const u = await U.mk("v2_r3"); const rid = await scheduleDue(u);
  const h = holdRetain();
  try {
    const A = S().compliance.processDueDeletions({ worker: "w_late", leaseMs: 3000 }); // renews every 1 s
    while (!h.hit) await sleep(10);
    const expired = iso(-1000);
    await db().run("UPDATE dsr_requests SET lease_until=$1 WHERE id=$2", [expired, rid]);
    await sleep(1400); // at least one renewal attempt runs against the expired lease
    assert.equal(ts((await dsrOf(u.id)).lease_until), ts(expired), "the renewal did not extend an expired lease");
    h.release({ fail: true });
    assert.deepEqual(await A, []);
    const d = await dsrOf(u.id); assert.equal(d.status, "processing"); assert.equal(d.lease_owner, "w_late"); assert.equal(meta(d).lastError, undefined);
    assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_take" }), [u.id]);
    assert.equal((await dsrOf(u.id)).status, "completed");
  } finally { h.restore(); }
});

/* ---------------- M: 12 calendar months ---------------- */
test("M1: calendar months — month ends, February and leap years", () => {
  const c = (from, n, want) => assert.equal(addCalendarMonths(new Date(from), n).toISOString(), want, `${from} + ${n}`);
  c("2026-12-19T09:00:00.000Z", 12, "2027-12-19T09:00:00.000Z");
  c("2027-03-01T00:00:00.000Z", 12, "2028-03-01T00:00:00.000Z"); // 366 days: crosses 2028-02-29
  c("2028-03-01T00:00:00.000Z", 12, "2029-03-01T00:00:00.000Z"); // 365 days
  c("2028-02-29T10:30:15.123Z", 12, "2029-02-28T10:30:15.123Z"); // leap day → last day of February
  c("2027-02-28T12:00:00.000Z", 12, "2028-02-28T12:00:00.000Z"); // not moved to the 29th
  c("2027-01-31T23:59:59.999Z", 12, "2028-01-31T23:59:59.999Z");
  c("2027-03-31T00:00:00.000Z", 12, "2028-03-31T00:00:00.000Z");
  c("2027-04-30T00:00:00.000Z", 12, "2028-04-30T00:00:00.000Z");
  c("2027-12-31T23:00:00.000Z", 12, "2028-12-31T23:00:00.000Z");
  // month-end clamping on shorter periods (same function)
  c("2027-01-29T00:00:00.000Z", 1, "2027-02-28T00:00:00.000Z");
  c("2027-01-30T00:00:00.000Z", 1, "2027-02-28T00:00:00.000Z");
  c("2027-01-31T00:00:00.000Z", 1, "2027-02-28T00:00:00.000Z");
  c("2028-01-31T00:00:00.000Z", 1, "2028-02-29T00:00:00.000Z");
  c("2027-03-31T00:00:00.000Z", 1, "2027-04-30T00:00:00.000Z");
  c("2027-08-31T00:00:00.000Z", 6, "2028-02-29T00:00:00.000Z");
  c("2027-11-30T00:00:00.000Z", 3, "2028-02-29T00:00:00.000Z");
  c("2027-05-31T00:00:00.000Z", -3, "2027-02-28T00:00:00.000Z");
});

test("M2: the service's retention end is 12 calendar months by default", () => {
  const r = (from) => S().digital.retainUntil(new Date(from)).toISOString();
  assert.equal(r("2028-02-29T08:00:00.000Z"), "2029-02-28T08:00:00.000Z");
  assert.equal(r("2027-03-01T08:00:00.000Z"), "2028-03-01T08:00:00.000Z");
  assert.equal(r("2027-01-31T08:00:00.000Z"), "2028-01-31T08:00:00.000Z");
});

/** a retention row as the erasure would write it, then the daily job at given instants */
async function retentionCase(sid, erasedIso) {
  const erased = new Date(erasedIso), end = S().digital.retainUntil(erased);
  await db().run("INSERT INTO digital_retention(seller_id,erased_at,retain_until,created_at,updated_at) VALUES($1,$2,$3,$2,$2)", [sid, erased.toISOString(), end.toISOString()]);
  const row = async () => db().get("SELECT * FROM digital_retention WHERE seller_id=$1", [sid]);
  const run = (at) => S().digital.retentionRun({ at: new Date(at) });
  return { erased, end, row, run };
}

test("M3: across a leap year (erased 2027-03-01) — notice 30 days before 2028-03-01, purge on 2028-03-01, not on day 365", async () => {
  const k = await retentionCase("u_v2_leap", "2027-03-01T06:00:00.000Z");
  assert.equal(k.end.toISOString(), "2028-03-01T06:00:00.000Z");
  assert.equal(Math.round((k.end - k.erased) / DAY), 366);
  await k.run(k.end.getTime() - 30 * DAY - 60e3); assert.equal((await k.row()).notice_at, null, "no notice before end − 30 days");
  await k.run(k.end.getTime() - 30 * DAY); assert.equal(ts((await k.row()).notice_at), new Date(k.end.getTime() - 30 * DAY).toISOString(), "notice at end − 30 days");
  const day365 = k.erased.getTime() + 365 * DAY; // 2028-02-29 — a fixed 365 days would purge here
  assert.equal((await k.run(day365)).purged, 0, "not purged after 365 days");
  assert.equal((await k.run(k.end.getTime() - 60e3)).purged, 0);
  assert.equal((await k.run(k.end.getTime())).purged, 1, "purged on the calendar date");
});

test("M4: erased on a leap day (2028-02-29) — end 2029-02-28, notice and purge follow it", async () => {
  const k = await retentionCase("u_v2_leapday", "2028-02-29T12:00:00.000Z");
  assert.equal(k.end.toISOString(), "2029-02-28T12:00:00.000Z");
  await k.run(k.end.getTime() - 30 * DAY); assert.ok((await k.row()).notice_at);
  assert.equal((await k.run(k.end.getTime() - 1000)).purged, 0);
  assert.equal((await k.run(k.end.getTime())).purged, 1);
});

test("M5: erased on the 31st (2027-01-31) — end 2028-01-31; a late notice still postpones the purge 30 days", async () => {
  const k = await retentionCase("u_v2_31", "2027-01-31T20:00:00.000Z");
  assert.equal(k.end.toISOString(), "2028-01-31T20:00:00.000Z");
  const late = k.end.getTime() + 2 * DAY; // the job did not run in the notice window
  assert.equal((await k.run(late)).purged, 0, "notice only"); assert.ok((await k.row()).notice_at);
  assert.equal((await k.run(late + 29 * DAY)).purged, 0);
  assert.equal((await k.run(late + 30 * DAY)).purged, 1);
});

test("M6: a real seller erasure stores retain_until = erased_at + 12 calendar months", async () => {
  const sel = await U.mk("v2_msel"), buy = await U.mk("v2_mbuy");
  const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
  const img = (await sel.req("POST", "/api/media", PNG, { "Content-Type": "image/png" })).media.id;
  const f = await sel.req("POST", "/api/digital/files?name=b.pdf", Buffer.from("%PDF-1.4\n% b\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")); assert.equal(f.status, 200, f.error);
  const p = await sel.req("POST", "/api/digital/products", { title: "كتاب", price: 1, images: [img], files: [f.file.id] }); assert.equal(p.status, 200, p.error);
  const o = await buy.req("POST", `/api/market/listings/${p.listing.id}/order`, {}); assert.equal(o.status, 200, o.error);
  await U.payIntent(buy, o.intent); await S().digital.settle();
  await scheduleDue(sel);
  assert.deepEqual(await S().compliance.processDueDeletions(), [sel.id]);
  const ret = await db().get("SELECT * FROM digital_retention WHERE seller_id=$1", [sel.id]); assert.ok(ret);
  assert.equal(ts(ret.retain_until), addCalendarMonths(new Date(ts(ret.erased_at)), 12).toISOString());
});
