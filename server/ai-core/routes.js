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
    const out = []; for (const p of list) out.push({ ...registry.publicView(p), models: (await registry.models(p.row.id)).filter((m) => m.status === "verified") }); // v2.189.1: unverified / retired seeds stay in the DB, not in the list
    return { providers: out };
  }));
  R.get("/api/ai-core/connections", A(async (req) => ({ connections: await C.list(req.user.id) })));
  R.post("/api/ai-core/connections", A(async (req) => { hit("ai_hub_link", req.user.id); return { connection: await C.createWithKey(req.user, body(req)) }; }));
  R.put("/api/ai-core/connections/:id", A(async (req) => ({ connection: await C.update(req.user, req.params.id, body(req)) })));
  R.put("/api/ai-core/connections/:id/key", A(async (req) => { hit("ai_hub_link", req.user.id); return { connection: await C.replaceKey(req.user, req.params.id, body(req)) }; }));
  R.del("/api/ai-core/connections/:id", A(async (req) => C.remove(req.user, req.params.id)));
  R.get("/api/ai-core/connections/:id/models", A(async (req) => {
    const refresh = String(req.query?.refresh || "") === "1"; if (refresh) hit("ai_core_models", req.user.id);
    return C.models(req.user, req.params.id, { refresh });
  }));
  // v2.189 phase 2: one connection's details, its test (free checks; a live tiny request only with consent), its test history
  R.get("/api/ai-core/connections/:id", A(async (req) => ({ connection: await C.view(await perms.ownConnection(req.user.id, req.params.id)) })));
  R.post("/api/ai-core/connections/:id/test", A(async (req) => { hit("ai_core_test", req.user.id); return { result: await C.test(req.user, req.params.id, body(req)) }; }));
  R.get("/api/ai-core/connections/:id/checks", A(async (req) => {
    await perms.ownConnection(req.user.id, req.params.id);
    return { checks: await ctx.db.all("SELECT stage, ok, code, latency_ms, model_key, live, created_at FROM ai_connection_checks WHERE connection_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 30", [req.params.id, req.user.id]) };
  }));
  R.get("/api/ai-core/defaults", A(async (req) => ({ defaults: await core.defaults(req.user) })));
  R.put("/api/ai-core/defaults", A(async (req) => ({ defaults: await core.setDefaults(req.user, body(req)) })));
  R.post("/api/ai-core/oauth/:provider/start", A(async (req) => { hit("ai_hub_link", req.user.id); const b = body(req); return C.oauthStart(req.user, req.params.provider, req, { connectionId: typeof b.connectionId === "string" ? b.connectionId : null }); }));
  R.get("/api/ai-core/oauth/:provider/callback", async (req, res) => {
    const pid = registry.def(req.params.provider)?.auth === "oauth_pkce" ? req.params.provider : "openrouter";
    const r = await C.oauthFinish(pid, req.query || {}).catch(() => ({ ok: false, code: "exchange" }));
    res.writeHead(302, { Location: "/#/aihub?" + (r.ok ? "linked=" + pid : "link_error=" + r.code), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    res.end(); return ctx.STREAM;
  });
  R.get("/api/ai-core/conversations", A(async (req) => ({ conversations: await V.list(req.user.id) })));
  R.post("/api/ai-core/conversations", A(async (req) => ({ conversation: await V.create(req.user, body(req)) })));
  R.get("/api/ai-core/conversations/:id", A(async (req) => ({ conversation: await V.get(req.user.id, req.params.id) })));
  R.put("/api/ai-core/conversations/:id", A(async (req) => ({ conversation: await V.update(req.user, req.params.id, body(req)) })));
  R.del("/api/ai-core/conversations/:id", A(async (req) => V.remove(req.user, req.params.id)));
  R.post("/api/ai-core/conversations/:id/messages", A(async (req) => { hit("ai_hub", req.user.id); return V.send(req.user, req.params.id, body(req)); }));
  R.get("/api/ai-core/usage", A(async (req) => usage.summary(req.user.id, 30)));
  R.get("/api/ai-core/audit", A(async (req) => ({ items: await audit.forUser(req.user.id, 50) })));
  R.get("/api/ai-core/consumers", A(async () => ({ consumers: core.consumers.list() })));

  /* admin: provider switches + counts + vault status — never a key value, never a member's conversation */
  R.get("/api/admin/ai-core", admin(async (req) => {
    await audit.log("admin_view", { actor: req.user.id, subject: null, targetType: "admin", targetId: "ai-core" });
    const db = ctx.db, list = await registry.providers({ includeDisabled: true });
    const since = new Date(Date.parse(core.now()) - 7 * 864e5).toISOString(), sinceDay = since.slice(0, 10);
    // aggregates only: counts per provider / status / error code — never a member id, a key, a prompt or a reply
    const counts = await db.all("SELECT provider_id, status, COUNT(*) AS n FROM ai_provider_connections GROUP BY provider_id, status");
    const checks = await db.all("SELECT provider_id, ok, code, COUNT(*) AS n, AVG(latency_ms) AS ms FROM ai_connection_checks WHERE created_at >= $1 GROUP BY provider_id, ok, code", [since]);
    const errs = await db.all("SELECT provider_id, error_code, COUNT(*) AS n FROM ai_usage_records WHERE day >= $1 AND status='error' GROUP BY provider_id, error_code", [sinceDay]);
    const reqs = await db.all("SELECT provider_id, SUM(requests) AS n, COUNT(DISTINCT user_id) AS u FROM ai_usage_records WHERE day >= $1 GROUP BY provider_id", [sinceDay]);
    const num = (v) => Number(v) || 0;
    return { vault: vault.status(), providers: list.map((p) => {
      const id = p.row.id, mine = counts.filter((c) => c.provider_id === id), byStatus = {};
      for (const c of mine) byStatus[c.status] = num(c.n);
      const ch = checks.filter((c) => c.provider_id === id), er = errs.filter((c) => c.provider_id === id), rq = reqs.find((c) => c.provider_id === id);
      return { id, name: p.def.name, auth: p.row.auth_type, enabled: !!Number(p.row.enabled), adapter: p.def.adapter || "openai_compatible",
        integration: { status: p.def.unsupported ? "unsupported" : "mock_tested", realTested: !!p.def.realTested, verifiedAt: p.def.verifiedAt || null, docs: (p.def.docs || []).length },
        connections: mine.reduce((a, c) => a + num(c.n), 0), byStatus,
        checks7d: { ok: ch.filter((c) => Number(c.ok)).reduce((a, c) => a + num(c.n), 0), fail: ch.filter((c) => !Number(c.ok)).reduce((a, c) => a + num(c.n), 0),
          avgMs: (() => { const ok = ch.filter((c) => c.ms != null); return ok.length ? Math.round(ok.reduce((a, c) => a + Number(c.ms) * num(c.n), 0) / Math.max(1, ok.reduce((a, c) => a + num(c.n), 0))) : null; })(),
          codes: Object.fromEntries(ch.filter((c) => c.code).map((c) => [c.code, num(c.n)])) },
        errors7d: Object.fromEntries(er.map((c) => [c.error_code || "unknown", num(c.n)])), requests7d: num(rq?.n), members7d: num(rq?.u) };
    }), today: await usage.operatorTotals(core.now().slice(0, 10)), consumers: core.consumers.list(),
    note: "لا مفاتيح ولا محادثات ولا هويات أعضاء هنا — أرقام مجمّعة فقط. لا يغيّر هذا اللوح اشتراكات الأعضاء ولا أسعار Plus Pro." };
  }));
  R.put("/api/admin/ai-core/providers/:id", admin(async (req) => {
    const b = body(req); if (typeof b.enabled !== "boolean") throw E.bad();
    if (!registry.def(req.params.id)) throw E.nf();
    await registry.setEnabled(req.user, req.params.id, b.enabled);
    return { ok: true };
  }));
};
