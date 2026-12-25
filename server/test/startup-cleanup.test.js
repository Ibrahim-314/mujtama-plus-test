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
