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
test.after(() => H.app.close());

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
