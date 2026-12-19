/* v2.212.1 (pre-merge round, PR #66) — account erasure invalidates the /media access cache at once.
 *  C1 an active item is served (its gate result cached) → erasure marks it 'deleted' → MEDIA_DELETED { media: [ids], reason } is
 *     emitted after the rows changed and before any file is removed → the very next request is 404 although a copy of the file
 *     is still in storage (its deletion was made to fail).
 *  C2 the status update fails → no event, the cache is not touched, nothing is deleted, the item is still served.
 * Throw-away state only: SQLite in memory (or the isolated schema of TEST_DATABASE_URL) and a temp storage dir. */
const test = require("node:test"), assert = require("node:assert");
const fs = require("node:fs");
const { boot } = require("./helpers");

process.env.LOG_SILENT = "1";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
let H;
const db = () => H.app.ctx.db, M = () => H.app.ctx.services.media, bus = () => H.app.ctx.bus;
const mk = async (handle) => {
  H.app.ctx.rl.w.clear();
  const c = new H.Client();
  const r = await c.req("POST", "/api/auth/register", { name: "عضو " + handle, handle, password: "secret123" });
  assert.equal(r.status, 200, r.error); c.id = r.user.id; return c;
};
const upload = async (c) => {
  const r = await fetch(H.base + "/api/media", { method: "POST", headers: { Cookie: c.cookie, "X-Requested-With": "mujtama", "Content-Type": "application/octet-stream", Origin: H.base }, body: PNG });
  const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j)); return j.media;
};
const get = (url) => fetch(H.base + url).then(async (r) => ({ status: r.status, len: (await r.arrayBuffer()).byteLength }));
/** record the order of: the 'deleted' status update resolving, every bus emit, every file unlink of `mid` */
function recorder(mid, { failUpdate = false, failUnlink = false } = {}) {
  const order = [], events = [], d = db(), b = bus();
  const run0 = d.run, emit0 = b.emit, unlink0 = fs.unlinkSync;
  d.run = async function (sql, params) {
    const del = /UPDATE media SET status='deleted'/.test(sql);
    if (del && failUpdate) { order.push("update-failed"); throw new Error("simulated database failure"); }
    const r = await run0.call(this, sql, params);
    if (del) order.push("update-done");
    return r;
  };
  b.emit = function (evt, payload) { if (evt === "MEDIA_DELETED") { order.push("emit"); events.push(payload); } return emit0.call(this, evt, payload); };
  fs.unlinkSync = function (file, ...rest) {
    if (String(file).includes(mid)) { order.push("unlink"); if (failUnlink) throw Object.assign(new Error("simulated storage failure"), { code: "EACCES" }); }
    return unlink0.call(fs, file, ...rest);
  };
  return { order, events, restore() { d.run = run0; b.emit = emit0; fs.unlinkSync = unlink0; } };
}

test.before(async () => { H = await boot(); });
test.after(async () => { await new Promise((r) => setTimeout(r, 500)); await H.app.close(); }); // let the post hooks of G5 settle

test("C1: erasure marks media deleted → MEDIA_DELETED (ids only) before any file → the next request is 404 though the file is still stored", async () => {
  const u = await mk("mdg_c1"), m = await upload(u);
  const first = await get(m.url); assert.equal(first.status, 200, "active item served"); assert.ok(first.len > 0);
  assert.equal((await get(m.url)).status, 200, "served again from the cached gate entry");
  const file = M().storage.path(m.url.replace(/^\/media\//, ""));
  assert.ok(fs.existsSync(file), "file on storage");

  const rec = recorder(m.id, { failUnlink: true }); // the file copy stays in storage
  try {
    await assert.rejects(M().eraseOwnerFiles(u.id), (e) => e.code === "media_erasure_incomplete");
  } finally { rec.restore(); }

  assert.equal((await db().get("SELECT status FROM media WHERE id=$1", [m.id])).status, "deleted");
  assert.deepEqual(rec.order.slice(0, 3), ["update-done", "emit", "unlink"], "event after the status update and before any file deletion: " + rec.order.join(","));
  assert.equal(rec.events.length, 1);
  assert.deepEqual(rec.events[0], { media: [m.id], reason: "account_erasure" }, "minimal payload: media ids + reason, no owner or personal data");
  assert.ok(fs.existsSync(file), "a copy of the file is still in storage");
  assert.equal((await get(m.url)).status, 404, "the next request cannot display it");
  assert.equal((await get(m.url)).status, 404, "nor any later one");
});

test("C1b: another node's cached entry is dropped by the MEDIA_DELETED event alone", async () => {
  const u = await mk("mdg_c1b"), m = await upload(u);
  assert.equal((await get(m.url)).status, 200); // cached as allowed
  await db().run("UPDATE media SET status='deleted' WHERE id=$1", [m.id]); // as written by another node
  bus().emit("MEDIA_DELETED", { media: [m.id], reason: "account_erasure" });
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
  assert.equal((await get(m.url)).status, 404);
});

test("C2: the status update fails → no event, cache untouched, no file deleted, still served", async () => {
  const u = await mk("mdg_c2"), m = await upload(u);
  assert.equal((await get(m.url)).status, 200);
  const rec = recorder(m.id, { failUpdate: true });
  try {
    await assert.rejects(M().eraseOwnerFiles(u.id), /simulated database failure/);
  } finally { rec.restore(); }
  assert.deepEqual(rec.order, ["update-failed"], "nothing after the failed update: " + rec.order.join(","));
  assert.equal(rec.events.length, 0, "no MEDIA_DELETED");
  assert.notEqual((await db().get("SELECT status FROM media WHERE id=$1", [m.id])).status, "deleted");
  assert.equal((await get(m.url)).status, 200, "still served");
  // the retry succeeds normally
  assert.deepEqual(await M().eraseOwnerFiles(u.id), { media: 1, files: 1, uploads: 0 });
  assert.equal((await get(m.url)).status, 404);
});

/* ---------------- goneGate: existence + status on every request (v2.212.1 pre-merge review) ---------------- */
const fileExists = (m) => fs.existsSync(M().storage.path(m.url.replace(/^\/media\//, "")));
const fetchRaw = (url, headers = {}, cookie = "") => fetch(H.base + url, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });

test("G1: an md_ file with NO media record (file present in storage) → 404, even right after a cached 'allowed'", async () => {
  const u = await mk("mdg_g1"), m = await upload(u);
  assert.equal((await get(m.url)).status, 200); // gate entry cached as allowed
  await db().run("DELETE FROM media WHERE id=$1", [m.id]);
  assert.ok(fileExists(m), "the file is still in storage");
  assert.equal((await get(m.url)).status, 404, "missing record → refused");
  const r = await fetchRaw(m.url, { Range: "bytes=0-9" }); assert.equal(r.status, 404, "Range too"); await r.arrayBuffer();
});

test("G2: 'deleted' and 'purged' records with the file still present → 404 (no event, cache warm)", async () => {
  for (const st of ["deleted", "purged"]) {
    const u = await mk("mdg_g2" + st), m = await upload(u);
    assert.equal((await get(m.url)).status, 200);
    await db().run("UPDATE media SET status=$1 WHERE id=$2", [st, m.id]); // written directly: no MEDIA_DELETED, the cached entry is still there
    assert.ok(fileExists(m));
    assert.equal((await get(m.url)).status, 404, st);
  }
});

test("G3: a healthy item keeps working unchanged (200, Range 206, HEAD, public cache headers)", async () => {
  const u = await mk("mdg_g3"), m = await upload(u);
  for (let i = 0; i < 3; i++) { const r = await fetchRaw(m.url); assert.equal(r.status, 200); assert.ok(Buffer.from(await r.arrayBuffer()).equals(PNG)); assert.match(r.headers.get("cache-control"), /public/); }
  const rr = await fetchRaw(m.url, { Range: "bytes=0-9" }); assert.equal(rr.status, 206); assert.ok(Buffer.from(await rr.arrayBuffer()).equals(PNG.subarray(0, 10)));
  const h = await fetch(H.base + m.url, { method: "HEAD" }); assert.equal(h.status, 200); await h.arrayBuffer();
});

test("G4: the status read fails (database error) → the file is NOT served", async () => {
  const u = await mk("mdg_g4"), m = await upload(u);
  assert.equal((await get(m.url)).status, 200); // cached as allowed: the failure must not fall back to it
  const d = db(), get0 = d.get;
  d.get = async function (sql, params) { if (/SELECT status FROM media WHERE id/.test(sql)) throw new Error("simulated database failure"); return get0.call(this, sql, params); };
  try {
    const r = await fetchRaw(m.url); const body = Buffer.from(await r.arrayBuffer());
    assert.ok(r.status >= 500, "fails closed: " + r.status); assert.ok(!body.equals(PNG), "no file bytes");
    assert.notEqual(r.headers.get("content-type"), "image/png");
  } finally { d.get = get0; }
  assert.equal((await get(m.url)).status, 200, "served again once the database answers");
});

test("G5: private-community rules unchanged — member / uploader 200, outsider / logged-out 404; deleted → 404 for everyone", async () => {
  const owner = await mk("mdg_g5o"), memb = await mk("mdg_g5m"), out = await mk("mdg_g5x");
  const pc = (await owner.req("POST", "/api/communities", { name: "نادي خاص للاختبار", type: "private" })).community.id;
  await db().run("INSERT INTO memberships(community,user_id,role,joined_at,status) VALUES($1,$2,'member',$3,'active')", [pc, memb.id, new Date().toISOString()]);
  const m = await upload(owner);
  const p = await owner.req("POST", "/api/posts", { text: "صورة للأعضاء", community: pc, images: [m.url] }); assert.equal(p.status, 200, p.error);
  const st = async (cookie) => { const r = await fetchRaw(m.url, {}, cookie); await r.arrayBuffer(); return r.status; };
  assert.equal(await st(memb.cookie), 200, "member"); assert.equal(await st(owner.cookie), 200, "uploader");
  assert.equal(await st(out.cookie), 404, "outsider"); assert.equal(await st(""), 404, "logged-out");
  await db().run("UPDATE media SET status='deleted' WHERE id=$1", [m.id]);
  assert.equal(await st(memb.cookie), 404, "member after delete"); assert.equal(await st(owner.cookie), 404, "uploader after delete");
});

test("G6: profile images (pf-) — live account served (GET/Range/HEAD); missing or deleted account → 404; database error → not served", async () => {
  const u = await mk("mdg_g6"), st = H.app.ctx.storage;
  const key = `pf-${u.id}-avatar-${"e".repeat(10)}-128.webp`, ghost = `pf-u_nosuchacct9-avatar-${"f".repeat(10)}-128.webp`;
  await st.put(key, PNG, "image/webp"); await st.put(ghost, PNG, "image/webp");
  const three = async (k) => { const out = []; for (const [m, h] of [["GET", {}], ["GET", { Range: "bytes=0-9" }], ["HEAD", {}]]) { const r = await fetch(H.base + "/media/" + k, { method: m, headers: h }); await r.arrayBuffer(); out.push(r.status); } return out; };
  assert.deepEqual(await three(key), [200, 206, 200]);
  assert.deepEqual(await three(ghost), [404, 404, 404], "account does not exist");
  const d = db(), get0 = d.get;
  d.get = async function (sql, params) { if (/SELECT status FROM users WHERE id/.test(sql)) throw new Error("simulated database failure"); return get0.call(this, sql, params); };
  try { const r = await fetch(H.base + "/media/" + key); const b = Buffer.from(await r.arrayBuffer()); assert.ok(r.status >= 500, "fails closed: " + r.status); assert.ok(!b.equals(PNG)); }
  finally { d.get = get0; }
  await d.run("UPDATE users SET status='deleted' WHERE id=$1", [u.id]); // no event at all
  assert.deepEqual(await three(key), [404, 404, 404], "deleted account → 404 at once");
});
