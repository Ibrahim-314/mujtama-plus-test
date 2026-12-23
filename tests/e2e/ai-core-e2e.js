/* v2.188 — e2e helper for suites whose AI now runs on the «Mujtama+ AI Core» (BYOK). Same idea as server/test/ai-core-stub.js:
 *   startStack({ ...coreOpts() })              boots with a throwaway vault key (no real key, no network)
 *   await linkStub(S, "handle", stub)          gives that member Plus through the CURRENT membership engine and a connection to a
 *                                              «stub» provider plugged in through the registry (registerAdapter / registerProvider)
 * stub.chat(messages, o) → { text, model? } — the last message is the user's prompt, as with the old freeProvider stubs. */
"use strict";
const crypto = require("node:crypto");
const coreOpts = (extra = {}) => ({ aiCoreOpts: { env: { AI_VAULT_KEY: crypto.randomBytes(32).toString("base64") }, legacyImport: false, ...extra } });
async function linkStub(S, handle, stub, { plus = true } = {}) {
  const ctx = S.app.ctx, core = ctx.aiCore; await core.ready;
  S.__aiStub = stub;
  if (!core.registry.def("stub")) {
    core.registry.registerAdapter("stub", () => ({ name: "stub", models: async () => [{ id: "stub-1" }],
      chat: async (messages, o) => { const r = await S.__aiStub.chat(messages, o); return { text: r.text, model: r.model || "stub-1", usage: { in: 0, out: 0 } }; } }));
    await core.registry.registerProvider({ id: "stub", name: "Stub", auth: "api_key", adapter: "stub", defaultModel: "stub-1" });
  }
  const u = await ctx.db.get("SELECT id FROM users WHERE LOWER(handle)=LOWER($1)", [handle]);
  if (!u) throw new Error("linkStub: no user " + handle);
  if (plus) await ctx.services.ai.grant({ id: u.id }, { user: u.id, days: 30 });
  await core.connections.insert(u.id, "stub", "api_key", "stub-key-" + u.id);
  return u.id;
}
module.exports = { coreOpts, linkStub };
