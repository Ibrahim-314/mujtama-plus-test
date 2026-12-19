/* v2.212.1 (review round) — uploads racing an account erasure, tombstone clean-up, expiry paths, and a REAL video pipeline.
 * Isolated: temp storage dir, SQLite in memory (or the isolated schema of TEST_DATABASE_URL), real ffmpeg on a 2 s lavfi clip.
 *  R1 'scheduled' blocks nothing (upload works, the member can cancel)        R2 'processing' refuses every file-creating path
 *  R3 an upload paused INSIDE its write while the erasure claims → 409, its file removed, erasure completes clean
 *  R4 a write in "another process" (own guard, not drained) finishing AFTER the erasure completed → removes its own file;
 *     if that clean-up fails too, reconcileErased() finds and removes it
 *  R5 real ffmpeg: outputs found on disk/DB == mediaFileNames (one source); erasure removes all of them
 *  R6 real ffmpeg: erasure while the video is being processed → the job is drained/aborted; nothing of it survives
 *  T1 tombstone row delete fails → deletion still effective, counted, purgeTombstones retries until clean
 *  X1 chat expiry with a failing file → row kept, retried by the next sweep   X2 digital file delete: file first, row after */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto"), { execFileSync } = require("node:child_process");
const { boot } = require("./helpers");
const { createDbStorage, TOMBSTONE } = require("../lib/storage");

process.env.LOG_SILENT = "1";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mp-race-"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60000, label = "condition") => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(50); } throw new Error("timeout: " + label); };
const iso = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString();
let H, svc;
const db = () => H.app.ctx.db, S = () => H.app.ctx.storage, M = () => H.app.ctx.services.media;
const mk = async (handle) => { H.app.ctx.rl.w.clear(); const c = new H.Client(); const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" }); assert.equal(r.status, 200, r.error); c.id = r.user.id; return c; };
const raw = async (c, p, body, method = "POST") => { const r = await fetch(H.base + p, { method, headers: { Cookie: c.cookie, "X-Requested-With": "mujtama", "Content-Type": "application/octet-stream", Origin: H.base }, body }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
const dirOf = () => path.dirname(S().localPath("probe"));
/** every stored name that contains `id`, found independently of the code under test: disk listing + blobs table */
async function everyFileOf(id) {
  const disk = fs.readdirSync(dirOf()).filter((f) => f.includes(id));
  const rows = (await db().all("SELECT key, mime FROM blobs")).filter((r) => r.key.includes(id)).map((r) => r.key + (r.mime === TOMBSTONE ? " (tombstone)" : ""));
  return [...new Set([...disk, ...rows])].sort();
}
async function scheduleDeletion(c) {
  const r = await c.req("POST", "/api/me/privacy/deletion", { confirm: "حذف", password: "secret123" }); assert.equal(r.status, 200, r.error);
  return r.id;
}
const makeDue = (rid) => db().run("UPDATE dsr_requests SET scheduled_for=$1 WHERE id=$2", [iso(1000), rid]);
const dsr = (uid) => db().get("SELECT status FROM dsr_requests WHERE user_id=$1 AND kind='delete' ORDER BY created_at DESC LIMIT 1", [uid]);
function videoClip(secs = 2) {
  const f = path.join(tmp, `clip-${crypto.randomBytes(3).toString("hex")}.mp4`);
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `testsrc=size=640x480:rate=15:duration=${secs}`, "-f", "lavfi", "-i", `sine=frequency=440:duration=${secs}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", f]);
  return fs.readFileSync(f);
}

test.before(async () => {
  delete process.env.COMPLIANCE_DELETION_GRACE_DAYS;
  H = await boot({ storageDriver: "db" });
  svc = H.app.ctx.services.compliance;
  await mk("rc_first_admin"); // the first account is admin on this branch; admins cannot self-delete
});
test.after(async () => { await H.app.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
test.beforeEach(() => H.app.ctx.rl.w.clear());

test("R1: during the grace period ('scheduled') uploads work and the member can cancel", async () => {
  const U = await mk("rc_sched");
  await scheduleDeletion(U);
  const up = await raw(U, "/api/media", PNG); assert.equal(up.status, 200, up.error);
  assert.equal((await U.req("DELETE", "/api/me/privacy/deletion")).status, 200);
});

test("R2: once 'processing', every file-creating path refuses with 409 and writes nothing", async () => {
  const U = await mk("rc_proc");
  const rid = await scheduleDeletion(U);
  await db().run("UPDATE dsr_requests SET status='processing' WHERE id=$1", [rid]);
  const before = (await S().list("")).length + fs.readdirSync(dirOf()).length;
  try {
    for (const [p, body] of [["/api/media", PNG], ["/api/profile/image?kind=avatar", PNG]]) { const r = await raw(U, p, body); assert.equal(r.status, 409, p); assert.equal(r.code, "account_deleting", p); }
    const ci = await U.req("POST", "/api/media/uploads", { mime: "video/mp4", size: 1000, filename: "v.mp4" }); assert.equal(ci.status, 409); assert.equal(ci.code, "account_deleting");
    const att = require("../ai-core/attachments")({ db: db(), storage: S(), guard: H.app.ctx.erasureGuard, perms: { fail: (st, c, m) => Object.assign(new Error(m), { status: st, code: c }), requireUse: async () => {}, ownConversation: async () => {} }, now: () => iso(), newId: (x) => x + "_" + crypto.randomBytes(5).toString("hex"), logger: { warn() {}, error() {} } });
    await assert.rejects(att.upload({ id: U.id }, PNG, { name: "a.png" }), (e) => e.code === "account_deleting", "AI attachment refused");
    const blob = await raw(U, "/api/chat/conversations/none/blobs", PNG); assert.ok([409, 404, 403].includes(blob.status), "chat upload never writes (409 when the conversation exists)");
    assert.equal((await db().get("SELECT COUNT(*) AS n FROM media WHERE owner=$1", [U.id])).n, 0);
    assert.equal((await S().list("")).length + fs.readdirSync(dirOf()).length, before, "no file written");
  } finally { await db().run("UPDATE dsr_requests SET status='scheduled' WHERE id=$1", [rid]); }
});

test("R3: an upload paused inside its write while the erasure claims → 409, file removed; erasure waits for it and completes clean", async () => {
  const U = await mk("rc_pause");
  const rid = await scheduleDeletion(U); await makeDue(rid);
  const st = S(), put0 = st.put; let reached, gate; const atPut = new Promise((r) => { reached = r; }), open = new Promise((r) => { gate = r; });
  st.put = async function (key, ...a) { if (/^md_/.test(key) && !st.__held) { st.__held = true; reached(key); await open; } return put0.call(st, key, ...a); };
  try {
    const upP = raw(U, "/api/media", PNG);
    const key = await atPut;                                   // the upload passed its first check and is inside the write
    const erP = svc.processDueDeletions();                     // claims 'processing', then drains (waits for the upload)
    await until(async () => (await dsr(U.id))?.status === "processing", 5000, "claimed");
    await sleep(150); assert.equal(H.app.ctx.erasureGuard.inflight(U.id), 1, "erasure is waiting on the in-flight write");
    gate();
    const up = await upP; assert.equal(up.status, 409, JSON.stringify(up)); assert.equal(up.code, "account_deleting");
    assert.deepEqual(await erP, [U.id]);
    assert.equal((await dsr(U.id)).status, "completed");
    const mid = key.split(".")[0];
    assert.deepEqual(await everyFileOf(mid), [], "the racing upload left nothing");
    assert.equal(await db().get("SELECT 1 AS x FROM media WHERE id=$1", [mid]), undefined);
  } finally { st.put = put0; delete st.__held; }
});

test("R4: a write in another process finishing after the erasure completed removes its own file; a failed clean-up is caught by reconcile", async () => {
  const G2 = require("../lib/erasure-guard")(db(), { log: { error() {} } }); // another process: its own in-flight map, never drained here
  for (const failUndo of [false, true]) {
    const U = await mk("rc_other" + (failUndo ? "f" : "")), key = `pf-${U.id}-avatar-${crypto.randomBytes(5).toString("hex")}-96.webp`;
    const rid = await scheduleDeletion(U); await makeDue(rid);
    let gate; const open = new Promise((r) => { gate = r; });
    const st = S(), del0 = st.del;
    const w = G2.write(U.id, async () => { await open; await st.put(key, PNG, "image/webp"); }, () => st.del(key));
    w.catch(() => { }); // observed below; never an unhandled rejection
    await until(() => G2.inflight(U.id) === 1, 5000, "the other process passed its first check"); // its write is now in flight
    assert.deepEqual(await svc.processDueDeletions(), [U.id], "erasure completes (the other process's write is invisible to it)");
    if (failUndo) st.del = async (k) => { if (k === key) throw new Error("storage down"); return del0.call(st, k); };
    gate();
    await assert.rejects(w, (e) => e.code === "account_deleting");
    st.del = del0;
    if (!failUndo) { assert.equal(await st.get(key), null, "the late file removed itself"); continue; }
    assert.ok(await st.get(key), "clean-up failed: the file is still there …");
    const r = await svc.reconcileErased();
    assert.ok(r.removed >= 1 && r.failed === 0, JSON.stringify(r));
    assert.equal(await st.get(key), null, "… and reconcile removed it");
  }
});

test("R5: real ffmpeg — every output on disk/DB matches mediaFileNames, and erasure removes all of them", { timeout: 120000 }, async () => {
  const U = await mk("rc_video");
  const up = await raw(U, "/api/media", videoClip()); assert.equal(up.status, 200, up.error);
  const mid = up.media.id;
  const m = await until(async () => { const r = await db().get("SELECT * FROM media WHERE id=$1", [mid]); return r && r.status !== "processing" ? r : null; }, 90000, "video processed");
  assert.equal(m.status, "ready", JSON.stringify(m.variants?.error || ""));
  const found = await everyFileOf(mid), named = (await M().mediaFileNames(m)).sort();
  assert.deepEqual(named, found, "the erasure's file discovery equals what the pipeline really wrote");
  for (const re of [/\.mp4$/, /\.m3u8$/, /\.ts$/, /_poster\.jpg$/]) assert.ok(found.some((f) => re.test(f)), "pipeline produced " + re);
  const rid = await scheduleDeletion(U); await makeDue(rid);
  assert.deepEqual(await svc.processDueDeletions(), [U.id]);
  assert.deepEqual(await everyFileOf(mid), [], "no output of the real pipeline survives");
  assert.equal((await db().get("SELECT status FROM media WHERE id=$1", [mid])).status, "purged");
});

test("R6: real ffmpeg — erasure while the video is processing: nothing of it survives and it never becomes ready", { timeout: 120000 }, async () => {
  const U = await mk("rc_vrace");
  const rid = await scheduleDeletion(U);
  const up = await raw(U, "/api/media", videoClip(3)); assert.equal(up.status, 200, up.error);
  const mid = up.media.id;
  await until(async () => H.app.ctx.erasureGuard.inflight(U.id) > 0 || (await db().get("SELECT status FROM media WHERE id=$1", [mid])).status !== "processing", 30000, "job started");
  await makeDue(rid);
  assert.deepEqual(await svc.processDueDeletions(), [U.id]);
  await sleep(1500); // let any queued retry run
  assert.notEqual((await db().get("SELECT status FROM media WHERE id=$1", [mid])).status, "ready");
  assert.deepEqual(await everyFileOf(mid), [], "no source or output left");
});

test("T1: the final tombstone delete fails → the file is gone and never read back; it is counted and purgeTombstones finishes it", async () => {
  const d = fs.mkdtempSync(path.join(tmp, "tb-")), real = db(); let failFinal = true;
  const wrap = { ...real, dialect: real.dialect, get: real.get, all: real.all, run: (sql, p) => (failFinal && /^DELETE FROM blobs WHERE key=\$1 AND mime=\$2/.test(sql) ? Promise.reject(new Error("db blip")) : real.run(sql, p)) };
  const errors = [], st = createDbStorage(d, { db: wrap, log: { warn() {}, error: (m) => errors.push(m) } });
  const key = "tb_" + crypto.randomBytes(4).toString("hex") + ".bin", body = crypto.randomBytes(50);
  await st.put(key, body); fs.writeFileSync(path.join(d, key), body);
  const base = (await st.tombstones()).count;
  assert.equal(await st.del(key), true, "deletion effective");
  assert.equal(fs.existsSync(path.join(d, key)), false); assert.equal(await st.get(key), null); assert.equal(await st.head(key), null);
  assert.deepEqual(await st.list(key), [], "not listed: no bytes, no disk copy");
  assert.equal((await st.tombstones()).count, base + 1, "observable"); assert.ok(errors.some((m) => /purgeTombstones/.test(m)), "logged as an error");
  fs.writeFileSync(path.join(d, key), body); // even if a stale copy reappears on disk, it is never adopted while the tombstone stands
  assert.equal(await st.get(key), null);
  let r = await st.purgeTombstones(); assert.ok(r.failed >= 1, "still failing → counted, kept"); assert.equal((await st.tombstones()).count, base + 1);
  failFinal = false;
  r = await st.purgeTombstones(); assert.ok(r.removed >= 1 && r.failed === 0, JSON.stringify(r));
  assert.equal((await st.tombstones()).count, 0, "nothing left to clean");
  assert.equal(fs.existsSync(path.join(d, key)), false, "the stale disk copy went with it");
  assert.equal(await st.get(key), null);
  assert.ok(H.app.ctx.storage.purgeTombstones && (await M().storageReport()).tombstones, "exposed to the hourly job and the admin storage report");
});

test("X1: chat expiry — a file that cannot be removed keeps its row; the next sweep retries and finishes", async () => {
  const U = await mk("rc_chat"), conv = "cv_x1" + crypto.randomBytes(3).toString("hex"), msg = "msg_x1" + crypto.randomBytes(3).toString("hex"), bid = "cb_x1" + crypto.randomBytes(3).toString("hex");
  await db().run("INSERT INTO conversations(id,created_at,updated_at) VALUES($1,$2,$2)", [conv, iso()]);
  await db().run("INSERT INTO messages(id,conv,sender,text,created_at,kind,expires_at) VALUES($1,$2,$3,'',$4,'voice',$5)", [msg, conv, U.id, iso(), iso(1000)]);
  await db().run("INSERT INTO chat_blobs(id,conv,owner,msg,mime,size,enc,created_at) VALUES($1,$2,$3,$4,'audio/ogg',4,0,$5)", [bid, conv, U.id, msg, iso()]);
  await S().put("chat/" + bid, Buffer.from("OggS1234"), "audio/ogg");
  const st = S(), del0 = st.del; st.del = async (k) => { if (k === "chat/" + bid) throw new Error("storage down"); return del0.call(st, k); };
  try { await H.app.ctx.services.chat.sweep(); } finally { st.del = del0; }
  assert.equal(await db().get("SELECT 1 AS x FROM messages WHERE id=$1", [msg]), undefined, "the message expired");
  assert.ok(await db().get("SELECT 1 AS x FROM chat_blobs WHERE id=$1", [bid]), "row kept: the file is still traceable");
  assert.ok(await S().get("chat/" + bid));
  await H.app.ctx.services.chat.sweep();
  assert.equal(await db().get("SELECT 1 AS x FROM chat_blobs WHERE id=$1", [bid]), undefined);
  assert.equal(await S().get("chat/" + bid), null);
});

test("X2: digital file delete — file first; a failure leaves the row live (503) and a retry finishes", async () => {
  const U = await mk("rc_dig"), fid = "dgf_x2" + crypto.randomBytes(3).toString("hex"), key = `dg_${fid}_ab.pdf`;
  await S().put(key, Buffer.from("%PDF-1.4 x"), "application/pdf");
  await db().run("INSERT INTO digital_files(id,seller_id,storage_key,name,mime,size,sha256,role,created_at) VALUES($1,$2,$3,'a.pdf','application/pdf',10,'x','file',$4)", [fid, U.id, key, iso()]);
  const st = S(), del0 = st.del; st.del = async (k) => { if (k === key) throw new Error("storage down"); return del0.call(st, k); };
  try { const r = await U.req("DELETE", "/api/digital/files/" + fid); assert.equal(r.status, 503); assert.equal(r.code, "file_delete_failed"); }
  finally { st.del = del0; }
  assert.equal((await db().get("SELECT deleted_at FROM digital_files WHERE id=$1", [fid])).deleted_at, null, "row still live");
  assert.ok(await S().get(key));
  assert.equal((await U.req("DELETE", "/api/digital/files/" + fid)).status, 200);
  assert.ok((await db().get("SELECT deleted_at FROM digital_files WHERE id=$1", [fid])).deleted_at);
  assert.equal(await S().get(key), null);
});

test("R7: 5 rounds × 12 concurrent uploads fired around the erasure claim → every upload is 200-then-erased or 409; zero files survive", async () => {
  for (let round = 0; round < 5; round++) {
    const U = await mk("rc_storm" + round);
    const rid = await scheduleDeletion(U); await makeDue(rid);
    H.app.ctx.rl.w.clear();
    const ups = Array.from({ length: 12 }, (_, i) => sleep(i * 3).then(() => raw(U, "/api/media", PNG)));
    const er = sleep(10).then(() => svc.processDueDeletions());
    const res = await Promise.all(ups); await er;
    assert.equal((await dsr(U.id)).status, "completed", "round " + round);
    for (const r of res) assert.ok(r.status === 200 || (r.status === 409 && r.code === "account_deleting") || r.status === 429 || r.status === 401, `round ${round}: ${r.status} ${r.code}`);
    const left = (await db().all("SELECT id, status FROM media WHERE owner=$1", [U.id])).filter((m) => m.status !== "purged");
    assert.deepEqual(left, [], "round " + round + ": no live media row");
    for (const m of await db().all("SELECT id FROM media WHERE owner=$1", [U.id])) assert.deepEqual(await everyFileOf(m.id), [], "round " + round + ": " + m.id);
  }
  // and nothing was left behind without a row (a 409'd upload removes its file AND row): every md_ file has a media row
  const ids = new Set((await db().all("SELECT id FROM media")).map((r) => r.id));
  const names = [...fs.readdirSync(dirOf()), ...(await db().all("SELECT key FROM blobs")).map((r) => r.key)].filter((f) => /^md_/.test(f));
  assert.deepEqual(names.filter((f) => !ids.has(/^(md_[a-z0-9]+)/.exec(f)[1])), [], "no orphan md_ file");
});
