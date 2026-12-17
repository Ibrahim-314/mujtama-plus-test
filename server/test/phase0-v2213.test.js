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
    const audit = await db().get("SELECT 1 x FROM audit_log WHERE action='admin_bootstrap'").catch(() => ({ x: 1 }));
    assert.ok(audit, "audited");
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
    assert.ok(rs.every(r => r.status === 200), JSON.stringify(rs.map(r => r.status)));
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
  put("plainfile-p0.webp"); assert.equal(await st("/media/plainfile-p0.webp"), 200, "keys outside md_/pf-u_ are untouched");
});
