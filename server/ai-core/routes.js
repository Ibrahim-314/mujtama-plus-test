/* AI Core — HTTP routes (v2.188). Member routes need a signed-in member (ctx.requireUser); AI use needs an active Plus.
 * No route ever returns a key, a ciphertext or a verifier — only the masked tail. Inputs are validated; errors are generic. */
"use strict";
const { E } = require("../lib/core");
const { SEC_HEADERS } = require("../lib/http");
module.exports = function routes(ctx, core) {
  const R = ctx.router, A = ctx.requireUser, rl = ctx.rl;
  const { connections: C, conversations: V, perms, registry, usage, vault, audit, streams: STR, capabilities: CAP, attachments: ATT } = core;
  /* v2.190: an SSE writer over this response. Headers are written lazily on the first event, so a refusal thrown before it (401, 402,
   * 409…) still answers as plain JSON. Comments every 15 s keep proxies from closing an idle stream. No key ever goes through here. */
  function sseSink(req, res) {
    let started = false, closed = false; const closers = [];
    const head = () => { if (started) return; started = true; res.writeHead(200, { ...SEC_HEADERS, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no", Connection: "keep-alive" }); res.write(": ok\n\n"); };
    const ping = setInterval(() => { if (started && !closed) res.write(": ping\n\n"); }, 15e3);
    const shut = () => { if (closed) return; closed = true; clearInterval(ping); for (const f of closers.splice(0)) { try { f(); } catch { /* ok */ } } };
    res.on("close", shut);
    return { write(ev, data) { if (closed) return; head(); res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); }, end() { if (closed) return; head(); clearInterval(ping); res.end(); shut(); },
      onClose(fn) { if (closed) fn(); else closers.push(fn); }, get started() { return started; } };
  }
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
  R.post("/api/ai-core/oauth/:provider/start", A(async (req) => { hit("ai_hub_link", req.user.id); const b = body(req); return C.oauthStart(req.user, req.params.provider, req, { connectionId: typeof b.connectionId === "string" ? b.connectionId : null, external: b.external === true }); }));
  R.get("/api/ai-core/oauth/:provider/callback", async (req, res) => {
    const pid = registry.def(req.params.provider)?.auth === "oauth_pkce" ? req.params.provider : "openrouter";
    const r = await C.oauthFinish(pid, req.query || {}).catch(() => ({ ok: false, code: "exchange" }));
    if (String((req.query || {}).state || "").startsWith("ext.")) { // opened in the system browser: show the outcome there, the member returns to Pi Browser
      const ok = r.ok, h = ok ? ["تم الربط ✓", "Linked ✓"] : ["تعذّر إكمال الربط", "Couldn't finish linking"],
        m = ok ? ["ارجع الآن إلى مجتمع بلس في متصفح Pi، وستجد الاتصال جاهزاً.", "Go back to Mujtama Plus in Pi Browser; the connection is ready."] : ["ارجع إلى مجتمع بلس في متصفح Pi وحاول مرة أخرى.", "Go back to Mujtama Plus in Pi Browser and try again."];
      const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h[0]}</title></head><body style="font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1.25rem;text-align:center;line-height:1.7;color:#1a1530;background:#fff"><h1 style="font-size:1.5rem">${h[0]}</h1><p>${m[0]}</p><p dir="ltr" lang="en" style="color:#555">${h[1]} — ${m[1]}</p></body></html>`;
      res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      res.end(html); return ctx.STREAM;
    }
    res.writeHead(302, { Location: "/#/aihub?" + (r.ok ? "linked=" + pid : "link_error=" + r.code), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    res.end(); return ctx.STREAM;
  });
  R.get("/api/ai-core/conversations", A(async (req) => ({ conversations: await V.list(req.user.id) })));
  R.post("/api/ai-core/conversations", A(async (req) => ({ conversation: await V.create(req.user, body(req)) })));
  R.get("/api/ai-core/conversations/:id", A(async (req) => ({ conversation: await V.get(req.user.id, req.params.id) })));
  R.put("/api/ai-core/conversations/:id", A(async (req) => ({ conversation: await V.update(req.user, req.params.id, body(req)) })));
  R.del("/api/ai-core/conversations/:id", A(async (req) => V.remove(req.user, req.params.id)));
  R.post("/api/ai-core/conversations/:id/messages", A(async (req) => { hit("ai_hub", req.user.id); return V.send(req.user, req.params.id, body(req)); }));
  // v2.190 (phase 3): streamed turn (text/event-stream) + stop. A reconnect with the same requestId attaches / replays (no 2nd request).
  R.post("/api/ai-core/conversations/:id/stream", A(async (req, res) => {
    const sink = sseSink(req, res);
    try { await STR.open(req.user, req.params.id, body(req), sink, { onNew: () => hit("ai_hub", req.user.id) }); }
    catch (e) { if (!sink.started) { sink.onClose(() => { }); throw e; } sink.write("error", { code: e?.code || "server_error", message: e?.status && e.status < 500 ? e.message : null }); }
    sink.end(); return ctx.STREAM;
  }));
  R.post("/api/ai-core/streams/:rid/cancel", A(async (req) => STR.cancel(req.user, req.params.rid)));
  // v2.191 (phase 4): attachments — upload (raw body, checked, stored; nothing is sent to any provider), remove before send, the owner's
  // own image preview. The send that uses them is the stream / messages route above, with { attachments: [ids] }.
  R.post("/api/ai-core/attachments", A(async (req) => {
    hit("ai_upload", req.user.id);
    const q = req.query || {};
    return { attachment: await ATT.upload(req.user, req.rawBody, { name: typeof q.name === "string" ? q.name.slice(0, 200) : "file", conversationId: typeof q.conversationId === "string" && q.conversationId ? q.conversationId : null }) };
  }), { raw: true, rawLimit: 10 * 1024 * 1024 + 1024 });
  R.del("/api/ai-core/attachments/:id", A(async (req) => ATT.remove(req.user, req.params.id)));
  R.get("/api/ai-core/attachments/:id/content", A(async (req, res) => { await ATT.serve(req.user, req.params.id, res); return ctx.STREAM; }));
  R.get("/api/ai-core/attachments/limits", A(async () => ({ limits: ATT.LIMITS, images: ATT.IMG, pdfNative: [...ATT.PDF_NATIVE] })));
  // v2.190: capabilities — per connector (what Mujtama+ implements) and per connection + model (connector ≠ model claim)
  R.get("/api/ai-core/capabilities", A(async () => ({ features: CAP.FEATURES, labels: CAP.LABEL, statuses: CAP.STATUS, connectors: CAP.all() })));
  R.get("/api/ai-core/connections/:id/capabilities", A(async (req) => {
    const c = await perms.ownConnection(req.user.id, req.params.id);
    const model = typeof req.query?.model === "string" && /^[\w./:@+-]{1,200}$/.test(req.query.model) ? req.query.model : c.default_model || registry.def(c.provider_id)?.defaultModel || null;
    const row = model ? await C.modelRow(req.user.id, c.id, model) : null, cur = !row && model ? registry.modelInfo(c.provider_id, model) : null;
    const caps = row?.capabilities || (cur ? { in: cur.in, out: cur.out, features: cur.features } : null);
    return { connection: c.id, provider: c.provider_id, model, labels: CAP.LABEL, statuses: CAP.STATUS, ...CAP.combine(c.provider_id, caps, row?.capsSource || (cur ? "curated" : null)) };
  }));
  // v2.233 «خلفية من وصفك»: state (limit, used today, recent images, which providers generate images) + one generation
  R.get("/api/ai/background", A(async (req) => core.background.state(req.user)));
  R.post("/api/ai/background", A(async (req) => { hit("ai_background", req.user.id); return core.background.generate(req.user, body(req)); }));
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
