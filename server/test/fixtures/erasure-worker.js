/* A second, REAL process for test/erasure-final-v2212-1.test.js (PostgreSQL only): it opens the same test database and storage
 * directory as the test process and runs the real compliance.processDueDeletions with its own per-process worker id.
 * Commands arrive over IPC: { cmd: "run", leaseMs } · { cmd: "pauseDrain" } (hold the next erasure inside its first drain) ·
 * { cmd: "pauseDel", nth } (hold forever inside the nth storage delete — the test kills the process there) · { cmd: "release" }.
 * Never used outside the tests; never pointed at anything but TEST_DATABASE_URL. */
const { createApp } = require("../../server");
(async () => {
  if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL required");
  process.env.LOG_SILENT = "1";
  const app = await createApp({ databaseUrl: process.env.TEST_DATABASE_URL, storageDir: process.env.MP_TEST_STORAGE_DIR, fakeVideoMs: 200, seedDemo: false });
  const ctx = app.ctx;
  let release = null;
  process.on("message", async (m) => {
    try {
      if (m.cmd === "pauseDrain") {
        const g = ctx.erasureGuard, orig = g.drain;
        g.drain = async (uid) => { g.drain = orig; process.send({ ev: "paused" }); await new Promise((r) => { release = r; }); return orig(uid); };
        process.send({ ev: "armed" });
      } else if (m.cmd === "pauseDel") {
        const st = ctx.storage, orig = st.del; let n = 0;
        st.del = async (k) => { if (++n === m.nth) { process.send({ ev: "paused", key: k }); await new Promise(() => { }); } return orig.call(st, k); };
        process.send({ ev: "armed" });
      } else if (m.cmd === "release") { release?.(); process.send({ ev: "released" }); }
      else if (m.cmd === "run") {
        const r = await ctx.services.compliance.processDueDeletions(m.leaseMs ? { leaseMs: m.leaseMs } : {});
        process.send({ ev: "done", r });
      }
    } catch (e) { process.send({ ev: "error", err: e.message }); }
  });
  process.send({ ev: "ready", pid: process.pid });
})().catch((e) => { process.send?.({ ev: "error", err: e.message }); process.exit(1); });
