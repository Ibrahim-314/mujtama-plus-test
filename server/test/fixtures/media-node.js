/* An independent app PROCESS for test/media-gate-multinode-v2212-1.test.js: it opens the same test database (TEST_DATABASE_URL, or
 * the SQLite file MP_TEST_SQLITE) and the same storage directory as its sibling, optionally connects to a REAL nats-server (NATS_URL),
 * serves HTTP on a random port, and runs commands sent over IPC:
 *   { cmd: "info" }                    → { bus adapter, bus stats, MEDIA_DELETED events this process received }
 *   { cmd: "schema" }                  → PostgreSQL isolation proof: current_database(), current_schema(), tables, any resolving elsewhere
 *   { cmd: "erase", uid, failUnlink }  → media.eraseOwnerFiles(uid); failUnlink makes every md_ file unlink fail (the file stays)
 *   { cmd: "eraseUser", uid, keepPf }  → the real compliance.eraseUser(uid); keepPf: the pf- files are not listed, so a copy stays
 *   { cmd: "failUpdateOnce" }          → the next "UPDATE media SET status='deleted'" throws
 * Never used outside the tests; never pointed at anything but a throw-away test database. */
const fs = require("node:fs");
const { createApp } = require("../../server");
(async () => {
  const url = process.env.TEST_DATABASE_URL || (process.env.MP_TEST_SQLITE ? "sqlite:" + process.env.MP_TEST_SQLITE : null);
  if (!url) throw new Error("TEST_DATABASE_URL or MP_TEST_SQLITE required");
  process.env.LOG_SILENT = "1";
  const app = await createApp({ databaseUrl: url, storageDir: process.env.MP_TEST_STORAGE_DIR, fakeVideoMs: 200, seedDemo: false, ...(process.env.NATS_URL ? { natsUrl: process.env.NATS_URL } : {}) });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const ctx = app.ctx; let received = 0; const got = { MEDIA_DELETED: 0, USER_ANONYMISED: 0 };
  ctx.bus.on("MEDIA_DELETED", () => { received++; got.MEDIA_DELETED++; });
  ctx.bus.on("USER_ANONYMISED", () => { got.USER_ANONYMISED++; });
  process.on("message", async (m) => {
    try {
      if (m.cmd === "info") process.send({ ev: "info", bus: ctx.scale.adapters.bus, stats: ctx.bus.stats || null, received, got });
      else if (m.cmd === "rlClear") { ctx.rl.w.clear(); process.send({ ev: "rl" }); } // tests sign up many accounts from one IP
      else if (m.cmd === "schema") { // PostgreSQL isolation proof, from this process's own pool
        const cur = (await ctx.db.get("SELECT current_schema() AS s")).s, database = (await ctx.db.get("SELECT current_database() AS d")).d;
        const tabs = (await ctx.db.all("SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind='r'")).map((r) => r.t);
        const elsewhere = [];
        for (const t of tabs) { const r = await ctx.db.get("SELECT n.nspname AS s FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.oid=to_regclass($1)", [t]); if (!r || r.s !== cur) elsewhere.push(t); }
        process.send({ ev: "schema", database, current: cur, tables: tabs.length, elsewhere });
      }
      else if (m.cmd === "failUpdateOnce") {
        const d = ctx.db, run0 = d.run;
        d.run = async function (sql, params) { if (/UPDATE media SET status='deleted'/.test(sql)) { d.run = run0; throw new Error("simulated database failure"); } return run0.call(this, sql, params); };
        process.send({ ev: "armed" });
      } else if (m.cmd === "eraseUser") { // the REAL account erasure (compliance.eraseUser: files, anonymise, status 'deleted', USER_ANONYMISED)
        // keepPf: storage listing misses the pf- files (e.g. an eventually consistent bucket), so a copy stays in storage
        const st = ctx.storage, list0 = st.list;
        if (m.keepPf) st.list = async (prefix, ...rest) => (await list0.call(st, prefix, ...rest)).filter((f) => !String(f.key || f).startsWith("pf-"));
        try { await ctx.services.compliance.eraseUser(m.uid); const u = await ctx.db.get("SELECT status FROM users WHERE id=$1", [m.uid]); process.send({ ev: "erasedUser", ok: true, status: u && u.status }); }
        catch (e) { process.send({ ev: "erasedUser", ok: false, err: e.message }); }
        finally { st.list = list0; }
      } else if (m.cmd === "erase") {
        const unlink0 = fs.unlinkSync;
        if (m.failUnlink) fs.unlinkSync = (f, ...rest) => { if (/md_/.test(String(f))) throw Object.assign(new Error("simulated storage failure"), { code: "EACCES" }); return unlink0.call(fs, f, ...rest); };
        try { process.send({ ev: "erased", ok: true, r: await ctx.services.media.eraseOwnerFiles(m.uid) }); }
        catch (e) { process.send({ ev: "erased", ok: false, code: e.code || null, err: e.message }); }
        finally { fs.unlinkSync = unlink0; }
      }
    } catch (e) { process.send({ ev: "error", err: e.message }); }
  });
  process.send({ ev: "ready", port: app.server.address().port, bus: ctx.scale.adapters.bus });
})().catch((e) => { process.send?.({ ev: "error", err: e.message }); process.exit(1); });
