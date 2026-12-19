/* v2.212.1 — storage deletion contract + account erasure of every owned file + AI Core attachment deletion order.
 * Everything here runs against throw-away state only: a temp directory per test, SQLite in memory (or the isolated schema
 * of TEST_DATABASE_URL), and a local mock S3 server on 127.0.0.1. No production database, bucket or disk is touched.
 *  1 local del: deleted / absent / real failure          2 S3 del: 2xx / 404 / 403 / 500, list pagination
 *  3 db driver: the database step fails → nothing touched  4 db driver: disk unlink fails after the row → tombstone, no read-through, retry
 *  5 erasure: image + video (original, HLS, MP4, poster, storyboard, captions, trim copy) + avatar + chat file + uploads
 *  6 one file fails → request stays retryable, record kept; retry completes   12 another member's files are never touched
 *  7 AI attachments: storage fails → rows kept; retry   8 file stored but metadata insert fails → file removed (or orphan swept)
 *  9 conversation delete with one failing attachment → conversation + record kept; retry   10 upload sessions + temp chunks
 * 11 aif/ orphans: found, age-guarded, removed; rows' files kept */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http"), crypto = require("node:crypto");
const { boot } = require("./helpers");
const { createStorage, createDbStorage, TOMBSTONE } = require("../lib/storage");

process.env.LOG_SILENT = "1";
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mp-erase-"));
const dir = () => fs.mkdtempSync(path.join(tmpRoot, "d-"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const bytes = (n = 64) => crypto.randomBytes(n);
const iso = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString();

let H, svc;
const db = () => H.app.ctx.db;
const S = () => H.app.ctx.storage;
const M = () => H.app.ctx.services.media;
const AT = () => H.app.ctx.aiCore.attachments;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client();
  const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; return c;
};
const onDisk = (name) => fs.existsSync(path.join(path.dirname(S().localPath("probe")), name));
const inDb = async (key) => !!(await db().get("SELECT 1 AS x FROM blobs WHERE key=$1", [key]));

test.before(async () => {
  for (const k of ["S3_ENDPOINT", "S3_BUCKET", "COMPLIANCE_DELETE_MEDIA_BLOBS"]) delete process.env[k];
  H = await boot({ storageDriver: "db" });
  svc = H.app.ctx.services.compliance ||= require("../services/compliance")(H.app.ctx);
  assert.equal(S().kind, "db");
  await mk("er_first_admin"); // on this branch the first account becomes admin; admins cannot self-delete
});
test.after(async () => { await H.app.close(); fs.rmSync(tmpRoot, { recursive: true, force: true }); });
test.beforeEach(() => H.app.ctx.rl.w.clear());

/* ---------------- 1. local driver ---------------- */
test("local driver: del deletes, an absent file is not a failure, a real failure throws", async () => {
  const d = dir(), st = createStorage(d, { driver: "local" });
  assert.equal(st.kind, "local");
  await st.put("a.bin", bytes());
  assert.equal(await st.del("a.bin"), true); assert.equal(fs.existsSync(path.join(d, "a.bin")), false);
  assert.equal(await st.del("a.bin"), false, "already absent → resolves false");
  fs.mkdirSync(path.join(d, "ro")); await st.put("ro/x.bin", bytes()); fs.chmodSync(path.join(d, "ro"), 0o555);
  try {
    await assert.rejects(st.del("ro/x.bin"), e => ["EACCES", "EPERM"].includes(e.code), "permission error is NOT swallowed");
    assert.ok(fs.existsSync(path.join(d, "ro/x.bin")));
  } finally { fs.chmodSync(path.join(d, "ro"), 0o755); }
  assert.equal(await st.del("ro/x.bin"), true, "retry succeeds");
  await st.put("pf-u_aa-avatar-1-64.webp", bytes()); await st.put("pf-u_aab-avatar-1-64.webp", bytes());
  assert.deepEqual((await st.list("pf-u_aa-")).map(f => f.key), ["pf-u_aa-avatar-1-64.webp"], "prefix list is exact");
});

/* ---------------- 2. S3 driver (local mock server) ---------------- */
test("S3 driver: 2xx and 404 resolve, 403/500 reject; list follows continuation tokens", async () => {
  const seen = []; let status = 204;
  const srv = http.createServer((req, res) => {
    seen.push({ m: req.method, u: req.url, auth: !!req.headers.authorization });
    if (req.method === "GET" && req.url.includes("list-type=2")) {
      const page2 = req.url.includes("continuation-token=");
      res.writeHead(200, { "Content-Type": "application/xml" });
      return res.end(`<?xml version="1.0"?><ListBucketResult><IsTruncated>${page2 ? "false" : "true"}</IsTruncated>${page2 ? "" : "<NextContinuationToken>t+1/=</NextContinuationToken>"}<Contents><Key>aif/${page2 ? "b" : "a"}&amp;1</Key><Size>5</Size><LastModified>2026-01-01T00:00:00.000Z</LastModified></Contents></ListBucketResult>`);
    }
    res.writeHead(status); res.end(status >= 400 ? "<Error><Code>X</Code></Error>" : "");
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const env0 = { ...process.env };
  Object.assign(process.env, { S3_ENDPOINT: `http://127.0.0.1:${srv.address().port}`, S3_BUCKET: "test-bucket", S3_ACCESS_KEY: "test-ak", S3_SECRET_KEY: "test-sk" });
  try {
    const st = createStorage(dir());
    assert.equal(st.kind, "s3");
    status = 204; assert.equal(await st.del("aif/x"), true);
    status = 200; assert.equal(await st.del("aif/x"), true);
    status = 404; assert.equal(await st.del("aif/x"), false, "404 = already absent");
    status = 403; await assert.rejects(st.del("aif/x"), e => e.status === 403);
    status = 500; await assert.rejects(st.del("aif/x"), e => e.status === 500);
    const l = await st.list("aif/");
    assert.deepEqual(l.map(f => f.key), ["aif/a&1", "aif/b&1"]);
    assert.ok(seen.every(s => s.auth), "every request is signed");
    assert.ok(seen.some(s => s.u.includes("continuation-token=t%2B1%2F%3D")), "token encoded for the second page");
  } finally {
    for (const k of ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY"]) if (env0[k] === undefined) delete process.env[k]; else process.env[k] = env0[k];
    await new Promise(r => srv.close(r));
  }
});

/* ---------------- 3 + 4. database driver ---------------- */
test("db driver: when the database step fails, del rejects and neither the row nor the disk copy is touched", async () => {
  const d = dir(), real = db(); let fail = true;
  const wrap = { ...real, dialect: real.dialect, get: real.get, all: real.all, run: (sql, p) => (fail && /INSERT INTO blobs/.test(sql) && p[1] === TOMBSTONE ? Promise.reject(new Error("db down")) : real.run(sql, p)) };
  const st = createDbStorage(d, { db: wrap, log: { warn() {}, error() {} } });
  const body = bytes(); await st.put("t3-file.bin", body); fs.writeFileSync(path.join(d, "t3-file.bin"), body);
  await assert.rejects(st.del("t3-file.bin"), /db down/);
  assert.deepEqual(await st.get("t3-file.bin"), body, "row intact");
  assert.ok(fs.existsSync(path.join(d, "t3-file.bin")), "disk copy intact");
  fail = false; assert.equal(await st.del("t3-file.bin"), true);
  assert.equal(await st.get("t3-file.bin"), null); assert.equal(fs.existsSync(path.join(d, "t3-file.bin")), false);
  assert.equal(await real.get("SELECT 1 AS x FROM blobs WHERE key=$1", ["t3-file.bin"]), undefined, "no tombstone left after success");
});

test("db driver: disk unlink fails after the row → tombstone; never read through again; retry finishes", async () => {
  const d = dir(), st = createDbStorage(d, { db: db(), log: { warn() {}, error() {} } });
  const body = bytes(); await st.put("t4/x.bin", body);
  fs.mkdirSync(path.join(d, "t4"), { recursive: true }); fs.writeFileSync(path.join(d, "t4/x.bin"), body);
  fs.chmodSync(path.join(d, "t4"), 0o555);
  try {
    await assert.rejects(st.del("t4/x.bin"), e => ["EACCES", "EPERM"].includes(e.code));
    assert.ok(fs.existsSync(path.join(d, "t4/x.bin")), "disk copy still there");
    assert.equal(await st.get("t4/x.bin"), null, "get: tombstone → not adopted from disk");
    assert.equal(await st.head("t4/x.bin"), null, "head: tombstone → not adopted");
    assert.equal(await st.has("t4/x.bin"), false);
    assert.deepEqual(await st.pendingDeletes(), ["t4/x.bin"], "the key stays traceable for a retry");
    assert.deepEqual((await st.list("t4/")).map(f => f.key), ["t4/x.bin"], "listed while its disk copy remains");
    assert.equal((await db().get("SELECT mime FROM blobs WHERE key=$1", ["t4/x.bin"])).mime, TOMBSTONE);
  } finally { fs.chmodSync(path.join(d, "t4"), 0o755); }
  assert.equal(await st.del("t4/x.bin"), true, "retry");
  assert.equal(fs.existsSync(path.join(d, "t4/x.bin")), false);
  assert.deepEqual(await st.pendingDeletes(), []);
  assert.equal(await st.get("t4/x.bin"), null);
  assert.equal(await st.del("t4/x.bin"), true, "deleting an absent key again is fine");
});

/* ---------------- 5, 6, 10, 12. account erasure ---------------- */
const VIDEO_OUT = ["_240.m3u8", "_240_000.ts", "_240_001.ts", "_720.m3u8", "_720_000.ts", "_master.m3u8", "_360.mp4", "_preview.mp4", "_poster.jpg", "_poster.webp", "_storyboard.jpg", "_storyboard.vtt", "_cc_ar.vtt", "_trimsrc.mp4"];
async function seedAccount(c, tag) {
  const out = { media: [], files: [], uploads: [] };
  // image through the real upload API
  const r = await fetch(H.base + "/api/media", { method: "POST", headers: { Cookie: c.cookie, "X-Requested-With": "mujtama", "Content-Type": "application/octet-stream", Origin: H.base }, body: PNG });
  const up = await r.json(); assert.equal(r.status, 200, JSON.stringify(up));
  const img = await db().get("SELECT id, storage_key FROM media WHERE id=$1", [up.media.id]);
  out.media.push(img.id); out.files.push(path.basename(img.storage_key));
  // a processed video: original + every derived output, in the database AND on disk (as the media engine writes them)
  const vid = "md_" + tag + "vid" + crypto.randomBytes(3).toString("hex");
  await db().run("INSERT INTO media(id,owner,kind,mime,size,storage_key,status,variants,created_at) VALUES($1,$2,'video','video/mp4',10,$3,'ready',$4,$5)", [vid, c.id, vid + ".mp4", {}, iso()]);
  for (const s of [".mp4", ...VIDEO_OUT]) { await M().storage.put(vid + s, bytes(32), "application/octet-stream"); out.files.push(vid + s); }
  out.media.push(vid);
  // profile picture (pf-<uid>-…) and a chat attachment
  const pf = `pf-${c.id}-avatar-${crypto.randomBytes(5).toString("hex")}-96.webp`; await S().put(pf, bytes(), "image/webp"); out.pf = pf;
  const bid = "cb_" + tag + crypto.randomBytes(3).toString("hex");
  const conv = "cv_" + tag + crypto.randomBytes(3).toString("hex");
  await db().run("INSERT INTO conversations(id,created_at,updated_at) VALUES($1,$2,$2)", [conv, iso()]);
  await db().run("INSERT INTO chat_blobs(id,conv,owner,mime,size,enc,created_at) VALUES($1,$2,$3,'audio/ogg',4,0,$4)", [bid, conv, c.id, iso()]);
  await S().put("chat/" + bid, bytes(), "audio/ogg"); out.chat = bid;
  // resumable uploads: one with an upload_sessions row, one disk-only (pre-072 style manifest)
  const ch = M().chunks;
  const u1 = ch.init({ owner: c.id, filename: "v.mp4", mime: "video/mp4", kind: "video", size: 10 }); ch.putChunk(u1, 0, bytes(10));
  await db().run("INSERT INTO upload_sessions(id,owner,filename,mime,kind,size,chunk_size,total_chunks,received,status,created_at,updated_at,expires_at) VALUES($1,$2,'v.mp4','video/mp4','video',10,$3,1,'[0]','open',$4,$4,$5)", [u1.id, c.id, ch.chunkSize, iso(), new Date(Date.now() + 864e5).toISOString()]);
  const u2 = ch.init({ owner: c.id, filename: "w.mp4", mime: "video/mp4", kind: "video", size: 10 }); ch.putChunk(u2, 0, bytes(10));
  out.uploads.push(u1.id, u2.id);
  return out;
}
const upDir = (u) => path.join(M().chunks.dir, u);
async function assertPresent(o, label) {
  for (const f of o.files) { assert.ok(await inDb(f), `${label}: ${f} in db`); assert.ok(onDisk(f), `${label}: ${f} on disk`); }
  assert.ok(await S().get(o.pf), label + ": avatar"); assert.ok(await S().get("chat/" + o.chat), label + ": chat file");
  for (const u of o.uploads) assert.ok(fs.existsSync(upDir(u)), label + ": upload dir " + u);
}
async function assertGone(o, uid) {
  for (const f of o.files) { assert.equal(await inDb(f), false, f + " row/tombstone gone"); assert.equal(onDisk(f), false, f + " disk gone"); }
  for (const m of o.media) assert.equal((await db().get("SELECT status FROM media WHERE id=$1", [m])).status, "purged");
  assert.equal(await S().get(o.pf), null); assert.equal(await S().get("chat/" + o.chat), null);
  assert.equal(await db().get("SELECT 1 AS x FROM chat_blobs WHERE owner=$1", [uid]), undefined);
  for (const u of o.uploads) assert.equal(fs.existsSync(upDir(u)), false, "upload dir " + u);
  assert.equal(await db().get("SELECT 1 AS x FROM upload_sessions WHERE owner=$1", [uid]), undefined);
  assert.deepEqual(await S().pendingDeletes(), []);
}

test("erasure removes every owned file (image, video + all derived outputs, avatar, chat file, uploads); a single failure keeps the request retryable; other members untouched", async () => {
  const D = await mk("er_victim"), O = await mk("er_other");
  const mine = await seedAccount(D, "d"), theirs = await seedAccount(O, "o");
  await assertPresent(mine, "before"); await assertPresent(theirs, "other before");
  const stuck = mine.files.find(f => f.endsWith("_720_000.ts"));
  const store = S(), del0 = store.del;
  store.del = async (k) => { if (k === stuck) throw Object.assign(new Error("simulated outage"), { code: "EIO" }); return del0.call(store, k); };
  process.env.COMPLIANCE_DELETION_GRACE_DAYS = "0";
  try {
    const r = await D.req("POST", "/api/me/privacy/deletion", { confirm: "حذف", password: "secret123" });
    assert.equal(r.status, 200, r.error);
    const req = await db().get("SELECT status, meta FROM dsr_requests WHERE user_id=$1 AND kind='delete'", [D.id]);
    assert.equal(req.status, "scheduled", "not completed: retryable");
    assert.ok(req.meta.lastError);
    assert.equal((await db().get("SELECT status FROM users WHERE id=$1", [D.id])).status, "active", "account not anonymised yet");
    const vid = mine.media[1], v = await db().get("SELECT status, storage_key FROM media WHERE id=$1", [vid]);
    assert.equal(v.status, "deleted", "item with the failed file stays traceable (deleted, not purged)");
    assert.equal(v.storage_key, vid + ".mp4", "its key is kept");
    assert.ok(await inDb(stuck) && onDisk(stuck), "the failed file is still there to retry");
    assert.equal((await db().get("SELECT status FROM media WHERE id=$1", [mine.media[0]])).status, "purged", "the image finished");
  } finally { store.del = del0; delete process.env.COMPLIANCE_DELETION_GRACE_DAYS; }
  assert.deepEqual(await svc.processDueDeletions(), [D.id], "retry completes");
  const done = await db().get("SELECT status, meta FROM dsr_requests WHERE user_id=$1 AND kind='delete'", [D.id]);
  assert.equal(done.status, "completed");
  assert.equal(done.meta.steps.profile_images, 1); assert.equal(done.meta.steps.chat_blobs, 1); assert.equal(typeof done.meta.steps.upload_sessions, "number"); // the uploads already went in the first (failed) run
  await assertGone(mine, D.id);
  await assertPresent(theirs, "other after"); // 12: nothing of another member is touched
  for (const m of theirs.media) assert.equal((await db().get("SELECT status FROM media WHERE id=$1", [m])).status, "ready");
  assert.equal((await fetch(H.base + "/media/" + theirs.files[0])).status, 200, "the other member's image is still served");
});

/* ---------------- 7, 8, 9, 11. AI Core attachments ---------------- */
async function aiRow(uid, n, conv = null, msg = null) {
  const id = "aiatt_t" + crypto.randomBytes(5).toString("hex"), key = `aif/${id}_x`;
  await S().put(key, bytes(), "application/pdf");
  await db().run("INSERT INTO ai_attachments(id,user_id,conversation_id,message_id,kind,type,mime,name,size,storage_key,created_at) VALUES($1,$2,$3,$4,'document','pdf','application/pdf',$5,10,$6,$7)", [id, uid, conv, msg, "f" + n + ".pdf", key, iso()]);
  return { id, key };
}
const failOn = (keys) => { const st = S(), d0 = st.del; st.del = async (k) => { if (keys.includes(k)) throw Object.assign(new Error("simulated"), { status: 503 }); return d0.call(st, k); }; return () => { st.del = d0; }; };

test("AI attachments: removeUser with one failing file keeps that row (and file), removes the rest; retry removes it", async () => {
  const U = await mk("ai_rm_user"), X = await mk("ai_rm_other");
  const rows = [await aiRow(U.id, 1), await aiRow(U.id, 2), await aiRow(U.id, 3)], other = await aiRow(X.id, 9);
  const undo = failOn([rows[1].key]);
  try { await assert.rejects(AT().removeUser(U.id), e => e.code === "attachment_delete_incomplete" && e.failed.length === 1); }
  finally { undo(); }
  const left = await db().all("SELECT id, storage_key FROM ai_attachments WHERE user_id=$1", [U.id]);
  assert.deepEqual(left.map(r => r.id), [rows[1].id], "only the failed row remains, with its key");
  assert.ok(await S().get(rows[1].key)); assert.equal(await S().get(rows[0].key), null); assert.equal(await S().get(rows[2].key), null);
  assert.equal(await AT().removeUser(U.id), 1, "retry");
  assert.equal(await db().get("SELECT 1 AS x FROM ai_attachments WHERE user_id=$1", [U.id]), undefined);
  assert.equal(await S().get(rows[1].key), null);
  assert.ok(await S().get(other.key), "another member's attachment untouched");
  assert.ok(await db().get("SELECT 1 AS x FROM ai_attachments WHERE id=$1", [other.id]));
});

test("AI attachments: file stored but the metadata insert fails → the file is removed; if that also fails the orphan is swept later", async () => {
  const U = await mk("ai_ins_fail");
  const real = db(), logs = [];
  const mkAtt = (dbx) => require("../ai-core/attachments")({ db: dbx, storage: S(), perms: { fail: (s, c, m) => Object.assign(new Error(m), { status: s, code: c }), requireUse: async () => {}, ownConversation: async () => {} }, now: () => iso(), newId: (p) => p + "_" + crypto.randomBytes(6).toString("hex"), logger: { warn() {}, error: (m, o) => logs.push([m, o]) } });
  const failing = { ...real, dialect: real.dialect, get: real.get, all: real.all, tx: real.tx, run: (sql, p) => (/INSERT INTO ai_attachments/.test(sql) ? Promise.reject(new Error("insert failed")) : real.run(sql, p)) };
  const before = new Set((await S().list("aif/")).map(f => f.key));
  await assert.rejects(mkAtt(failing).upload({ id: U.id }, PNG, { name: "a.png" }), /insert failed/);
  const after1 = (await S().list("aif/")).filter(f => !before.has(f.key));
  assert.deepEqual(after1, [], "compensating delete removed the stored file");
  // now the compensating delete fails too → an aif/ orphan with no row … which sweepOrphans finds and removes
  const st = S(), d0 = st.del; st.del = async () => { throw new Error("storage down"); };
  try { await assert.rejects(mkAtt(failing).upload({ id: U.id }, PNG, { name: "b.png" }), /insert failed/); } finally { st.del = d0; }
  assert.ok(logs.some(([m]) => /orphaned after a failed insert/.test(m)), "logged, not swallowed");
  const orphan = (await S().list("aif/")).filter(f => !before.has(f.key));
  assert.equal(orphan.length, 1);
  assert.equal((await AT().sweepOrphans()).found, 0, "younger than 1 h → left alone (could be an upload in flight)");
  const dry = await AT().sweepOrphans({ minAgeMs: -1000, dryRun: true });
  assert.ok(dry.keys.includes(orphan[0].key)); assert.ok(await S().get(orphan[0].key), "dry run deletes nothing");
});

test("AI attachments: orphan sweep removes only aif/ files without a row; files with rows (any member) stay", async () => {
  const U = await mk("ai_orph");
  const kept = await aiRow(U.id, 1);
  const orphan = "aif/aiatt_orphan" + crypto.randomBytes(4).toString("hex") + "_z"; await S().put(orphan, bytes(), "application/pdf");
  const r = await AT().sweepOrphans({ minAgeMs: -1000 });
  assert.ok(r.removed >= 1 && r.failed === 0, JSON.stringify(r));
  assert.equal(await S().get(orphan), null);
  assert.ok(await S().get(kept.key), "a file with its row is never an orphan");
  for (const row of await db().all("SELECT storage_key FROM ai_attachments WHERE storage_key IS NOT NULL")) assert.ok(await S().get(row.storage_key), "every recorded attachment still has its file");
});

test("AI conversation delete: one attachment fails → 503, conversation and that record kept; retry deletes everything", async () => {
  const U = await mk("ai_conv_del");
  const cid = "aiconv_t" + crypto.randomBytes(4).toString("hex");
  await db().run("INSERT INTO ai_conversations(id,user_id,title,feature,status,created_at,updated_at) VALUES($1,$2,'t','chat','active',$3,$3)", [cid, U.id, iso()]);
  const mid = "aimsg_t" + crypto.randomBytes(4).toString("hex");
  await db().run("INSERT INTO ai_messages(id,conversation_id,user_id,role,content,created_at) VALUES($1,$2,$3,'user','x',$4)", [mid, cid, U.id, iso()]);
  const rows = [await aiRow(U.id, 1, cid, mid), await aiRow(U.id, 2, cid, mid), await aiRow(U.id, 3, cid, mid)];
  const conv = H.app.ctx.aiCore.conversations, undo = failOn([rows[2].key]);
  try { await assert.rejects(conv.remove({ id: U.id }, cid), e => e.status === 503 && e.code === "attachment_delete_failed"); }
  finally { undo(); }
  assert.ok(await db().get("SELECT 1 AS x FROM ai_conversations WHERE id=$1", [cid]), "conversation kept");
  assert.ok(await db().get("SELECT 1 AS x FROM ai_messages WHERE id=$1", [mid]), "messages kept");
  assert.deepEqual((await db().all("SELECT id FROM ai_attachments WHERE conversation_id=$1", [cid])).map(r => r.id), [rows[2].id]);
  assert.ok(await S().get(rows[2].key));
  assert.deepEqual(await conv.remove({ id: U.id }, cid), { ok: true }, "retry");
  assert.equal(await db().get("SELECT 1 AS x FROM ai_conversations WHERE id=$1", [cid]), undefined);
  assert.equal(await db().get("SELECT 1 AS x FROM ai_attachments WHERE conversation_id=$1", [cid]), undefined);
  for (const r of rows) assert.equal(await S().get(r.key), null);
});

test("upload sweep: an expired session row goes only after its temp dir is gone", async () => {
  const U = await mk("up_sweep"), ch = M().chunks;
  const u = ch.init({ owner: U.id, filename: "v.mp4", mime: "video/mp4", kind: "video", size: 10 }); ch.putChunk(u, 0, bytes(10));
  await db().run("INSERT INTO upload_sessions(id,owner,filename,mime,kind,size,chunk_size,total_chunks,received,status,created_at,updated_at,expires_at) VALUES($1,$2,'v.mp4','video/mp4','video',10,$3,1,'[0]','open',$4,$4,$4)", [u.id, U.id, ch.chunkSize, iso(864e5 * 2)]);
  fs.chmodSync(ch.dir, 0o555);
  try { await M().sweepUploads(); assert.ok(await db().get("SELECT 1 AS x FROM upload_sessions WHERE id=$1", [u.id]), "row kept while the dir cannot be removed"); }
  finally { fs.chmodSync(ch.dir, 0o755); }
  await M().sweepUploads();
  assert.equal(await db().get("SELECT 1 AS x FROM upload_sessions WHERE id=$1", [u.id]), undefined);
  assert.equal(fs.existsSync(upDir(u.id)), false);
});
