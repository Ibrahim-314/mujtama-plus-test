/* v2.212.1 (pre-merge round, PR #66) — /media of an erased account across TWO independent app processes.
 * Both processes share one throw-away database (the SQLite file of this run, or the isolated schema of TEST_DATABASE_URL) and one
 * storage directory; each has its own in-memory gate cache. Node A erases, node B serves.
 *   REAL NATS: a real `nats-server` binary is started on 127.0.0.1 for this file (tests skip when it is not installed; set
 *   NATS_SERVER_BIN to point at one). Nothing in this file fakes or injects the MEDIA_DELETED event.
 *   M1 no NATS (in-process bus on each node): B caches "allowed" → A erases → B's next request is 404, file still stored.
 *   M2 no NATS: A's status update fails → B still serves; nothing deleted; A retries → B 404.
 *   N1 real NATS, file deletion fails: B 404 at once, file still stored; the event reached exactly one node (queue group).
 *   N2 real NATS, file deletion succeeds: B 404, files gone.
 *   N3 real NATS stopped mid-run: A erases while disconnected → B 404 at once.
 *   PF1 profile images (pf-<uid>-…), no NATS: B served (and would have cached) an avatar + cover → A runs the REAL account erasure
 *       (status 'deleted', USER_ANONYMISED) while a copy stays in storage → B 404 at once on GET / Range / HEAD, without the event.
 *   PF2 profile images, REAL NATS: four accounts erased on A; USER_ANONYMISED reaches exactly one node each time (queue group:
 *       sometimes A only, sometimes B only) → B 404 every time; then NATS is stopped and a fifth erasure → B 404 too.
 * The guarantee under test: no node serves a deleted item, whatever happens to the event.
 * PostgreSQL isolation: this file never drops or touches any shared schema or database. It refuses to run unless TEST_DATABASE_URL
 * points at a loopback host and a database whose name contains "test" (and differs from DATABASE_URL). It then creates its OWN
 * uniquely named database (a schema is not enough here: migration 100 resolves tables as "public.<name>", so a private schema next to
 * a populated public schema would be migrated wrongly), hands only that database to both app processes, PROVES from inside each process
 * that it is connected to that database and that every application table resolves there, and finally drops only that database.
 */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), net = require("node:net");
const { fork, spawn, spawnSync } = require("node:child_process");

process.env.LOG_SILENT = "1";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "mp-multinode-"));
const STDIR = path.join(ROOT, "storage"), SQLITE = path.join(ROOT, "db.sqlite");
const PG = !!process.env.TEST_DATABASE_URL;
const DBNAME = ("mp_mnode_test_" + process.pid.toString(36) + "_" + require("node:crypto").randomBytes(4).toString("hex")).toLowerCase();
let pgUrl = null; // the URL of this file's own database, handed to both processes
/** refuse anything that cannot be proven to be a throw-away local test database */
function pgGuard() {
  const u = new URL(process.env.TEST_DATABASE_URL), db = decodeURIComponent(u.pathname.replace(/^\//, ""));
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error(`refusing to run: TEST_DATABASE_URL host "${host}" is not loopback — isolation cannot be proven`);
  if (!/test/i.test(db)) throw new Error(`refusing to run: database "${db}" is not named as a test database`);
  if (process.env.DATABASE_URL) { const p = new URL(process.env.DATABASE_URL); if (p.hostname === u.hostname && p.port === u.port && p.pathname === u.pathname) throw new Error("refusing to run: TEST_DATABASE_URL is the same database as DATABASE_URL"); }
  return u;
}
async function pgAdmin(fn, url = process.env.TEST_DATABASE_URL) { const { Client } = require("pg"); const c = new Client({ connectionString: url }); await c.connect(); try { return await fn(c); } finally { await c.end(); } }
async function pgCreateDb() {
  const u = pgGuard();
  try { await pgAdmin((c) => c.query(`CREATE DATABASE "${DBNAME}"`)); }
  catch (e) { throw new Error(`refusing to run: cannot create a private test database (${e.message}) — isolation cannot be proven`); }
  u.pathname = "/" + DBNAME; pgUrl = u.toString();
}
async function pgDropDb() { if (!pgUrl) return; await pgAdmin((c) => c.query(`DROP DATABASE IF EXISTS "${DBNAME}" WITH (FORCE)`)); pgUrl = null; }
const NATS_BIN = process.env.NATS_SERVER_BIN || (spawnSync("sh", ["-c", "command -v nats-server"]).stdout.toString().trim() || null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() { return new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); }); }
async function startNats() {
  const port = await freePort(), p = spawn(NATS_BIN, ["-a", "127.0.0.1", "-p", String(port)], { stdio: "ignore" });
  for (let i = 0; i < 100; i++) { if (await new Promise((r) => { const c = net.connect(port, "127.0.0.1", () => { c.end(); r(true); }).on("error", () => r(false)); })) return { url: `nats://127.0.0.1:${port}`, stop: () => new Promise((r) => { if (p.exitCode !== null || p.signalCode !== null) return r(); p.once("exit", r); p.kill("SIGKILL"); }) }; await sleep(50); }
  p.kill("SIGKILL"); throw new Error("nats-server did not start");
}
const nodes = [];
async function startNode(natsUrl) {
  const env = { ...process.env, MP_TEST_STORAGE_DIR: STDIR, MP_TEST_SQLITE: SQLITE }; delete env.NATS_URL; delete env.DATABASE_URL; if (natsUrl) env.NATS_URL = natsUrl;
  if (PG) env.TEST_DATABASE_URL = pgUrl; // this file's own database only
  const cp = fork(path.join(__dirname, "fixtures", "media-node.js"), [], { env, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  const q = []; let wake = null;
  cp.on("message", (m) => { q.push(m); wake?.(); });
  const next = async (ev, ms = 30e3) => {
    const t0 = Date.now();
    for (;;) {
      const i = q.findIndex((m) => m.ev === ev || m.ev === "error"); if (i >= 0) { const m = q.splice(i, 1)[0]; if (m.ev === "error") throw new Error("node: " + m.err); return m; }
      if (Date.now() - t0 > ms) throw new Error("timeout waiting for " + ev);
      await new Promise((r) => { wake = r; setTimeout(r, 100); });
    }
  };
  const ready = await next("ready", 60e3);
  const n = { cp, base: `http://127.0.0.1:${ready.port}`, bus: ready.bus, next, call: async (m, ev) => { cp.send(m); return next(ev); }, stop: () => new Promise((r) => { if (cp.exitCode !== null) return r(); cp.once("exit", r); cp.kill("SIGKILL"); }) };
  nodes.push(n); return n;
}
async function clean() {
  for (const n of nodes.splice(0)) await n.stop();
  if (PG) { await pgDropDb(); await pgCreateDb(); } // only this file's own database, recreated empty
  else for (const f of [SQLITE, SQLITE + "-wal", SQLITE + "-shm"]) fs.rmSync(f, { force: true });
}
/** two nodes on the same database; A is started first so it runs the migrations alone */
/** PostgreSQL: each process proves from its own pool that it works in this file's database and nowhere else */
async function proveIsolation(...ns) {
  if (!PG) return;
  const shared = decodeURIComponent(new URL(process.env.TEST_DATABASE_URL).pathname.slice(1));
  for (const n of ns) {
    const p = await n.call({ cmd: "schema" }, "schema");
    assert.equal(p.database, DBNAME, "current_database() of the app process is this file's own database");
    assert.notEqual(p.database, shared, "not the shared test database");
    assert.ok(p.tables > 50, "the migrations created the application tables here: " + p.tables);
    assert.deepEqual(p.elsewhere, [], "every application table resolves in this database's current schema");
  }
}
async function pair(natsUrl) { await clean(); const A = await startNode(natsUrl); const B = await startNode(natsUrl); await proveIsolation(A, B); return { A, B }; }

let seq = 0;
async function member(node) {
  await node.call({ cmd: "rlClear" }, "rl");
  const handle = "mn" + process.pid.toString(36) + (++seq);
  const r = await fetch(node.base + "/api/auth/register", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Origin: node.base }, body: JSON.stringify({ name: "عضو " + handle, handle, password: "secret123" }) });
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
  return { id: j.user.id, cookie: r.headers.get("set-cookie").split(";")[0] };
}
async function upload(node, u) {
  const r = await fetch(node.base + "/api/media", { method: "POST", headers: { Cookie: u.cookie, "X-Requested-With": "mujtama", "Content-Type": "application/octet-stream", Origin: node.base }, body: PNG });
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j)); return j.media;
}
const status = (node, url, method = "GET", headers = {}) => fetch(node.base + url, { method, headers }).then(async (r) => { await r.arrayBuffer(); return r.status; });
/** GET, Range and HEAD statuses of one url on one node */
const three = async (node, url) => [await status(node, url), await status(node, url, "GET", { Range: "bytes=0-9" }), await status(node, url, "HEAD")];
/** a profile image + cover of `u` written into the shared storage, as identity.js names them */
function plantPf(u) {
  const names = [`pf-${u.id}-avatar-${"a".repeat(10)}-128.webp`, `pf-${u.id}-cover-${"c".repeat(10)}-640.webp`];
  fs.mkdirSync(STDIR, { recursive: true }); for (const n of names) fs.writeFileSync(path.join(STDIR, n), Buffer.concat([PNG, Buffer.alloc(64)]));
  return names.map((n) => "/media/" + n);
}
const fileOf = (m) => path.join(STDIR, path.basename(m.url));
async function received(...ns) { await sleep(500); let s = 0; for (const n of ns) s += (await n.call({ cmd: "info" }, "info")).received; return s; }

test.before(() => { if (PG) pgGuard(); }); // stops the whole file with a clear message when isolation cannot be proven
test.after(async () => { for (const n of nodes.splice(0)) await n.stop(); if (PG) await pgDropDb(); fs.rmSync(ROOT, { recursive: true, force: true }); });

test("P0 (PostgreSQL only): the test runs in its own database; the shared one and every other database are untouched", { skip: !PG && "needs TEST_DATABASE_URL" }, async () => {
  const list = () => pgAdmin(async (c) => (await c.query("SELECT datname FROM pg_database ORDER BY 1")).rows.map((r) => r.datname));
  const sharedTables = () => pgAdmin(async (c) => (await c.query("SELECT schemaname || '.' || tablename AS t FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') ORDER BY 1")).rows.map((r) => r.t));
  const before = await list(), sharedBefore = await sharedTables();
  const { A } = await pair(null); // proveIsolation ran inside pair()
  const u = await member(A); await upload(A, u);
  assert.equal(await pgAdmin(async (c) => (await c.query("SELECT count(*)::int AS n FROM media")).rows[0].n, pgUrl), 1, "the upload landed in the private database");
  assert.deepEqual(await sharedTables(), sharedBefore, "no table created or dropped in the shared test database");
  for (const n of nodes.splice(0)) await n.stop();
  await pgDropDb();
  const after = await list();
  assert.ok(!after.includes(DBNAME), "private database dropped");
  assert.deepEqual(after, before.filter((x) => x !== DBNAME), "every other database is still there");
});

/* ---------------- without NATS: each node has its own in-process bus ---------------- */
test("M1 (no NATS, 2 processes): B cached 'allowed' → A erases (file deletion fails) → B's next request is 404, file still stored", async () => {
  const { A, B } = await pair(null); assert.equal(A.bus, "memory"); assert.equal(B.bus, "memory");
  const u = await member(A), m = await upload(A, u);
  assert.equal(await status(B, m.url), 200); assert.equal(await status(B, m.url), 200, "B serves it from its cached gate entry");
  const e = await A.call({ cmd: "erase", uid: u.id, failUnlink: true }, "erased"); assert.equal(e.ok, false); assert.equal(e.code, "media_erasure_incomplete");
  assert.ok(fs.existsSync(fileOf(m)), "a copy of the file is still in storage");
  assert.equal(await status(B, m.url), 404, "B refuses at once although it never received MEDIA_DELETED");
  assert.equal(await status(A, m.url), 404);
  assert.equal(await received(B), 0, "B's in-process bus never heard the event");
  // retry with working storage
  assert.equal((await A.call({ cmd: "erase", uid: u.id }, "erased")).ok, true); assert.ok(!fs.existsSync(fileOf(m)));
  assert.equal(await status(B, m.url), 404);
});

test("M2 (no NATS, 2 processes): A's status update fails → no event, nothing deleted, B still serves; the retry → B 404", async () => {
  const { A, B } = await pair(null);
  const u = await member(A), m = await upload(A, u);
  assert.equal(await status(B, m.url), 200);
  await A.call({ cmd: "failUpdateOnce" }, "armed");
  const e = await A.call({ cmd: "erase", uid: u.id }, "erased"); assert.equal(e.ok, false); assert.match(e.err, /simulated database failure/);
  assert.equal(await received(A, B), 0, "no MEDIA_DELETED");
  assert.ok(fs.existsSync(fileOf(m))); assert.equal(await status(B, m.url), 200, "healthy item still served on B"); assert.equal(await status(A, m.url), 200);
  assert.equal((await A.call({ cmd: "erase", uid: u.id }, "erased")).ok, true);
  assert.equal(await status(B, m.url), 404); assert.equal(await status(A, m.url), 404); assert.ok(!fs.existsSync(fileOf(m)));
});

/* ---------------- with a REAL nats-server ---------------- */
test("N1-N3 (REAL NATS, 2 processes): file deletion fails / succeeds / NATS stopped — B never serves a deleted item", { skip: !NATS_BIN && "nats-server binary not installed" }, async () => {
  const nats = await startNats();
  try {
    const { A, B } = await pair(nats.url); assert.equal(A.bus, "nats", "A on real NATS"); assert.equal(B.bus, "nats", "B on real NATS");

    // N1: file deletion fails
    const u1 = await member(A), m1 = await upload(A, u1);
    assert.equal(await status(B, m1.url), 200); assert.equal(await status(B, m1.url), 200);
    const e1 = await A.call({ cmd: "erase", uid: u1.id, failUnlink: true }, "erased"); assert.equal(e1.ok, false);
    assert.equal(await status(B, m1.url), 404, "N1: B 404 at once"); assert.ok(fs.existsSync(fileOf(m1)), "N1: file still stored");
    const got1 = await received(A, B);
    assert.equal(got1, 1, "N1: the queue group delivers MEDIA_DELETED to exactly ONE node of the cluster (not a broadcast)");
    assert.equal((await A.call({ cmd: "erase", uid: u1.id }, "erased")).ok, true, "N1: retry"); assert.ok(!fs.existsSync(fileOf(m1)));
    assert.equal(await status(B, m1.url), 404);

    // N2: file deletion succeeds
    const u2 = await member(A), m2 = await upload(A, u2);
    assert.equal(await status(B, m2.url), 200);
    const e2 = await A.call({ cmd: "erase", uid: u2.id }, "erased"); assert.equal(e2.ok, true); assert.equal(e2.r.media, 1);
    assert.equal(await status(B, m2.url), 404, "N2: B 404"); assert.ok(!fs.existsSync(fileOf(m2)));

    // N3: NATS goes down
    const u3 = await member(A), m3 = await upload(A, u3);
    assert.equal(await status(B, m3.url), 200, "N3: cached on B while NATS is up");
    await nats.stop(); await sleep(300);
    const before = (await A.call({ cmd: "info" }, "info")).stats;
    const e3 = await A.call({ cmd: "erase", uid: u3.id, failUnlink: true }, "erased"); assert.equal(e3.ok, false);
    const after = (await A.call({ cmd: "info" }, "info")).stats;
    assert.equal(after.local, before.local + 1, "N3: with NATS down A delivered the event in-process only");
    assert.equal(await status(B, m3.url), 404, "N3: B 404 at once without the event"); assert.ok(fs.existsSync(fileOf(m3)));
    assert.equal(await status(A, m3.url), 404);
    // a healthy item of another member is unaffected on both nodes
    const u4 = await member(A), m4 = await upload(A, u4);
    assert.equal(await status(B, m4.url), 200); assert.equal(await status(A, m4.url), 200);
  } finally { await nats.stop().catch(() => { }); }
});

/* ---------------- profile images (pf-) of an erased account ---------------- */
test("PF1 (no NATS, 2 processes): avatar + cover served on B → A erases the account (copy stays in storage) → B 404 on GET/Range/HEAD at once", async () => {
  const { A, B } = await pair(null);
  const alive = await member(A), gone = await member(A);
  const [ka] = plantPf(alive), kg = plantPf(gone);
  for (const u of [ka, ...kg]) { assert.deepEqual(await three(B, u), [200, 206, 200], "before: " + u); assert.deepEqual(await three(B, u), [200, 206, 200], "again (any cache primed): " + u); }
  const e = await A.call({ cmd: "eraseUser", uid: gone.id, keepPf: true }, "erasedUser"); assert.equal(e.ok, true, e.err); assert.equal(e.status, "deleted");
  for (const u of kg) { assert.ok(fs.existsSync(path.join(STDIR, path.basename(u))), "copy still in storage: " + u); assert.deepEqual(await three(B, u), [404, 404, 404], "B after erasure: " + u); assert.deepEqual(await three(A, u), [404, 404, 404], "A: " + u); }
  assert.equal((await B.call({ cmd: "info" }, "info")).got.USER_ANONYMISED, 0, "B never received the event");
  assert.deepEqual(await three(B, ka), [200, 206, 200], "a live member's avatar is unchanged");
});

test("PF2 (REAL NATS, 2 processes): the event reaches ONE node per erasure; B refuses every time; then NATS down → B still refuses", { skip: !NATS_BIN && "nats-server binary not installed" }, async () => {
  const nats = await startNats();
  try {
    const { A, B } = await pair(nats.url); assert.equal(A.bus, "nats"); assert.equal(B.bus, "nats");
    const alive = await member(A); const [ka] = plantPf(alive);
    const seen = [];
    for (let i = 0; i < 4; i++) {
      const g = await member(A), kg = plantPf(g);
      for (const u of kg) assert.deepEqual(await three(B, u), [200, 206, 200]);
      const a0 = (await A.call({ cmd: "info" }, "info")).got.USER_ANONYMISED, b0 = (await B.call({ cmd: "info" }, "info")).got.USER_ANONYMISED;
      const e = await A.call({ cmd: "eraseUser", uid: g.id, keepPf: true }, "erasedUser"); assert.equal(e.ok, true, e.err);
      for (const u of kg) assert.deepEqual(await three(B, u), [404, 404, 404], `erasure ${i + 1}: B refuses ${u} at once`);
      await sleep(500);
      const a1 = (await A.call({ cmd: "info" }, "info")).got.USER_ANONYMISED, b1 = (await B.call({ cmd: "info" }, "info")).got.USER_ANONYMISED;
      assert.equal((a1 - a0) + (b1 - b0), 1, "USER_ANONYMISED delivered to exactly one node of the cluster");
      seen.push(a1 - a0 === 1 ? "A" : "B");
      for (const u of kg) assert.deepEqual(await three(B, u), [404, 404, 404]);
    }
    process.stderr.write(`# PF2 USER_ANONYMISED delivered to: ${seen.join(",")}\n`);
    // NATS goes down
    const g5 = await member(A), k5 = plantPf(g5);
    for (const u of k5) assert.deepEqual(await three(B, u), [200, 206, 200]);
    await nats.stop(); await sleep(300);
    const e5 = await A.call({ cmd: "eraseUser", uid: g5.id, keepPf: true }, "erasedUser"); assert.equal(e5.ok, true, e5.err);
    for (const u of k5) { assert.ok(fs.existsSync(path.join(STDIR, path.basename(u)))); assert.deepEqual(await three(B, u), [404, 404, 404], "NATS down: B refuses " + u); }
    assert.deepEqual(await three(B, ka), [200, 206, 200], "a live member's avatar is unchanged");
  } finally { await nats.stop().catch(() => { }); }
});
