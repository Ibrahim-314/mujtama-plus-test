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
