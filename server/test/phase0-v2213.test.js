/* v2.213 phase 0 — (1) admin only via ADMIN_BOOTSTRAP_PI_UID with a server-verified Pi uid;
 * (2) media / profile images of deleted accounts (and deleted media rows) are never served, active members unchanged. */
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path");
process.env.LOG_SILENT = "1";
const { boot } = require("./helpers");
let H;
test.before(async () => { H = await boot({ testFirstAccountAdmin: false }); });
test.after(() => H.app.close());
const db = () => H.app.ctx.db;
const role = async (where, v) => (await db().get(`SELECT role FROM users WHERE ${where}=$1`, [v]))?.role;
const withPi = async (fn) => {
  const pi = H.app.ctx.services.pi, v0 = pi.verify, a0 = pi.authEnabled;
  pi.authEnabled = () => true; pi.verify = async (t) => { if (t.startsWith("bad")) { const e = new Error("pi"); e.status = 401; throw e; } return { uid: "uid_" + t, username: "pi_" + t }; };
  try { return await fn(); } finally { pi.verify = v0; pi.authEnabled = a0; }
};
const piLogin = (t, c = new H.Client()) => c.req("POST", "/api/auth/pi", { accessToken: t });
const resetAdmins = () => db().run("UPDATE users SET role='user' WHERE role='admin'");

test("Pi bootstrap: no env → verified Pi sign-in on an empty DB stays user", async () => withPi(async () => {
  delete process.env.ADMIN_BOOTSTRAP_PI_UID;
  const r = await piLogin("first"); assert.equal(r.status, 200, r.error);
  assert.equal(await role("pi_uid", "uid_first"), "user");
}));

test("Pi bootstrap: matching verified uid → admin once; other uids, request-body uid, failed verify → never", async () => withPi(async () => {
  await resetAdmins(); process.env.ADMIN_BOOTSTRAP_PI_UID = "uid_owner";
  try {
    // a client-supplied uid in the body is ignored (only pi.verify's result counts)
    const fake = await new H.Client().req("POST", "/api/auth/pi", { accessToken: "someone", uid: "uid_owner", piUid: "uid_owner" });
    assert.equal(fake.status, 200); assert.equal(await role("pi_uid", "uid_someone"), "user");
    assert.equal((await piLogin("bad_owner")).status >= 400, true, "failed verification");
    assert.equal((await db().get("SELECT COUNT(*) n FROM users WHERE role='admin'")).n, 0);
    // password sign-up with the same handle as the owner's Pi username gains nothing
    await new H.Client().req("POST", "/api/auth/register", { name: "منتحل", handle: "pi_owner", password: "secret1234" });
    assert.equal(await role("handle", "pi_owner"), "user");
    const ok = await piLogin("owner"); assert.equal(ok.status, 200, ok.error); assert.equal(ok.user.role, "admin");
    assert.equal(await role("pi_uid", "uid_owner"), "admin");
    // the real audit row (no fallback: a failing query fails the test)
    const ownerId = (await db().get("SELECT id FROM users WHERE pi_uid='uid_owner'")).id;
    const rows = await db().all("SELECT action, target, reason, by_user FROM audit_log WHERE action='admin_bootstrap'");
    assert.equal(rows.length, 1, "exactly one admin_bootstrap audit entry");
    assert.deepEqual({ ...rows[0] }, { action: "admin_bootstrap", target: ownerId, reason: "ADMIN_BOOTSTRAP_PI_UID", by_user: ownerId });
    assert.equal((await H.app.ctx.verifyAudit()).ok, true, "audit hash chain intact");
    assert.equal((await piLogin("other")).status, 200); assert.equal(await role("pi_uid", "uid_other"), "user");
  } finally { delete process.env.ADMIN_BOOTSTRAP_PI_UID; }
}));

test("Pi bootstrap: an admin already exists → the configured uid is NOT promoted", async () => withPi(async () => {
  await resetAdmins();
  const x = await db().get("SELECT id FROM users WHERE pi_uid='uid_other'");
  await db().run("UPDATE users SET role='admin' WHERE id=$1", [x.id]);
  process.env.ADMIN_BOOTSTRAP_PI_UID = "uid_late";
  try { await piLogin("late"); assert.equal(await role("pi_uid", "uid_late"), "user"); }
  finally { delete process.env.ADMIN_BOOTSTRAP_PI_UID; await resetAdmins(); }
}));

test("Pi bootstrap: existing (pre-created) owner account is promoted on its next verified sign-in", async () => withPi(async () => {
  await resetAdmins(); await piLogin("existing"); assert.equal(await role("pi_uid", "uid_existing"), "user");
  process.env.ADMIN_BOOTSTRAP_PI_UID = "uid_existing";
  try { await piLogin("existing"); assert.equal(await role("pi_uid", "uid_existing"), "admin"); }
  finally { delete process.env.ADMIN_BOOTSTRAP_PI_UID; await resetAdmins(); }
}));

test("Pi bootstrap: concurrency — 6 parallel sign-ins (owner ×3 + others) → exactly one admin, the owner", async () => withPi(async () => {
  await resetAdmins(); process.env.ADMIN_BOOTSTRAP_PI_UID = "uid_racer";
  const rl = H.app.ctx.rl, hit0 = rl.hit; rl.hit = () => true; // the race, not the per-IP login limit, is under test
  try {
    const rs = await Promise.all(["racer", "racer", "racer", "x1", "x2", "x3"].map(t => piLogin(t)));
    // others always sign in; of the 3 simultaneous FIRST sign-ins of the same new Pi uid at least one succeeds. On PostgreSQL
    // a loser can hit pi_uid UNIQUE (pre-existing SELECT-then-INSERT race in piAuth, outside this PR) — it never yields a
    // second account or a second admin, which is what this test guards.
    assert.ok(rs.slice(3).every(r => r.status === 200), JSON.stringify(rs.map(r => r.status)));
    assert.ok(rs.slice(0, 3).some(r => r.status === 200), JSON.stringify(rs.map(r => r.status)));
    if (!process.env.TEST_DATABASE_URL) assert.ok(rs.every(r => r.status === 200), "SQLite: all succeed");
    const admins = await db().all("SELECT pi_uid FROM users WHERE role='admin'");
    assert.equal(admins.length, 1); assert.equal(admins[0].pi_uid, "uid_racer");
    assert.equal((await db().get("SELECT COUNT(*) n FROM users WHERE pi_uid='uid_racer'")).n, 1, "no duplicate owner account");
  } finally { rl.hit = hit0; delete process.env.ADMIN_BOOTSTRAP_PI_UID; await resetAdmins(); }
}));

test("Pi bootstrap: demo, deleted and developer-bot accounts never qualify", async () => {
  await resetAdmins(); const users = H.app.ctx.services.users;
  process.env.ADMIN_BOOTSTRAP_PI_UID = "uid_demo_x";
  try {
    await db().run("INSERT INTO users(id,handle,name,color,role,pi_uid,prefs,created_at) VALUES('u_demo_p0','demo_p0','Demo','#000','user','uid_demo_x','{}',$1)", [new Date().toISOString()]);
    const pi = H.app.ctx.services.pi, v0 = pi.verify, a0 = pi.authEnabled;
    pi.authEnabled = () => true; pi.verify = async () => ({ uid: "uid_demo_x", username: "demo_p0" });
    try { await piLogin("whatever"); } finally { pi.verify = v0; pi.authEnabled = a0; }
    assert.equal(await role("id", "u_demo_p0"), "user", "demo account");
    // a deleted account holding the uid is not promoted
    process.env.ADMIN_BOOTSTRAP_PI_UID = "uid_gone";
    await db().run("INSERT INTO users(id,handle,name,color,role,pi_uid,status,prefs,created_at) VALUES('u_gonep0','gone_p0','x','#000','user','uid_gone','deleted','{}',$1)", [new Date().toISOString()]);
    const pv = H.app.ctx.services.pi, v1 = pv.verify, a1 = pv.authEnabled; pv.authEnabled = () => true; pv.verify = async () => ({ uid: "uid_gone", username: "gone" });
    try { await piLogin("gone"); } catch { /* deleted account may refuse sign-in */ } finally { pv.verify = v1; pv.authEnabled = a1; }
    assert.equal(await role("id", "u_gonep0"), "user", "deleted account");
    // developer bot: created without a Pi uid → createUser never promotes
    const bot = await users.createUser({ name: "بوت", handle: "bot_p0" });
    assert.equal((await db().get("SELECT role FROM users WHERE id=$1", [bot.id])).role, "user");
    assert.equal((await db().get("SELECT COUNT(*) n FROM users WHERE role='admin'")).n, 0);
  } finally { delete process.env.ADMIN_BOOTSTRAP_PI_UID; }
});

/* ---------- media of deleted accounts ---------- */
const put = (key, body = "x".repeat(64)) => { const f = H.app.ctx.services.media.storage.path(key); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
const mkMedia = async (mid, owner) => { put(mid + ".webp"); put(mid + "-480.webp"); await db().run("INSERT INTO media(id,owner,kind,mime,size,storage_key,status,variants,created_at) VALUES($1,$2,'image','image/webp',64,$3,'ready',$4,$5)", [mid, owner, mid + ".webp", { original: "/media/" + mid + ".webp" }, new Date().toISOString()]); };
const st = async (u, method = "GET", headers = {}) => { const r = await fetch(H.base + u, { method, headers }); await r.arrayBuffer(); return r.status; };

test("media: active members' media and avatars still served (GET, Range, HEAD); deleted account → 404 at once", async () => {
  const A = new H.Client(), B = new H.Client();
  const a = (await A.req("POST", "/api/auth/register", { name: "عضو نشط", handle: "media_alive", password: "secret1234" })).user;
  const b = (await B.req("POST", "/api/auth/register", { name: "عضو سيحذف", handle: "media_gone", password: "secret1234" })).user;
  await mkMedia("md_alivep0aa", a.id); await mkMedia("md_gonep0bbb", b.id);
  const pa = `pf-${a.id}-avatar-aaaaaaaaaa-128.webp`, pb = `pf-${b.id}-avatar-bbbbbbbbbb-128.webp`, pbc = `pf-${b.id}-cover-cccccccccc-640.webp`;
  put(pa); put(pb); put(pbc);
  for (const u of ["/media/md_alivep0aa.webp", "/media/md_alivep0aa-480.webp", "/media/" + pa, "/media/md_gonep0bbb.webp", "/media/" + pb]) {
    assert.equal(await st(u), 200, u); assert.equal(await st(u, "GET", { Range: "bytes=0-9" }), 206, u + " range"); assert.equal(await st(u, "HEAD"), 200, u + " head");
  }
  await H.app.ctx.services.compliance.eraseUser(b.id); // cache primed above: erasure must clear it
  for (const u of ["/media/md_gonep0bbb.webp", "/media/md_gonep0bbb-480.webp", "/media/" + pb, "/media/" + pbc, "/media/media/" + pb]) {
    assert.equal(await st(u), 404, u); assert.equal(await st(u, "GET", { Range: "bytes=0-9" }), 404, u + " range"); assert.equal(await st(u, "HEAD"), 404, u + " head");
  }
  for (const u of ["/media/md_alivep0aa.webp", "/media/md_alivep0aa-480.webp", "/media/" + pa]) assert.equal(await st(u), 200, "still served: " + u);
});

test("media: a deleted/purged media row of an active member → 404; unknown pf owner → 404; non-user files unaffected", async () => {
  const C = new H.Client(); const c = (await C.req("POST", "/api/auth/register", { name: "عضو", handle: "media_rows", password: "secret1234" })).user;
  await mkMedia("md_delrowp0x", c.id); await mkMedia("md_purgep0xy", c.id); await mkMedia("md_okrowp0xz", c.id);
  await db().run("UPDATE media SET status='deleted' WHERE id='md_delrowp0x'"); await db().run("UPDATE media SET status='purged' WHERE id='md_purgep0xy'");
  assert.equal(await st("/media/md_delrowp0x.webp"), 404); assert.equal(await st("/media/md_purgep0xy-480.webp"), 404);
  assert.equal(await st("/media/md_okrowp0xz.webp"), 200);
  put("pf-u_nosuchuser1-avatar-dddddddddd-128.webp"); assert.equal(await st("/media/pf-u_nosuchuser1-avatar-dddddddddd-128.webp"), 404);
  // orphan: an md_ file with NO media row (lost row / half-finished upload / copied blob) is never served
  put("md_orphanp0zz.webp"); put("md_orphanp0zz-480.webp");
  for (const u of ["/media/md_orphanp0zz.webp", "/media/md_orphanp0zz-480.webp"]) { assert.equal(await st(u), 404, u); assert.equal(await st(u, "HEAD"), 404, u + " head"); assert.equal(await st(u, "GET", { Range: "bytes=0-9" }), 404, u + " range"); }
  put("plainfile-p0.webp"); assert.equal(await st("/media/plainfile-p0.webp"), 200, "keys outside md_/pf-u_ are untouched");
});

/* ---------- PostgreSQL only (TEST_DATABASE_URL): a real server, real parallel connections ---------- */
const PG = process.env.TEST_DATABASE_URL, pgOnly = { skip: !PG && "needs TEST_DATABASE_URL (PostgreSQL)" };
const mkUsers = async (n, tag) => { const ids = []; for (let i = 0; i < n; i++) { const uid = `u_${tag}${i}pgx`; await db().run("INSERT INTO users(id,handle,name,color,role,prefs,created_at) VALUES($1,$2,'x','#000','user','{}',$3)", [uid, `${tag}${i}`, new Date().toISOString()]); ids.push(uid); } return ids; };

test("PG control: the bare UPDATE … NOT EXISTS lets two transactions promote two accounts (why a lock is needed)", pgOnly, async () => {
  assert.equal(db().dialect, "postgres");
  await resetAdmins(); const [a, b] = await mkUsers(2, "ctl");
  const { Client } = require("pg"), c1 = new Client({ connectionString: PG }), c2 = new Client({ connectionString: PG });
  await c1.connect(); await c2.connect();
  const naive = "UPDATE users SET role='admin' WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM users a WHERE a.role='admin')";
  try {
    await c1.query("BEGIN"); await c2.query("BEGIN");
    assert.equal((await c1.query(naive, [a])).rowCount, 1);
    assert.equal((await c2.query(naive, [b])).rowCount, 1, "second transaction does not see the first's uncommitted admin");
    await c1.query("COMMIT"); await c2.query("COMMIT");
    assert.equal((await db().get("SELECT COUNT(*) n FROM users WHERE role='admin'")).n, 2, "naive SQL → two admins on PostgreSQL");
  } finally { await c1.end(); await c2.end(); await resetAdmins(); }
});

test("PG: promoteIfNoAdmin waits for a concurrent promotion and then promotes nobody", pgOnly, async () => {
  await resetAdmins(); const [a, b] = await mkUsers(2, "lck"); const users = H.app.ctx.services.users;
  const { Client } = require("pg"), c1 = new Client({ connectionString: PG }); await c1.connect();
  try {
    await c1.query("BEGIN"); await c1.query("SELECT pg_advisory_xact_lock(72130001)");
    assert.equal((await c1.query("UPDATE users SET role='admin' WHERE id=$1", [a])).rowCount, 1);
    let done = false; const p = users.promoteIfNoAdmin(b).then(v => { done = true; return v; });
    await new Promise(r => setTimeout(r, 400)); assert.equal(done, false, "second promotion blocks on the lock");
    await c1.query("COMMIT");
    assert.equal(await p, false, "after the first commits it sees the admin and changes nothing");
    const admins = await db().all("SELECT id FROM users WHERE role='admin'"); assert.deepEqual(admins.map(x => x.id), [a]);
  } finally { await c1.end(); await resetAdmins(); }
});

test("PG: 20 parallel promotions of 20 different accounts → exactly one admin (repeated 5×)", pgOnly, async () => {
  const users = H.app.ctx.services.users;
  for (let round = 0; round < 5; round++) {
    await resetAdmins(); const ids = await mkUsers(20, "par" + round);
    const res = await Promise.all(ids.map(i => users.promoteIfNoAdmin(i)));
    assert.equal(res.filter(Boolean).length, 1, "one winner, round " + round);
    assert.equal((await db().get("SELECT COUNT(*) n FROM users WHERE role='admin'")).n, 1, "round " + round);
  }
  await resetAdmins();
});

test("PG: Pi bootstrap racing a dev handle bootstrap (two different accounts) → exactly one admin", pgOnly, async () => withPi(async () => {
  await resetAdmins(); const env0 = process.env.NODE_ENV;
  process.env.ADMIN_BOOTSTRAP_PI_UID = "uid_pgrace"; process.env.ADMIN_BOOTSTRAP_HANDLE = "pgrace_dev"; process.env.NODE_ENV = "test";
  const rl = H.app.ctx.rl, hit0 = rl.hit; rl.hit = () => true;
  try {
    await Promise.all([piLogin("pgrace"), piLogin("pgrace"), new H.Client().req("POST", "/api/auth/register", { name: "مطوّر", handle: "pgrace_dev", password: "secret1234" })]);
    assert.equal((await db().get("SELECT COUNT(*) n FROM users WHERE role='admin'")).n, 1);
    assert.equal((await db().get("SELECT COUNT(*) n FROM users WHERE pi_uid='uid_pgrace'")).n, 1, "pi_uid UNIQUE: one owner account");
  } finally { rl.hit = hit0; delete process.env.ADMIN_BOOTSTRAP_PI_UID; delete process.env.ADMIN_BOOTSTRAP_HANDLE; if (env0 === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env0; await resetAdmins(); }
}));
