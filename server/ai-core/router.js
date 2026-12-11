/* AI Core — Model Router (v2.188). One entry point for every AI request in the app:
 *   complete(user, { feature, messages, system?, maxTokens?, json?, connectionId?, model? })
 * 1. permissions: vault configured + active Plus (402 plus_required) — no app key, no free allowance, no app-paid fallback
 * 2. connection: the explicit one (must be the member's own) → the one the member routed this feature to → the default → the
 *    first active one; none → 409 no_connection
 * 3. model: explicit (validated) → the connection's default model → the provider's default in the Model Registry
 * 4. the adapter calls the provider with the member's decrypted key (server-side only), usage is recorded, a bad key / exhausted
 *    quota marks the connection so the hub can say so. Minors get a stricter system line. Inputs/outputs are never logged. */
"use strict";
const SYS = "أنت مساعد ذكي داخل «مجتمع بلس»، شبكة اجتماعية عربية. أجب بلغة المستخدم، بوضوح واختصار واحترام. لا تدّعِ أنك إنسان، ولا تختلق حقائق؛ قل «لا أعرف» عند الشك.";
const SYS_MINOR = " المستخدم قاصر: التزم بمحتوى آمن ومناسب للعمر تماماً، وارفض بلطف أي طلب غير مناسب.";
const MODEL_RE = /^[\w./:@+-]{1,200}$/;
module.exports = function createRouter({ db, registry, connections, perms, usage, isMinor, fetchImpl, referer }) {
  const { fail } = perms;
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
  async function pick(user, feature, connectionId) {
    if (connectionId) return perms.ownConnection(user.id, connectionId);
    const rows = await db.all("SELECT c.* FROM ai_provider_connections c JOIN ai_providers p ON p.id=c.provider_id WHERE c.user_id=$1 AND p.enabled=1 AND c.status IN ('active','quota','invalid') ORDER BY c.is_default DESC, c.created_at", [user.id]);
    return rows.find((r) => parse(r.features, []).includes(feature)) || rows.find((r) => Number(r.is_default)) || rows.find((r) => r.status === "active") || rows[0] || null;
  }
  /** what would answer this feature for this member (no provider call): for UI state */
  async function resolve(user, feature = "chat") {
    if (!user) return null;
    const c = await pick(user, feature, null);
    return c ? { connectionId: c.id, provider: c.provider_id, model: c.default_model || registry.def(c.provider_id)?.defaultModel || null, status: c.status } : null;
  }
  async function complete(user, o = {}) {
    await perms.requireUse(user);
    const feature = typeof o.feature === "string" && /^[a-z_]{2,30}$/.test(o.feature) ? o.feature : "chat";
    const c = await pick(user, feature, o.connectionId || null);
    if (!c) throw fail(409, "no_connection", perms.MSG.conn, { href: "#/aihub" });
    const p = await registry.provider(c.provider_id);
    if (!p || !Number(p.row.enabled)) throw fail(403, "provider_disabled", "هذا المزوّد موقوف مؤقتاً من الإدارة");
    const key = await connections.secretOf(user.id, c.id);
    if (!key) { await connections.setStatus(user.id, c.id, "needs_relink"); throw fail(409, "needs_relink", "أعد ربط حسابك لدى هذا المزوّد من مركز الذكاء", { href: "#/aihub" }); }
    const model = typeof o.model === "string" && MODEL_RE.test(o.model) ? o.model : c.default_model || p.def.defaultModel || undefined;
    const sys = { role: "system", content: (o.system || SYS) + ((await isMinor(user.id)) ? SYS_MINOR : "") };
    const msgs = [sys, ...(Array.isArray(o.messages) ? o.messages : [])];
    let out;
    try {
      out = await registry.adapter(c.provider_id, key, { model, fetchImpl, referer }).chat(msgs, { maxTokens: Math.min(4000, Math.max(16, Number(o.maxTokens) || 1200)), json: !!o.json, model });
    } catch (e) {
      const code = e instanceof registry.ProviderError ? e.code : "provider_error";
      if (code === "bad_key") await connections.setStatus(user.id, c.id, "invalid");
      if (code === "quota") await connections.setStatus(user.id, c.id, "quota");
      await usage.record(user.id, { connectionId: c.id, providerId: c.provider_id, model, feature, ok: false, code }).catch(() => { });
      throw e instanceof registry.ProviderError ? connections.mapErr(e) : fail(502, "provider_error", connections.MSG.provider_error); // never the raw error (it may carry provider text)
    }
    await connections.touch(user.id, c.id);
    await usage.record(user.id, { connectionId: c.id, providerId: c.provider_id, model: out.model || model, feature, inTok: out.usage?.in, outTok: out.usage?.out });
    if (!String(out.text || "").trim()) throw fail(502, "empty", "لم يرسل النموذج رداً. جرّب نموذجاً آخر.");
    return { text: out.text, provider: c.provider_id, connectionId: c.id, model: out.model || model || null, usage: out.usage || null };
  }
  return { complete, resolve, SYS };
};
