/* REPO-012: child process for startup-cleanup.test.js. Boots createApp with a fault injected after the database,
 * the scheduler and the service timers exist, then reports which resources are still open. It never calls
 * process.exit: the parent checks that the event loop drains on its own (nothing left keeping the process alive).
 * usage: node startup-failure-child.js <scenario> <natsPort> <redisPort>   (DBURL env: database, default SQLite file) */
"use strict";
const Module = require("node:module"), path = require("node:path"), net = require("node:net"), os = require("node:os"), fs = require("node:fs");
const [scenario, NATS_PORT, REDIS_PORT] = process.argv.slice(2);
const SRV = path.join(__dirname, "..", "..");
const F = (p) => path.join(SRV, p);
const R = { scenario, sockets: [], intervals: new Map(), db: { opened: 0, closed: 0 } };

/* instrumentation only: count sockets, intervals and database connections; behaviour is unchanged */
const origConnect = net.connect;
net.connect = net.createConnection = function (...a) {
  const s = origConnect.apply(this, a), port = +((a[0] && a[0].port) || a[0]);
  R.sockets.push({ kind: port === +NATS_PORT ? "nats" : port === +REDIS_PORT ? "redis" : "other", s });
  return s;
};
const oSI = global.setInterval, oCI = global.clearInterval;
global.setInterval = function (fn, ms, ...rest) {
  const t = oSI(fn, ms, ...rest);
  R.intervals.set(t, { scheduler: /lib[\\/]scheduler\.js/.test(new Error().stack || ""), cleared: false, t });
  return t;
};
global.clearInterval = function (t) { const r = R.intervals.get(t); if (r) r.cleared = true; return oCI(t); };

const inject = {};
const oLoad = Module._load;
Module._load = function (request, parent, isMain) {
  const real = oLoad.apply(this, arguments);
  let file; try { file = Module._resolveFilename(request, parent, isMain); } catch { return real; }
  return inject[file] ? inject[file](real) : real;
};
let dbCloseThrows = false;
inject[F("lib/db.js")] = (real) => ({ ...real, connect: async (...a) => {
  const db = await real.connect(...a); R.db.opened++;
  const close = db.close.bind(db);
  db.close = async () => { await close(); R.db.closed++; if (dbCloseThrows) throw new Error("cleanup failure: db.close"); };
  return db;
} });

const STARTUP_ERROR = new Error("INJECTED: startup failure after the service timers were registered");
let failuresLeft = 1;
// services/demo-messages loads after media, contracts, proreviews and pricing registered their scheduler jobs
inject[F("services/demo-messages.js")] = (real) => (...a) => { if (failuresLeft > 0) { failuresLeft--; throw STARTUP_ERROR; } return real(...a); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "repo012-child-"));
const dbUrl = (n) => process.env.DBURL || "sqlite:" + path.join(tmp, `db${n}.sqlite`);
const ov = (n) => ({ databaseUrl: dbUrl(n), storageDir: path.join(tmp, "st" + n), seedDemo: false, fakeVideoMs: 200,
  natsUrl: `nats://127.0.0.1:${NATS_PORT}`, redisUrl: `redis://127.0.0.1:${REDIS_PORT}` });
let retry = false;
switch (scenario) {
  case "fail": break;
  case "fail-cleanup-throws": dbCloseThrows = true; break;
  case "fail-then-retry": retry = true; break;
  case "nats-ok-redis-fails":
    // NATS connects and flushes; then the Redis cache subscription fails inside createScale
    failuresLeft = 0;
    inject[F("lib/redis-lite.js")] = (real) => ({ ...real, createRedis: (...a) => { const r = real.createRedis(...a); r.subscribe = async () => { throw STARTUP_ERROR; }; return r; } });
    break;
  default: console.error("unknown scenario " + scenario); process.exitCode = 2; return;
}

function snapshot() {
  const by = (k) => R.sockets.filter((x) => x.kind === k);
  const iv = [...R.intervals.values()], live = iv.filter((i) => !i.cleared);
  return {
    db: { opened: R.db.opened, closed: R.db.closed },
    nats: { created: by("nats").length, open: by("nats").filter((x) => !x.s.destroyed).length },
    redis: { created: by("redis").length, open: by("redis").filter((x) => !x.s.destroyed).length },
    other: { open: by("other").filter((x) => !x.s.destroyed).length },
    intervals: { created: iv.length, schedulerCreated: iv.filter((i) => i.scheduler).length, live: live.length,
      liveRef: live.filter((i) => i.t.hasRef()).length, schedulerUnrefCreated: iv.filter((i) => i.scheduler && !i.t.hasRef()).length },
    activeResources: process.getActiveResourcesInfo().filter((k) => k !== "FSReqCallback")
  };
}

(async () => {
  const { createApp } = require(F("server.js"));
  try { await createApp(ov(1)); R.first = { rejected: false }; }
  catch (e) { R.first = { rejected: true, sameError: e === STARTUP_ERROR, message: String(e && e.message) }; }
  await new Promise((r) => setTimeout(r, 200));
  R.afterFailure = snapshot();
  if (retry) {
    try {
      const app = await createApp(ov(2));
      R.retry = { started: true, dbOpenWhileRunning: R.db.opened - R.db.closed };
      await app.close();
      R.retry.closed = true;
    } catch (e) { R.retry = { started: false, message: String(e && e.message) }; }
    await new Promise((r) => setTimeout(r, 200));
    R.afterRetry = snapshot();
  }
  const { sockets: _sockets, intervals: _intervals, ...out } = R;
  if (process.send) {
    // under the test: report over IPC, wait for the parent to read its server-side counts, then release the channel
    process.once("message", () => process.disconnect());
    process.send({ type: "result", result: out });
  } else process.stdout.write("RESULT " + JSON.stringify(out) + "\n");
})();
