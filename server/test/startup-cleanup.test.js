/* REPO-012 regression coverage: partially initialized scale clients and idempotent app shutdown. */
const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { boot } = require("./helpers");
const Scale = require("../lib/scale");

const quiet = { warn() {}, error() {}, info() {} };

function withModuleMocks(mocks, fn) {
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (parent?.filename?.endsWith("/server/lib/scale.js") && Object.hasOwn(mocks, request)) return mocks[request];
    return original.call(this, request, parent, isMain);
  };
  return Promise.resolve().then(fn).finally(() => { Module._load = original; });
}

test("createScale closes a NATS client when readiness throws", async () => {
  let closes = 0;
  await withModuleMocks({
    "./nats-lite": { createNats: () => ({ url: "nats://fake", waitReady: async () => { throw new Error("nats-ready-failed"); }, close: async () => { closes++; } }) }
  }, async () => {
    await assert.rejects(Scale.createScale({ env: { NATS_URL: "nats://fake" }, log: quiet }), /nats-ready-failed/);
  });
  assert.equal(closes, 1);
});

test("createScale closes a Redis client when cache subscription fails", async () => {
  let closes = 0;
  await withModuleMocks({
    "./redis-lite": { createRedis: () => ({
      url: "redis://fake",
      waitReady: async () => true,
      subscribe: async () => { throw new Error("redis-subscribe-failed"); },
      close: async () => { closes++; }
    }) }
  }, async () => {
    await assert.rejects(Scale.createScale({ env: { REDIS_URL: "redis://fake" }, log: quiet }), /redis-subscribe-failed/);
  });
  assert.equal(closes, 1);
});

test("app close is safe when called concurrently and again after completion", async () => {
  const h = await boot();
  await Promise.all([h.app.close(), h.app.close()]);
  await h.app.close();
});

test("scheduler.stop clears all service-owned intervals", () => {
  const { createScheduler } = require("../lib/scheduler");
  const originalSetInterval = global.setInterval;
  const originalClearInterval = global.clearInterval;
  const created = [];
  const cleared = [];
  const unrefed = [];
  try {
    global.setInterval = (fn, ms) => { const timer = { fn, ms, unref() { unrefed.push(this); } }; created.push(timer); return timer; };
    global.clearInterval = (timer) => { cleared.push(timer); };
    const scheduler = createScheduler({ run: async () => ({ changes: 0 }) }, { log: quiet });
    scheduler.every("media.upload-sweep", 30 * 60e3, async () => {}, { unref: true });
    scheduler.every("contracts.sweep", 3600e3, async () => {}, { unref: true });
    scheduler.every("proreviews.sweep", 3600e3, async () => {}, { unref: true });
    scheduler.every("pricing.sync", 60e3, async () => {}, { unref: true });
    assert.equal(created.length, 4);
    assert.deepEqual(unrefed, created);
    scheduler.stop();
    assert.deepEqual(cleared, created);
  } finally {
    global.setInterval = originalSetInterval;
    global.clearInterval = originalClearInterval;
  }
});

/* REPO-012 round 3: applyRole keeps unref; per-instance jobs run on every instance; leased sweeps run once. */
function captureIntervals(fn) {
  const oSI = global.setInterval, created = [];
  global.setInterval = (cb, ms, ...rest) => { const t = oSI(cb, ms, ...rest); created.push({ ms, t, cb }); return t; };
  try { return { out: fn(), created }; } finally { global.setInterval = oSI; }
}
const SERVICE_JOBS = [
  ["media.upload-sweep", 30 * 60e3, { unref: true, local: true }],
  ["pricing.sync", 60e3, { unref: true, local: true }],
  ["contracts.sweep", 3600e3, { unref: true, anyRole: true }],
  ["proreviews.sweep", 3600e3, { unref: true, anyRole: true }]
];

for (const role of ["web", "worker-notify", "worker-media", "all"]) {
  test(`applyRole ROLE=${role}: service jobs stay registered and unref; role-owned jobs keep their gating`, () => {
    const { createScheduler } = require("../lib/scheduler");
    const ctx = { scale: { role }, queue: { on() {} }, scheduler: createScheduler({ run: async () => ({ changes: 0 }) }, { log: quiet }) };
    Scale.applyRole(ctx);
    const { created } = captureIntervals(() => {
      for (const [name, ms, opts] of SERVICE_JOBS) ctx.scheduler.every(name, ms, async () => {}, opts);
      ctx.scheduler.every("weeklyDigest", 3600e3, async () => {});
    });
    try {
      const svc = created.slice(0, 4);
      assert.deepEqual(svc.map(c => c.ms), SERVICE_JOBS.map(j => j[1]), "all four service timers registered on every role");
      assert.ok(svc.every(c => !c.t.hasRef()), "service timers stay unref");
      const digestOn = created.length === 5;
      assert.equal(digestOn, role === "all" || role === "worker-notify", "weeklyDigest gating unchanged");
      if (digestOn) assert.equal(created[4].t.hasRef(), true, "jobs registered without unref stay ref");
    } finally { ctx.scheduler.stop(); ctx.scheduler.stop(); }
  });
}

test("two instances on one database: local jobs run on both, leased sweeps on one; stop() twice is safe", async () => {
  const h = await boot();
  const { createScheduler } = require("../lib/scheduler");
  const A = createScheduler(h.app.ctx.db, { log: quiet }), B = createScheduler(h.app.ctx.db, { log: quiet });
  const runs = { A: {}, B: {} };
  const job = (who, name) => async () => { runs[who][name] = (runs[who][name] || 0) + 1; };
  try {
    for (const [who, s] of [["A", A], ["B", B]]) {
      s.every("pricing.sync", 25, job(who, "pricing.sync"), { unref: true, local: true });
      s.every("media.upload-sweep", 25, job(who, "media.upload-sweep"), { unref: true, local: true });
      s.every("contracts.sweep", 25, job(who, "contracts.sweep"), { unref: true, anyRole: true });
      s.every("proreviews.sweep", 25, job(who, "proreviews.sweep"), { unref: true, anyRole: true });
    }
    await new Promise(r => setTimeout(r, 400));
    for (const name of ["pricing.sync", "media.upload-sweep"]) {
      assert.ok(runs.A[name] > 0 && runs.B[name] > 0, `${name} ran on both instances: ${JSON.stringify(runs)}`);
      assert.equal(A.state[name].local, true); assert.equal(B.state[name].local, true);
    }
    for (const name of ["contracts.sweep", "proreviews.sweep"]) {
      const a = runs.A[name] || 0, b = runs.B[name] || 0;
      assert.ok(a + b > 0, `${name} ran`);
      assert.ok(a === 0 || b === 0, `${name} ran on one instance only (lease): A=${a} B=${b}`);
    }
  } finally {
    A.stop(); A.stop(); B.stop(); B.stop();
  }
  await new Promise(r => setTimeout(r, 300)); // a tick already in flight at stop() may still finish (lease query pending)
  const settled = JSON.stringify(runs);
  await new Promise(r => setTimeout(r, 200));
  const later = JSON.stringify(runs);
  await Promise.all([h.app.close(), h.app.close()]);
  await h.app.close();
  assert.equal(later, settled, "no new ticks after stop()");
});

test("two apps sharing one SQLite file: pricing.sync and media sweep run on both; no timers left after close", async () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "repo012-"));
  const databaseUrl = "sqlite:" + path.join(dir, "shared.sqlite");
  const prevEnv = process.env.PRICING_SYNC_INTERVAL_MS; process.env.PRICING_SYNC_INTERVAL_MS = "40";
  const schedMod = require("../lib/scheduler"), realCreate = schedMod.createScheduler;
  schedMod.createScheduler = (...args) => { // media sweep period shortened for this test only
    const s = realCreate(...args), every = s.every;
    s.every = function (name, ms, fn, opts) { return every.call(this, name, name === "media.upload-sweep" ? 40 : ms, fn, opts); };
    return s;
  };
  const oSI = global.setInterval, oCI = global.clearInterval, live = new Set();
  global.setInterval = (cb, ms, ...rest) => { const t = oSI(cb, ms, ...rest); live.add(t); return t; };
  global.clearInterval = (t) => { live.delete(t); return oCI(t); };
  let a, b;
  try {
    a = await boot({ databaseUrl, storageDir: path.join(dir, "a") });
    b = await boot({ databaseUrl, storageDir: path.join(dir, "b") });
    await new Promise(r => setTimeout(r, 300));
    for (const h of [a, b]) {
      assert.equal(h.app.ctx.scheduler.state["pricing.sync"]?.ok, true, "pricing.sync ran on this instance");
      assert.equal(h.app.ctx.scheduler.state["media.upload-sweep"]?.ok, true, "media sweep ran on this instance");
    }
  } finally {
    global.setInterval = oSI; schedMod.createScheduler = realCreate;
    if (prevEnv === undefined) delete process.env.PRICING_SYNC_INTERVAL_MS; else process.env.PRICING_SYNC_INTERVAL_MS = prevEnv;
    if (a) await Promise.all([a.app.close(), a.app.close()]);
    if (b) { await b.app.close(); await b.app.close(); }
    global.clearInterval = oCI;
  }
  assert.equal(live.size, 0, `intervals left after close: ${live.size}`);
});

/* REPO-012 round 4: createApp fails after the database, the scheduler and the service timers exist. Each scenario runs in
 * its own process against local fake NATS/Redis servers. Proof of cleanup: the child's own counts (db.close, cleared
 * intervals, destroyed sockets), the servers' count of connections still open, and the child exiting by itself. */
function fakeNatsServer() {
  const open = new Set();
  const srv = require("node:net").createServer((c) => {
    open.add(c); c.on("close", () => open.delete(c)); c.on("error", () => {});
    c.write('INFO {"server_id":"fake","version":"2.10.0","max_payload":1048576}\r\n');
    let buf = "";
    c.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\r\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); if (l === "PING") c.write("PONG\r\n"); } });
  });
  return { srv, open };
}
function fakeRedisServer() {
  const open = new Set();
  const srv = require("node:net").createServer((c) => {
    open.add(c); c.on("close", () => open.delete(c)); c.on("error", () => {});
    let buf = Buffer.alloc(0);
    c.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const s = buf.toString("latin1"); if (s[0] !== "*") { buf = Buffer.alloc(0); return; }
        const n = +s.slice(1, s.indexOf("\r\n")); let p = s.indexOf("\r\n") + 2; const args = []; let ok = true;
        for (let k = 0; k < n; k++) { const e = s.indexOf("\r\n", p); if (e < 0) { ok = false; break; } const len = +s.slice(p + 1, e); if (s.length < e + 2 + len + 2) { ok = false; break; } args.push(s.slice(e + 2, e + 2 + len)); p = e + 2 + len + 2; }
        if (!ok) return; buf = buf.subarray(p);
        const cmd = String(args[0]).toUpperCase();
        if (cmd === "SUBSCRIBE") for (const ch of args.slice(1)) c.write(`*3\r\n$9\r\nsubscribe\r\n$${Buffer.byteLength(ch)}\r\n${ch}\r\n:1\r\n`);
        else if (cmd === "GET") c.write("$-1\r\n");
        else if (["PUBLISH", "DEL", "INCR", "PEXPIRE"].includes(cmd)) c.write(":1\r\n");
        else if (cmd === "EVAL" || cmd === "EVALSHA") c.write("*2\r\n:1\r\n:1000\r\n");
        else c.write("+OK\r\n");
      }
    });
  });
  return { srv, open };
}
const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));

async function runStartupChild(scenario) {
  const nats = fakeNatsServer(), redis = fakeRedisServer();
  const natsPort = await listen(nats.srv), redisPort = await listen(redis.srv);
  const path = require("node:path"), { spawn } = require("node:child_process");
  const env = { ...process.env, LOG_LEVEL: "silent" };
  delete env.NODE_TEST_CONTEXT; // let contracts/proreviews register their sweeps, as in production
  if (process.env.TEST_DATABASE_URL) env.DBURL = process.env.TEST_DATABASE_URL;
  try {
    return await new Promise((resolve, reject) => {
      // the child reports over IPC and waits for our reply before letting go of the channel, so the server-side counts
      // below are read while it is certainly still running, whatever order stdout and the exit event arrive in
      const ch = spawn(process.execPath, [path.join(__dirname, "fixtures", "startup-failure-child.js"), scenario, String(natsPort), String(redisPort)], { env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
      let err = "", result = null, killedAfterReport = false, killTimer = null;
      const overall = setTimeout(() => ch.kill("SIGKILL"), 60e3);
      ch.on("message", (m) => {
        if (result || !m || m.type !== "result") return;
        result = m.result;
        // connections the fake servers still hold after the child reported, while it waits on this reply
        result.serverSide = { natsOpen: nats.open.size, redisOpen: redis.open.size, childAlive: ch.exitCode === null && ch.signalCode === null };
        ch.send({ type: "ack" });
        // after the ack the child must drain and exit by itself; this only guards against a hang
        killTimer = setTimeout(() => { killedAfterReport = true; ch.kill("SIGKILL"); }, 5000);
      });
      ch.stdout.resume();
      ch.stderr.on("data", (d) => (err += d));
      ch.on("close", (code, signal) => {
        clearTimeout(overall); clearTimeout(killTimer);
        if (!result) return reject(new Error(`child gave no result (code ${code}, signal ${signal}): ${err.slice(-600)}`));
        result.exit = { code, signal, byItself: !signal && !killedAfterReport };
        resolve(result);
      });
    });
  } finally {
    for (const s of [...nats.open, ...redis.open]) s.destroy();
    nats.srv.close(); redis.srv.close();
  }
}

function assertNothingLeft(snap, label) {
  assert.equal(snap.db.closed, snap.db.opened, `${label}: every database connection closed ${JSON.stringify(snap.db)}`);
  assert.equal(snap.intervals.live, 0, `${label}: every interval cleared (ref and unref) ${JSON.stringify(snap.intervals)}`);
  assert.equal(snap.nats.open, 0, `${label}: NATS sockets closed ${JSON.stringify(snap.nats)}`);
  assert.equal(snap.redis.open, 0, `${label}: Redis sockets closed ${JSON.stringify(snap.redis)}`);
  assert.equal(snap.other.open, 0, `${label}: no other sockets left`);
  assert.deepEqual(snap.activeResources.filter((k) => /TCP|Timeout|Immediate/.test(k)), [], `${label}: no live handles ${JSON.stringify(snap.activeResources)}`);
}
function assertExitedByItself(r) {
  assert.deepEqual(r.exit, { code: 0, signal: null, byItself: true }, "child process exited by itself (nothing kept it alive)");
  assert.deepEqual(r.serverSide, { natsOpen: 0, redisOpen: 0, childAlive: true }, "fake servers hold no connection from the child while it is still running");
}

test("createApp fails after db, scheduler and service timers exist: db, timers, NATS and Redis are closed and the process exits", async () => {
  const r = await runStartupChild("fail");
  assert.deepEqual(r.first, { rejected: true, sameError: true, message: "INJECTED: startup failure after the service timers were registered" });
  const s = r.afterFailure;
  assert.equal(s.db.opened, 1);
  assert.ok(s.intervals.schedulerCreated >= 4, `scheduler timers were registered before the failure: ${JSON.stringify(s.intervals)}`);
  assert.ok(s.intervals.schedulerUnrefCreated >= 4, `service sweeps (media, contracts, proreviews, pricing.sync) were registered: ${JSON.stringify(s.intervals)}`);
  assert.equal(s.nats.created >= 1 && s.redis.created >= 1, true, `NATS and Redis connections were made: ${JSON.stringify([s.nats, s.redis])}`);
  assertNothingLeft(s, "after failure");
  assertExitedByItself(r);
});

test("a cleanup step that throws does not replace the original startup error; the other resources still close", async () => {
  const r = await runStartupChild("fail-cleanup-throws");
  assert.deepEqual(r.first, { rejected: true, sameError: true, message: "INJECTED: startup failure after the service timers were registered" });
  assertNothingLeft(r.afterFailure, "after failure with a throwing db.close");
  assertExitedByItself(r);
});

test("createApp retried in the same process after a failed start: second start works and nothing leaks from either", async () => {
  const r = await runStartupChild("fail-then-retry");
  assert.equal(r.first.rejected, true); assert.equal(r.first.sameError, true);
  assertNothingLeft(r.afterFailure, "after the failed first attempt");
  assert.deepEqual(r.retry, { started: true, dbOpenWhileRunning: 1, closed: true }, "retry starts with only its own database open, then closes");
  assert.equal(r.afterRetry.db.opened, 2);
  assert.ok(r.afterRetry.nats.created > r.afterFailure.nats.created && r.afterRetry.redis.created > r.afterFailure.redis.created, "retry made its own NATS and Redis connections");
  assertNothingLeft(r.afterRetry, "after retry and close");
  assertExitedByItself(r);
});

test("NATS ready, then the Redis subscription fails during createApp: both connections and the database are closed", async () => {
  const r = await runStartupChild("nats-ok-redis-fails");
  assert.deepEqual(r.first, { rejected: true, sameError: true, message: "INJECTED: startup failure after the service timers were registered" });
  const s = r.afterFailure;
  assert.ok(s.nats.created >= 1 && s.redis.created >= 1, `both clients connected: ${JSON.stringify([s.nats, s.redis])}`);
  assertNothingLeft(s, "after Redis failure");
  assertExitedByItself(r);
});
