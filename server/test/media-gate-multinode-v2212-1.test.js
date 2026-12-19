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
 * The guarantee under test: no node serves a deleted item, whatever happens to the event. */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), net = require("node:net");
const { fork, spawn, spawnSync } = require("node:child_process");

process.env.LOG_SILENT = "1";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "mp-multinode-"));
const STDIR = path.join(ROOT, "storage"), SQLITE = path.join(ROOT, "db.sqlite");
const PG = !!process.env.TEST_DATABASE_URL;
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
  const env = { ...process.env, MP_TEST_STORAGE_DIR: STDIR, MP_TEST_SQLITE: SQLITE }; delete env.NATS_URL; if (natsUrl) env.NATS_URL = natsUrl;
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
  if (PG) { const { Client } = require("pg"); const c = new Client({ connectionString: process.env.TEST_DATABASE_URL }); await c.connect(); await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public"); await c.end(); }
  else for (const f of [SQLITE, SQLITE + "-wal", SQLITE + "-shm"]) fs.rmSync(f, { force: true });
}
/** two nodes on the same database; A is started first so it runs the migrations alone */
async function pair(natsUrl) { await clean(); const A = await startNode(natsUrl); const B = await startNode(natsUrl); return { A, B }; }

let seq = 0;
async function member(node) {
  const handle = "mn" + process.pid.toString(36) + (++seq);
  const r = await fetch(node.base + "/api/auth/register", { method: "POST", headers: { "X-Requested-With": "mujtama", "Content-Type": "application/json", Origin: node.base }, body: JSON.stringify({ name: "عضو " + handle, handle, password: "secret123" }) });
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
  return { id: j.user.id, cookie: r.headers.get("set-cookie").split(";")[0] };
}
async function upload(node, u) {
  const r = await fetch(node.base + "/api/media", { method: "POST", headers: { Cookie: u.cookie, "X-Requested-With": "mujtama", "Content-Type": "application/octet-stream", Origin: node.base }, body: PNG });
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j)); return j.media;
}
const status = (node, url) => fetch(node.base + url).then(async (r) => { await r.arrayBuffer(); return r.status; });
const fileOf = (m) => path.join(STDIR, path.basename(m.url));
async function received(...ns) { await sleep(500); let s = 0; for (const n of ns) s += (await n.call({ cmd: "info" }, "info")).received; return s; }

test.after(async () => { await clean().catch(() => { }); fs.rmSync(ROOT, { recursive: true, force: true }); });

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
