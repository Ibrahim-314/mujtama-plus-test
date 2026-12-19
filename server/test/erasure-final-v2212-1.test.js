/* v2.212.1 final round — (L) deletion requests claimed with a lease: crash recovery, live worker untouched, legacy rows, two concurrent
 * workers, a stalled worker taken over, failure → retry; (G) the erasure guard's table detection never fails open; (D) the digital
 * retention policy after a seller deletes their account: retire, delete unneeded files, keep bought ones 12 months, 30-day notice,
 * obligations (escrow / dispute / report) hold the purge, storage failure retried, moderation evidence on its own period.
 * Runs on SQLite, and on an isolated PostgreSQL schema when TEST_DATABASE_URL is set. Never touches production. */
const test = require("node:test"), assert = require("node:assert");
const { boot } = require("./helpers");
const { piStub, users, DAY } = require("./pi-stub");
const createGuard = require("../lib/erasure-guard");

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
  H = await boot({ piOpts: { env: stub.env, fetch: stub.fetch, jobs: false }, tipsOpts: { jobs: false }, marketOpts: { jobs: false }, adsOpts: { jobs: false }, creatorSubsOpts: { jobs: false }, pricingOpts: { jobs: false }, digitalOpts: { jobs: false } });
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
  assert.ok(Math.abs(end - erased - 365 * DAY) < 5e3, "12 months");
  // the buyer still downloads, and the library keeps the purchase title though the seller's listing text was cleared
  const lib = await buy.req("GET", "/api/me/digital/library"); const it = lib.items.find((x) => x.id === ent.id);
  assert.equal(it.status, "active"); assert.equal(it.title, "كتاب مبيع");
  const ln = await buy.req("POST", `/api/digital/library/${ent.id}/link`, { fileId: fBook }); assert.equal(ln.status, 200, ln.error);
  const dl = await buy.req("GET", ln.url); assert.equal(dl.status, 200); assert.match(dl.buf.toString(), /book/);

  const run = (days) => S().digital.retentionRun({ at: new Date(erased + days * DAY) });
  assert.deepEqual(await run(330), { notified: 0, purged: 0, held: 0, failed: 0, evidence: 0 }, "11 months: nothing yet");
  const n1 = await run(336); assert.equal(n1.notified, 1, "30-day notice"); assert.equal(n1.purged, 0);
  assert.ok(await db().get("SELECT 1 AS x FROM notifications WHERE user_id=$1 AND kind='digital_retention_notice'", [buy.id]));
  assert.equal((await run(337)).notified, 0, "notified once");
  assert.equal((await run(360)).purged, 0, "before 12 months");
  // obligations: the escrow is still held → held
  let r = await run(366); assert.equal(r.held, 1);
  assert.match((await db().get("SELECT last_error FROM digital_retention WHERE seller_id=$1", [sel.id])).last_error, /escrow_held/);
  await db().run("UPDATE market_escrow SET state='released' WHERE order_id=$1", [o.order.id]);
  await db().run("UPDATE market_orders SET status='completed' WHERE id=$1", [o.order.id]);
  await db().run("INSERT INTO market_disputes(id,order_id,opened_by,buyer_id,seller_id,reason,status,created_at,updated_at) VALUES('mdp_fin',$1,$2,$2,$3,'not_as_described','open',$4,$4)", [o.order.id, buy.id, sel.id, iso()]);
  r = await run(367); assert.equal(r.held, 1, "open dispute holds it");
  assert.ok(await ST().get(K.fBook));
  await db().run("UPDATE market_disputes SET status='resolved' WHERE id='mdp_fin'");
  // storage failure → retried
  const st = ST(), del0 = st.del; st.del = async (k) => { if (k === K.fBook) throw new Error("storage down"); return del0.call(st, k); };
  try { r = await run(368); } finally { st.del = del0; }
  assert.equal(r.failed, 1); assert.equal((await db().get("SELECT deleted_at FROM digital_files WHERE id=$1", [fBook])).deleted_at, null, "row keeps its key");
  assert.equal((await db().get("SELECT status FROM digital_entitlements WHERE id=$1", [ent.id])).status, "active", "not expired while files remain");
  r = await run(369); assert.equal(r.purged, 1, JSON.stringify(r));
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
