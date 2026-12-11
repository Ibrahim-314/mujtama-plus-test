/* v2.188 — test helper for suites whose AI calls now run on the AI Core (BYOK): boot options with a throwaway vault key, and
 * linkStub(H, member, stub) which gives the member Plus (through the CURRENT membership engine) and a connection to a «stub»
 * provider plugged in through the registry (registerAdapter / registerProvider — the same pluggable path a real provider uses).
 * stub.chat(messages, o) → { text, model? }. No real key, no network. */
"use strict";
const crypto = require("node:crypto");
const coreOpts = (extra = {}) => ({ aiCoreOpts: { env: { AI_VAULT_KEY: crypto.randomBytes(32).toString("base64") }, legacyImport: false, ...extra } });
async function linkStub(H, user, stub, { plus = true } = {}) {
  const core = H.app.ctx.aiCore; await core.ready;
  H.__aiStub = stub;
  if (!core.registry.def("stub")) {
    core.registry.registerAdapter("stub", () => ({ name: "stub", models: async () => [{ id: "stub-1" }],
      chat: async (messages, o) => { const r = await H.__aiStub.chat(messages, o); return { text: r.text, model: r.model || "stub-1", usage: { in: 0, out: 0 } }; } }));
    await core.registry.registerProvider({ id: "stub", name: "Stub", auth: "api_key", adapter: "stub", defaultModel: "stub-1" });
  }
  if (plus) await H.app.ctx.services.ai.grant({ id: user.id }, { user: user.id, days: 30 });
  await core.connections.insert(user.id, "stub", "api_key", "stub-key-" + user.id);
}
module.exports = { coreOpts, linkStub };
