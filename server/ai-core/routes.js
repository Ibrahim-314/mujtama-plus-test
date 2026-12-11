/* AI Core — HTTP routes (v2.188). Member routes need a signed-in member (ctx.requireUser); AI use needs an active Plus.
 * No route ever returns a key, a ciphertext or a verifier — only the masked tail. Inputs are validated; errors are generic. */
"use strict";
const { E } = require("../lib/core");
module.exports = function routes(ctx, core) {
  const R = ctx.router, A = ctx.requireUser, rl = ctx.rl;
  const { connections: C, conversations: V, perms, registry, usage, vault, audit } = core;
  const hit = (k, uid) => { if (rl && !rl.hit(k, uid)) throw E.rate(); };
  const admin = (fn) => A(async (req, res) => { if (!perms.isAdmin(req.user)) throw E.forbid("للإدارة فقط"); return fn(req, res); });
  const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});

  R.get("/api/ai-core/state", A(async (req) => core.state(req.user)));
  R.get("/api/ai-core/providers", A(async () => {
    const list = await registry.providers();
    const out = []; for (const p of list) out.push({ ...registry.publicView(p), models: await registry.models(p.row.id) });
    return { providers: out };
  }));
  R.get("/api/ai-core/connections", A(async (req) => ({ connections: await C.list(req.user.id) })));
  R.post("/api/ai-core/connections", A(async (req) => { hit("ai_hub_link", req.user.id); return { connection: await C.createWithKey(req.user, body(req)) }; }));
  R.put("/api/ai-core/connections/:id", A(async (req) => ({ connection: await C.update(req.user, req.params.id, body(req)) })));
  R.put("/api/ai-core/connections/:id/key", A(async (req) => { hit("ai_hub_link", req.user.id); return { connection: await C.replaceKey(req.user, req.params.id, body(req)) }; }));
  R.del("/api/ai-core/connections/:id", A(async (req) => C.remove(req.user, req.params.id)));
  R.get("/api/ai-core/connections/:id/models", A(async (req) => C.models(req.user, req.params.id)));
  R.post("/api/ai-core/oauth/:provider/start", A(async (req) => { hit("ai_hub_link", req.user.id); return C.oauthStart(req.user, req.params.provider, req); }));
  R.get("/api/ai-core/oauth/:provider/callback", async (req, res) => {
    const pid = registry.def(req.params.provider)?.auth === "oauth_pkce" ? req.params.provider : "openrouter";
    const r = await C.oauthFinish(pid, req.query || {}).catch(() => ({ ok: false, code: "exchange" }));
    res.writeHead(302, { Location: "/#/aihub?" + (r.ok ? "linked=" + pid : "link_error=" + r.code), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    res.end(); return ctx.STREAM;
  });
  R.get("/api/ai-core/conversations", A(async (req) => ({ conversations: await V.list(req.user.id) })));
  R.post("/api/ai-core/conversations", A(async (req) => ({ conversation: await V.create(req.user, body(req)) })));
  R.get("/api/ai-core/conversations/:id", A(async (req) => ({ conversation: await V.get(req.user.id, req.params.id) })));
  R.del("/api/ai-core/conversations/:id", A(async (req) => V.remove(req.user, req.params.id)));
  R.post("/api/ai-core/conversations/:id/messages", A(async (req) => { hit("ai_hub", req.user.id); return V.send(req.user, req.params.id, body(req)); }));
  R.get("/api/ai-core/usage", A(async (req) => usage.summary(req.user.id, 30)));
  R.get("/api/ai-core/audit", A(async (req) => ({ items: await audit.forUser(req.user.id, 50) })));
  R.get("/api/ai-core/consumers", A(async () => ({ consumers: core.consumers.list() })));

  /* admin: provider switches + counts + vault status — never a key value, never a member's conversation */
  R.get("/api/admin/ai-core", admin(async (req) => {
    await audit.log("admin_view", { actor: req.user.id, subject: null, targetType: "admin", targetId: "ai-core" });
    const list = await registry.providers({ includeDisabled: true });
    const counts = await ctx.db.all("SELECT provider_id, COUNT(*) AS n FROM ai_provider_connections GROUP BY provider_id");
    return { vault: vault.status(), providers: list.map((p) => ({ id: p.row.id, name: p.def.name, auth: p.row.auth_type, enabled: !!Number(p.row.enabled), connections: Number(counts.find((c) => c.provider_id === p.row.id)?.n || 0) })),
      today: await usage.operatorTotals(core.now().slice(0, 10)), consumers: core.consumers.list() };
  }));
  R.put("/api/admin/ai-core/providers/:id", admin(async (req) => {
    const b = body(req); if (typeof b.enabled !== "boolean") throw E.bad();
    if (!registry.def(req.params.id)) throw E.nf();
    await registry.setEnabled(req.user, req.params.id, b.enabled);
    return { ok: true };
  }));
};
