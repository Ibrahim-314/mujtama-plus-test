/* v2.212.1 final round — (L) deletion requests claimed with a lease: crash recovery, live worker untouched, legacy rows, two concurrent
 * workers, a stalled worker taken over, failure → retry; (G) the erasure guard's table detection never fails open; (D) the digital
 * retention policy after a seller deletes their account: retire, delete unneeded files, keep bought ones 12 months, 30-day notice,
 * obligations (escrow / dispute / report) hold the purge, storage failure retried, moderation evidence on its own period.
 * Runs on SQLite, and on an isolated PostgreSQL schema when TEST_DATABASE_URL is set. Never touches production. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { piStub, users, DAY } = require("./pi-stub");
const createGuard = require("../lib/erasure-guard");
const { fork } = require("node:child_process"), path = require("node:path"), os = require("node:os");
const STDIR = path.join(os.tmpdir(), "mp-final-" + process.pid + "-" + Date.now());

process.env.LOG_SILENT = "1";
const stub = piStub("sk_test_final_2212");
let H, U;
const db = () => H.app.ctx.db, S = () => H.app.ctx.services, ST = () => H.app.ctx.storage;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
const PDF = (n) => Buffer.from(`%PDF-1.4\n% ${n}\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
const dsrOf = (uid) => db().get("SELECT * FROM dsr_requests WHERE user_id=$1 AND kind='delete' ORDER BY created_at DESC LIMIT 1", [uid]);
async function scheduleDue(c) {
  const r = await c.req("POST", "/api/me/privacy/deletion", { confirm: "حذف", password: "secret123" }); assert.equal(r.status, 200, r.error);
  await db().run("UPDATE dsr_requests SET scheduled_for=$1 WHERE id=$2", [iso(-1000), r.id]);
  return r.id;
}
/** spy on the seller-retention step of eraseUser (it runs once per erasure attempt) */
function spyRetain() {
  const d = S().digital, orig = d.retainForErasedSeller, spy = { calls: 0, gate: null, failOnce: false };
  d.retainForErasedSeller = async (uid) => { spy.calls++; if (spy.failOnce) { spy.failOnce = false; throw new Error("simulated step failure"); } if (spy.gate) { const g = spy.gate; spy.gate = null; await g; } return orig(uid); };
  spy.restore = () => { d.retainForErasedSeller = orig; };
  return spy;
}

test.before(async () => {
  delete process.env.COMPLIANCE_DELETION_GRACE_DAYS;
  H = await boot({ piOpts: { env: stub.env, fetch: stub.fetch, jobs: false }, tipsOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, creatorSubsOpts: { jobs: false }, pricingOpts: { jobs: false }, digitalOpts: { jobs: false }, storageDir: STDIR });
  U = users(H, stub);
  await U.mk("fin_admin"); // the first account is admin on this branch
});
test.after(() => H.app.close());
test.beforeEach(() => H.app.ctx.rl.w.clear());

/* ---------------- L: lease ---------------- */
test("L1: worker died after its claim (lease expired) → another worker recovers and completes; a LIVE lease is never touched", async () => {
  const live = await U.mk("fin_l1live"), dead = await U.mk("fin_l1dead");
  const r1 = await scheduleDue(live), r2 = await scheduleDue(dead);
  await db().run("UPDATE dsr_requests SET status='processing', lease_owner='w_alive', lease_until=$1, attempts=1 WHERE id=$2", [iso(10 * 60e3), r1]);
  await db().run("UPDATE dsr_requests SET status='processing', lease_owner='w_dead', lease_until=$1, attempts=1 WHERE id=$2", [iso(-1000), r2]);
  const done = await S().compliance.processDueDeletions({ worker: "w_rescue" });
  assert.deepEqual(done, [dead.id]);
  const a = await dsrOf(live.id), b = await dsrOf(dead.id);
  assert.equal(a.status, "processing"); assert.equal(a.lease_owner, "w_alive", "a live worker's request is left alone");
  assert.equal(b.status, "completed"); assert.equal(b.lease_owner, "w_rescue"); assert.equal(Number(b.attempts), 2);
  assert.equal((await db().get("SELECT status FROM users WHERE id=$1", [dead.id])).status, "deleted");
  await db().run("UPDATE dsr_requests SET status='cancelled', lease_owner=NULL, lease_until=NULL WHERE id=$1", [r1]); // tidy for later tests
});

test("L2: legacy 'processing' rows (no lease) are recovered only once older than the lease", async () => {
  const u = await U.mk("fin_l2");
  const rid = await scheduleDue(u);
  await db().run("UPDATE dsr_requests SET status='processing', lease_owner=NULL, lease_until=NULL, updated_at=$1 WHERE id=$2", [iso(-1000), rid]);
  assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_x", leaseMs: 60e3 }), [], "recent: maybe still alive");
  assert.equal((await dsrOf(u.id)).status, "processing");
  await db().run("UPDATE dsr_requests SET updated_at=$1 WHERE id=$2", [iso(-120e3), rid]);
  assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_x", leaseMs: 60e3 }), [u.id]);
  assert.equal((await dsrOf(u.id)).status, "completed");
});

test("L3: two workers at once → exactly one claims and erases", async () => {
  const u = await U.mk("fin_l3"); await scheduleDue(u);
  const spy = spyRetain();
  try {
    const [a, b] = await Promise.all([S().compliance.processDueDeletions({ worker: "w_A" }), S().compliance.processDueDeletions({ worker: "w_B" })]);
    assert.deepEqual([...a, ...b].filter((x) => x === u.id), [u.id], "completed once");
    assert.equal(spy.calls, 1, "eraseUser ran once");
    const d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(Number(d.attempts), 1);
  } finally { spy.restore(); }
});

test("L4: a stalled worker loses its lease, another takes over and completes; the stalled one can't complete behind it", async () => {
  const u = await U.mk("fin_l4"); await scheduleDue(u);
  const spy = spyRetain(); let open; spy.gate = new Promise((r) => { open = r; });
  try {
    const A = S().compliance.processDueDeletions({ worker: "w_slow", leaseMs: 300 }); // its heartbeat (≥1 s) is slower than its lease
    while (spy.calls < 1) await sleep(10);
    await sleep(400);
    const B = await S().compliance.processDueDeletions({ worker: "w_new", leaseMs: 60e3 });
    assert.deepEqual(B, [u.id], "taken over after the lease expired");
    await sleep(1200); open();
    assert.deepEqual(await A, [], "the stalled worker does not report completion");
    const d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(d.lease_owner, "w_new"); assert.equal(Number(d.attempts), 2);
  } finally { spy.restore(); }
});

test("L5: a step fails → rescheduled (lease released, error recorded) → the retry completes; steps are idempotent", async () => {
  const u = await U.mk("fin_l5"); await scheduleDue(u);
  const spy = spyRetain(); spy.failOnce = true;
  try {
    assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_1" }), []);
    let d = await dsrOf(u.id);
    assert.equal(d.status, "scheduled"); assert.equal(d.lease_owner, null); assert.ok((typeof d.meta === "string" ? JSON.parse(d.meta) : d.meta).lastError);
    assert.equal((await db().get("SELECT status FROM users WHERE id=$1", [u.id])).status, "active", "not anonymised while incomplete");
    assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_2" }), [u.id]);
    d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(Number(d.attempts), 2);
  } finally { spy.restore(); }
});

/* ---------------- G: guard table detection ---------------- */
function fakeDb({ dialect = "sqlite", table = true, processing = false, failFirst = 0 } = {}) {
  const f = { dialect, calls: [], fail: failFirst };
  f.get = async (sql) => {
    f.calls.push(sql);
    if (f.fail > 0) { f.fail--; throw new Error("connection reset"); }
    if (/sqlite_master|to_regclass/.test(sql)) return { x: dialect === "postgres" ? f.table : (f.table ? 1 : 0) };
    if (/FROM dsr_requests/.test(sql)) return f.processing ? { x: 1 } : undefined;
    if (/FROM users/.test(sql)) return { status: "active" };
    return undefined;
  };
  f.table = table; f.processing = processing;
  return f;
}
test("G1: no dsr_requests table → decided from the catalogue (cached), writes go through; users.status still checked", async () => {
  const f = fakeDb({ table: false }), G = createGuard(f, { log: { warn() {}, error() {} } });
  let wrote = 0; await G.write("u1", async () => { wrote++; }); await G.write("u1", async () => { wrote++; });
  assert.equal(wrote, 2);
  assert.equal(f.calls.filter((s) => /sqlite_master/.test(s)).length, 1, "a definite answer is cached");
  assert.ok(!f.calls.some((s) => /FROM dsr_requests/.test(s)));
});
test("G2: database blips → 503 and nothing written (never cached as 'no table'); once it is back a processing request is refused", async () => {
  for (const dialect of ["sqlite", "postgres"]) {
    const f = fakeDb({ dialect, failFirst: 1, processing: true }), G = createGuard(f, { log: { warn() {}, error() {} } });
    let wrote = 0;
    await assert.rejects(G.write("u1", async () => { wrote++; }), (e) => e.code === "account_state_unavailable" && e.status === 503, dialect);
    assert.equal(wrote, 0);
    await assert.rejects(G.write("u1", async () => { wrote++; }), (e) => e.code === "account_deleting", dialect + ": the table was re-checked, not assumed absent");
    assert.equal(wrote, 0);
  }
  // the check AFTER the write fails → the write is undone and the request fails (no write survives an unknown state)
  const f = fakeDb(); const G = createGuard(f, { log: { warn() {}, error() {} } }); let undone = 0;
  await assert.rejects(G.write("u1", async () => { f.fail = 1; }, async () => { undone++; }), (e) => e.code === "account_state_unavailable");
  assert.equal(undone, 1);
});
test("G3: real database (this run's dialect): table found through the catalogue and a processing request refuses writes", async () => {
  const u = await U.mk("fin_g3"), rid = await scheduleDue(u);
  const G = createGuard(db(), { log: { warn() {}, error() {} } });
  assert.equal(await G.erasing(u.id), false, "'scheduled' is not erasing");
  await db().run("UPDATE dsr_requests SET status='processing' WHERE id=$1", [rid]);
  await assert.rejects(G.write(u.id, async () => {}), (e) => e.code === "account_deleting");
  await db().run("UPDATE dsr_requests SET status='cancelled' WHERE id=$1", [rid]);
});

/* ---------------- D: digital retention ---------------- */
test("D: seller deletes their account — buyers keep 12 months, 30-day notice, obligations hold the purge, storage failure retried, evidence apart", async () => {
  const sel = await U.mk("fin_dsel"), buy = await U.mk("fin_dbuy");
  const img = (await sel.req("POST", "/api/media", PNG, { "Content-Type": "image/png" })).media.id;
  const up = async (buf, q) => { const r = await sel.req("POST", "/api/digital/files" + q, buf); assert.equal(r.status, 200, r.error); return r.file.id; };
  const fBook = await up(PDF("book"), "?name=book.pdf"), fShared = await up(PDF("shared"), "?name=shared.pdf"), fUnsold = await up(PDF("unsold"), "?name=unsold.pdf");
  const fDraft = await up(PDF("draft"), "?name=draft.pdf"), fPrev = await up(PNG, "?name=p.png&role=preview"), fBad = await up(PDF("bad"), "?name=bad.pdf");
  const mkP = async (title, files, extra = {}) => { const r = await sel.req("POST", "/api/digital/products", { title, price: 1, images: [img], files, ...extra }); assert.equal(r.status, 200, r.error); return r.listing.id; };
  const P1 = await mkP("كتاب مبيع", [fBook, fShared], { previewFile: fPrev, sampleText: "عيّنة" }), P2 = await mkP("قالب لم يُبع", [fUnsold, fShared]), P3 = await mkP("مخالف", [fBad]);
  const o = await buy.req("POST", `/api/market/listings/${P1}/order`, {}); assert.equal(o.status, 200, o.error);
  await U.payIntent(buy, o.intent); await S().digital.settle();
  const ent = await db().get("SELECT * FROM digital_entitlements WHERE order_id=$1", [o.order.id]); assert.equal(ent.status, "active");
  await db().run("UPDATE digital_files SET blocked=1 WHERE id=$1", [fBad]);
  await db().run("INSERT INTO digital_reports(id,listing_id,reporter_id,reason,status,created_at) VALUES('dgr_fin',$1,$2,'copyright','open',$3)", [P3, buy.id, iso()]);
  const key = async (fid) => (await db().get("SELECT storage_key FROM digital_files WHERE id=$1", [fid])).storage_key;
  const K = {}; for (const [n, f] of Object.entries({ fBook, fShared, fUnsold, fDraft, fPrev, fBad })) K[n] = await key(f);

  // erasure
  await scheduleDue(sel);
  assert.deepEqual(await S().compliance.processDueDeletions(), [sel.id]); await S().digital.settle();
  const dsr = await dsrOf(sel.id), steps = (typeof dsr.meta === "string" ? JSON.parse(dsr.meta) : dsr.meta).steps;
  assert.deepEqual(steps.digital, { retired: 3, deleted: 3, kept: 2, evidence: 1 });
  for (const lid of [P1, P2, P3]) assert.notEqual((await db().get("SELECT status FROM market_listings WHERE id=$1", [lid])).status, "active", "no longer for sale");
  assert.equal((await db().get("SELECT status, sample_text, preview_file FROM digital_products WHERE listing_id=$1", [P1])).status, "retired");
  for (const n of ["fBook", "fShared"]) assert.ok(await ST().get(K[n]), n + " kept for the buyer (shared file kept although P2 was never sold)");
  for (const n of ["fUnsold", "fDraft", "fPrev"]) assert.equal(await ST().get(K[n]), null, n + " deleted now");
  assert.ok(await ST().get(K.fBad), "moderation evidence kept");
  const bad = await db().get("SELECT evidence_until FROM digital_files WHERE id=$1", [fBad]); assert.ok(bad.evidence_until);
  const ret = await db().get("SELECT * FROM digital_retention WHERE seller_id=$1", [sel.id]); assert.ok(ret);
  const erased = Date.parse(new Date(ret.erased_at).toISOString()), end = Date.parse(new Date(ret.retain_until).toISOString());
  // v2.212.1 (pre-merge round): 12 CALENDAR months (365 or 366 days depending on the dates); the job instants below are relative to that end
  assert.equal(new Date(end).toISOString(), require("../services/digital").addCalendarMonths(new Date(erased), 12).toISOString(), "12 calendar months");
  const RD = Math.round((end - erased) / DAY);
  // the buyer still downloads, and the library keeps the purchase title though the seller's listing text was cleared
  const lib = await buy.req("GET", "/api/me/digital/library"); const it = lib.items.find((x) => x.id === ent.id);
  assert.equal(it.status, "active"); assert.equal(it.title, "كتاب مبيع");
  const ln = await buy.req("POST", `/api/digital/library/${ent.id}/link`, { fileId: fBook }); assert.equal(ln.status, 200, ln.error);
  const dl = await buy.req("GET", ln.url); assert.equal(dl.status, 200); assert.match(dl.buf.toString(), /book/);

  const run = (days) => S().digital.retentionRun({ at: new Date(erased + days * DAY) });
  assert.deepEqual(await run(RD - 35), { notified: 0, purged: 0, held: 0, failed: 0, evidence: 0 }, "11 months: nothing yet");
  const n1 = await run(RD - 29); assert.equal(n1.notified, 1, "30-day notice"); assert.equal(n1.purged, 0);
  assert.ok(await db().get("SELECT 1 AS x FROM notifications WHERE user_id=$1 AND kind='digital_retention_notice'", [buy.id]));
  assert.equal((await run(RD - 28)).notified, 0, "notified once");
  assert.equal((await run(RD - 5)).purged, 0, "before 12 months");
  // obligations: the escrow is still held → held
  let r = await run(RD + 1); assert.equal(r.held, 1);
  assert.match((await db().get("SELECT last_error FROM digital_retention WHERE seller_id=$1", [sel.id])).last_error, /escrow_held/);
  await db().run("UPDATE market_escrow SET state='released' WHERE order_id=$1", [o.order.id]);
  await db().run("UPDATE market_orders SET status='completed' WHERE id=$1", [o.order.id]);
  await db().run("INSERT INTO market_disputes(id,order_id,opened_by,buyer_id,seller_id,reason,status,created_at,updated_at) VALUES('mdp_fin',$1,$2,$2,$3,'not_as_described','open',$4,$4)", [o.order.id, buy.id, sel.id, iso()]);
  r = await run(RD + 2); assert.equal(r.held, 1, "open dispute holds it");
  assert.ok(await ST().get(K.fBook));
  await db().run("UPDATE market_disputes SET status='resolved' WHERE id='mdp_fin'");
  // storage failure → retried
  const st = ST(), del0 = st.del; st.del = async (k) => { if (k === K.fBook) throw new Error("storage down"); return del0.call(st, k); };
  try { r = await run(RD + 3); } finally { st.del = del0; }
  assert.equal(r.failed, 1); assert.equal((await db().get("SELECT deleted_at FROM digital_files WHERE id=$1", [fBook])).deleted_at, null, "row keeps its key");
  assert.equal((await db().get("SELECT status FROM digital_entitlements WHERE id=$1", [ent.id])).status, "active", "not expired while files remain");
  r = await run(RD + 4); assert.equal(r.purged, 1, JSON.stringify(r));
  for (const n of ["fBook", "fShared"]) assert.equal(await ST().get(K[n]), null, n + " gone after 12 months");
  const e2 = await db().get("SELECT * FROM digital_entitlements WHERE id=$1", [ent.id]);
  assert.equal(e2.status, "expired"); assert.equal(e2.revoke_reason, "seller_retention_ended");
  assert.ok(await db().get("SELECT 1 AS x FROM market_orders WHERE id=$1", [o.order.id]), "order record kept");
  assert.equal((await buy.req("POST", `/api/digital/library/${ent.id}/link`, { fileId: fBook })).status, 403);
  assert.ok((await db().get("SELECT purged_at FROM digital_retention WHERE seller_id=$1", [sel.id])).purged_at);
  // evidence: its own period, and never while a report is open
  assert.equal((await run(740)).evidence, 0, "report still open"); assert.ok(await ST().get(K.fBad));
  await db().run("UPDATE digital_reports SET status='resolved' WHERE id='dgr_fin'");
  assert.equal((await run(741)).evidence, 1); assert.equal(await ST().get(K.fBad), null);
  // no orphan: every dg_ file still in storage belongs to a live (not deleted) row
  const live = new Set((await db().all("SELECT storage_key FROM digital_files WHERE deleted_at IS NULL")).map((x) => x.storage_key));
  for (const f of await ST().list("dg_")) assert.ok(live.has(f.key), "orphan " + f.key);
});

test("D2: a late notice postpones the purge to 30 days after it", async () => {
  const sid = "u_fin_late", t0 = Date.now() - 400 * DAY;
  await db().run("INSERT INTO digital_retention(seller_id,erased_at,retain_until,created_at,updated_at) VALUES($1,$2,$3,$2,$2)", [sid, new Date(t0).toISOString(), new Date(t0 + 365 * DAY).toISOString()]);
  const at = new Date(t0 + 400 * DAY);
  assert.equal((await S().digital.retentionRun({ at })).purged, 0, "notice only");
  assert.equal((await S().digital.retentionRun({ at: new Date(at.getTime() + 10 * DAY) })).purged, 0, "10 days after the notice");
  assert.equal((await S().digital.retentionRun({ at: new Date(at.getTime() + 31 * DAY) })).purged, 1, "30 days after the notice");
});

/* ---------------- H: heartbeat / ownership (in-process) ---------------- */
/** hold the next erasure inside its first drain (before any step); returns { paused, open } */
function gateDrain() {
  const g = H.app.ctx.erasureGuard, orig = g.drain; let open, hit;
  const paused = new Promise((r) => { hit = r; });
  g.drain = async (uid) => { g.drain = orig; hit(); await new Promise((r) => { open = r; }); return orig(uid); };
  return { paused, open: () => open() };
}
test("H1: a busy worker keeps renewing its lease (serialised beats); nobody else can claim meanwhile; it then completes", async () => {
  const u = await U.mk("fin_h1"); await scheduleDue(u);
  const gate = gateDrain();
  const A = S().compliance.processDueDeletions({ worker: "w_busy", leaseMs: 1500 });
  await gate.paused;
  const l0 = Date.parse(new Date((await dsrOf(u.id)).lease_until).toISOString());
  await sleep(2600); // past the first lease: only renewals keep it
  const d1 = await dsrOf(u.id); assert.equal(d1.lease_owner, "w_busy");
  assert.ok(Date.parse(new Date(d1.lease_until).toISOString()) > l0, "renewed while busy");
  assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_other", leaseMs: 1500 }), [], "a live lease is not claimable");
  gate.open();
  assert.deepEqual(await A, [u.id]);
  const d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(Number(d.attempts), 1);
});
test("H2: a renewal fails (database error) → the worker counts its lease as lost even after the database recovers; another worker takes over; the old one neither continues nor completes nor reschedules", async () => {
  const u = await U.mk("fin_h2"); await scheduleDue(u);
  const spy = spyRetain(), gate = gateDrain(), d0 = db(), run0 = d0.run; let failed = 0;
  d0.run = async function (sql, p) { if (/SET lease_until=\$1 WHERE id=\$2 AND lease_owner/.test(sql) && p?.[2] === "w_flaky" && !failed) { failed++; throw new Error("connection terminated unexpectedly"); } return run0.call(this, sql, p); };
  try {
    const A = S().compliance.processDueDeletions({ worker: "w_flaky", leaseMs: 1500 });
    await gate.paused;
    await sleep(1200); assert.equal(failed, 1, "the renewal hit the outage");
    d0.run = run0; // the database is back
    await sleep(600); // A's lease (never renewed) has expired
    assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_heir", leaseMs: 60e3 }), [u.id], "taken over");
    assert.equal(spy.calls, 1, "only the heir ran the steps so far");
    gate.open();
    assert.deepEqual(await A, [], "the old worker stops at its next ownership check");
    assert.equal(spy.calls, 1, "the old worker ran no further step");
    const d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(d.lease_owner, "w_heir"); assert.equal(Number(d.attempts), 2);
  } finally { d0.run = run0; spy.restore(); }
});
test("H3: lease lost with NO successor → the old worker stops and does not reschedule; the next run resumes it", async () => {
  const u = await U.mk("fin_h3"); await scheduleDue(u);
  const spy = spyRetain(), gate = gateDrain();
  try {
    const A = S().compliance.processDueDeletions({ worker: "w_gone", leaseMs: 60e3 });
    await gate.paused;
    await db().run("UPDATE dsr_requests SET lease_until=$1 WHERE user_id=$2 AND kind='delete' AND status='processing'", [iso(-1000), u.id]); // e.g. a long freeze
    gate.open();
    assert.deepEqual(await A, []);
    let d = await dsrOf(u.id); assert.equal(d.status, "processing", "not rescheduled"); assert.equal(d.lease_owner, "w_gone"); assert.equal(spy.calls, 0);
    assert.equal((await db().get("SELECT status FROM users WHERE id=$1", [u.id])).status, "active");
    assert.deepEqual(await S().compliance.processDueDeletions({ worker: "w_next" }), [u.id]);
    d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(Number(d.attempts), 2);
  } finally { spy.restore(); }
});

/* ---------------- D3 / D4 ---------------- */
async function digitalSeller(handle) {
  const sel = await U.mk(handle);
  const img = (await sel.req("POST", "/api/media", PNG, { "Content-Type": "image/png" })).media.id;
  const up = async (buf, q) => { const r = await sel.req("POST", "/api/digital/files" + q, buf); assert.equal(r.status, 200, r.error); return r.file.id; };
  const mkP = async (title, files, extra = {}) => { const r = await sel.req("POST", "/api/digital/products", { title, price: 1, images: [img], files, ...extra }); assert.equal(r.status, 200, r.error); return r.listing.id; };
  return { sel, up, mkP };
}
test("D3: order left pending_payment → seller erased → the buyer pays afterwards → delivered, kept for the retention period, downloadable; the retired product takes no new order", async () => {
  const { sel, up, mkP } = await digitalSeller("fin_d3sel"); const buy = await U.mk("fin_d3buy"), other = await U.mk("fin_d3oth");
  const f = await up(PDF("pending-book"), "?name=pending.pdf"), P = await mkP("كتاب بانتظار الدفع", [f]);
  const o = await buy.req("POST", `/api/market/listings/${P}/order`, {}); assert.equal(o.status, 200, o.error);
  assert.equal((await db().get("SELECT status FROM market_orders WHERE id=$1", [o.order.id])).status, "pending_payment");
  await scheduleDue(sel);
  assert.deepEqual(await S().compliance.processDueDeletions(), [sel.id]); await S().digital.settle();
  const k = (await db().get("SELECT storage_key, deleted_at FROM digital_files WHERE id=$1", [f])); assert.equal(k.deleted_at, null, "kept for the pending order");
  assert.ok(await ST().get(k.storage_key));
  const ret = await db().get("SELECT * FROM digital_retention WHERE seller_id=$1", [sel.id]); assert.ok(ret, "retention period started");
  const n = await other.req("POST", `/api/market/listings/${P}/order`, {}); assert.notEqual(n.status, 200, "no new order for a retired product"); assert.ok(n.status >= 400);
  await U.payIntent(buy, o.intent); await S().digital.settle();
  assert.equal((await db().get("SELECT status FROM market_orders WHERE id=$1", [o.order.id])).status, "delivered");
  const ent = await db().get("SELECT * FROM digital_entitlements WHERE order_id=$1", [o.order.id]); assert.equal(ent?.status, "active", "entitlement created");
  const lib = await buy.req("GET", "/api/me/digital/library"); assert.equal(lib.items.find((x) => x.id === ent.id)?.status, "active");
  const ln = await buy.req("POST", `/api/digital/library/${ent.id}/link`, { fileId: f }); assert.equal(ln.status, 200, ln.error);
  const dl = await buy.req("GET", ln.url); assert.equal(dl.status, 200); assert.match(dl.buf.toString(), /pending-book/);
  // within the period nothing is lost; the notice reaches this (late) buyer too
  const erased = Date.parse(new Date(ret.erased_at).toISOString());
  const r = await S().digital.retentionRun({ at: new Date(erased + 336 * DAY) }); assert.equal(r.notified, 1);
  assert.equal(r.purged, 0); assert.ok(await ST().get(k.storage_key));
});
test("D4: a BLOCKED preview with an open report survives the seller's erasure (still referenced), past its evidence period while the report is open; deleted only after the report closes AND the period ends", async () => {
  const { sel, up, mkP } = await digitalSeller("fin_d4sel"); const rep = await U.mk("fin_d4rep");
  const f = await up(PDF("d4"), "?name=d4.pdf"), pv = await up(PNG, "?name=pv.png&role=preview");
  const P = await mkP("منتج بمعاينة مخالفة", [f], { previewFile: pv });
  await db().run("UPDATE digital_files SET blocked=1 WHERE id=$1", [pv]);
  await db().run("INSERT INTO digital_reports(id,listing_id,reporter_id,reason,status,created_at) VALUES('dgr_d4',$1,$2,'copyright','open',$3)", [P, rep.id, iso()]);
  const pkey = (await db().get("SELECT storage_key FROM digital_files WHERE id=$1", [pv])).storage_key;
  await scheduleDue(sel); assert.deepEqual(await S().compliance.processDueDeletions(), [sel.id]); await S().digital.settle();
  const prod = await db().get("SELECT status, preview_file FROM digital_products WHERE listing_id=$1", [P]);
  assert.equal(prod.preview_file, pv, "the blocked preview stays referenced from its (hidden) product");
  const row = await db().get("SELECT blocked, deleted_at, evidence_until, storage_key, sha256 FROM digital_files WHERE id=$1", [pv]);
  assert.equal(Number(row.blocked), 1); assert.equal(row.deleted_at, null); assert.ok(row.evidence_until); assert.ok(row.sha256);
  assert.ok(await ST().get(pkey)); assert.equal((await sel.req("GET", `/api/digital/products/${P}/preview`)).status, 404, "never served");
  assert.equal(await ST().get((await db().get("SELECT storage_key FROM digital_files WHERE id=$1", [f])).storage_key), null, "the unsold file went");
  const ev = Date.parse(new Date(row.evidence_until).toISOString());
  assert.equal((await S().digital.retentionRun({ at: new Date(ev + DAY) })).evidence, 0, "period over but the report is open");
  assert.ok(await ST().get(pkey));
  await db().run("UPDATE digital_reports SET status='resolved' WHERE id='dgr_d4'");
  // (a closed report alone is not enough before the period ends)
  await db().run("UPDATE digital_files SET evidence_until=$1 WHERE id=$2", [new Date(Date.now() + 10 * DAY).toISOString(), pv]);
  assert.equal((await S().digital.retentionRun({ at: new Date() })).evidence, 0, "report closed, period not over");
  assert.ok(await ST().get(pkey));
  assert.equal((await S().digital.retentionRun({ at: new Date(Date.now() + 11 * DAY) })).evidence, 1);
  assert.equal(await ST().get(pkey), null);
  const after = await db().get("SELECT deleted_at, storage_key, sha256 FROM digital_files WHERE id=$1", [pv]);
  assert.ok(after.deleted_at); assert.equal(after.storage_key, pkey, "audit trail: row, key and hash remain");
  assert.equal((await db().get("SELECT preview_file FROM digital_products WHERE listing_id=$1", [P])).preview_file, pv);
});

/* ---------------- X: two REAL processes sharing the PostgreSQL test database ---------------- */
const PG = !!process.env.TEST_DATABASE_URL;
function worker() {
  const cp = fork(path.join(__dirname, "fixtures", "erasure-worker.js"), [], { env: { ...process.env, MP_TEST_STORAGE_DIR: STDIR }, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  const q = []; let waiters = [];
  cp.on("message", (m) => { q.push(m); waiters.forEach((w) => w()); });
  const next = async (ev, ms = 30e3) => {
    const t0 = Date.now();
    for (;;) {
      const i = q.findIndex((m) => m.ev === ev || m.ev === "error"); if (i >= 0) { const m = q.splice(i, 1)[0]; if (m.ev === "error") throw new Error("worker: " + m.err); return m; }
      if (Date.now() - t0 > ms) throw new Error("timeout waiting for " + ev);
      await new Promise((r) => { const w = () => r(); waiters.push(w); setTimeout(r, 200); }); waiters = [];
    }
  };
  return { cp, next, send: (m) => cp.send(m), kill: (sig = "SIGKILL") => cp.kill(sig) };
}
test("X1 (PostgreSQL, 2 processes): both run the same due request at once → exactly one claims and completes it", { skip: !PG && "needs TEST_DATABASE_URL" }, async () => {
  const u = await U.mk("fin_x1"); await scheduleDue(u);
  const A = worker(), B = worker();
  try {
    await Promise.all([A.next("ready"), B.next("ready")]);
    A.send({ cmd: "run" }); B.send({ cmd: "run" });
    const [ra, rb] = await Promise.all([A.next("done"), B.next("done")]);
    assert.deepEqual([...ra.r, ...rb.r].filter((x) => x === u.id), [u.id]);
    const d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(Number(d.attempts), 1);
    assert.ok([A.cp.pid, B.cp.pid].some((p) => d.lease_owner.startsWith(`w_${p}_`)), "claimed by one of the two processes");
  } finally { A.kill(); B.kill(); }
});
test("X2 (PostgreSQL, 2 processes): a process is KILLED in the middle of a file-deletion step → after its lease expires a second process recovers and completes; no orphan file", { skip: !PG && "needs TEST_DATABASE_URL" }, async () => {
  const u = await U.mk("fin_x2");
  const keys = []; for (let i = 0; i < 3; i++) { const m = await u.req("POST", "/api/media", PNG, { "Content-Type": "image/png" }); assert.equal(m.status, 200, m.error); keys.push(m.media.id); }
  for (const w of [48, 96, 192]) await ST().put(`pf-${u.id}-avatar-x${w}-${w}.webp`, PNG, "image/webp"); // the avatar variants (profile-image keys)
  const pf0 = await ST().list(`pf-${u.id}-`); assert.ok(pf0.length >= 2, "several profile-image files to delete one by one");
  await scheduleDue(u);
  const A = worker();
  try {
    await A.next("ready"); A.send({ cmd: "pauseDel", nth: 2 }); await A.next("armed");
    A.send({ cmd: "run", leaseMs: 2000 }); await A.next("paused");
    A.kill("SIGKILL"); await new Promise((r) => A.cp.once("exit", r));
    let d = await dsrOf(u.id); assert.equal(d.status, "processing"); assert.ok(d.lease_owner.startsWith(`w_${A.cp.pid}_`));
    assert.equal((await db().get("SELECT status FROM users WHERE id=$1", [u.id])).status, "active", "died mid-step: nothing anonymised yet");
    assert.deepEqual(await S().compliance.processDueDeletions({ leaseMs: 60e3 }), [], "its lease is still valid");
    await sleep(2200);
    assert.deepEqual(await S().compliance.processDueDeletions({ leaseMs: 60e3 }), [u.id], "recovered by this (second) process");
    d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.equal(Number(d.attempts), 2);
    for (const k of keys) assert.equal(await ST().get(k), null, "no orphan: " + k);
    assert.deepEqual(await ST().list(`pf-${u.id}-`), [], "no profile-image file left");
    for (const m of await db().all("SELECT id FROM media WHERE owner=$1 AND status<>'purged'", [u.id])) assert.fail("media row not purged " + m.id);
  } finally { A.kill(); }
});
test("X3 (PostgreSQL, 2 processes): a process is FROZEN (SIGSTOP) past its lease → the other takes over and completes → the frozen one resumes, finds its lease gone and neither continues nor reschedules", { skip: !PG && "needs TEST_DATABASE_URL" }, async () => {
  const u = await U.mk("fin_x3"); await scheduleDue(u);
  const A = worker(), spy = spyRetain();
  try {
    await A.next("ready"); A.send({ cmd: "pauseDrain" }); await A.next("armed");
    A.send({ cmd: "run", leaseMs: 1500 }); await A.next("paused");
    await sleep(1200); // A renews while busy
    const l1 = await dsrOf(u.id); assert.ok(l1.lease_owner.startsWith(`w_${A.cp.pid}_`));
    A.kill("SIGSTOP");
    await sleep(1800); // its lease expires while it is frozen
    assert.deepEqual(await S().compliance.processDueDeletions({ leaseMs: 60e3 }), [u.id], "taken over by this process");
    A.kill("SIGCONT"); await sleep(1500); // its next renewal finds the lease gone
    A.send({ cmd: "release" });
    const ra = await A.next("done"); assert.deepEqual(ra.r, [], "the old process does not complete");
    const d = await dsrOf(u.id); assert.equal(d.status, "completed"); assert.ok(!d.lease_owner.startsWith(`w_${A.cp.pid}_`)); assert.equal(Number(d.attempts), 2);
    assert.equal(spy.calls, 1, "the steps ran in this process only");
  } finally { spy.restore(); A.kill("SIGCONT"); A.kill(); }
});
