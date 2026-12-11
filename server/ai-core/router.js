/* AI Core — Model Router (v2.188, phase 2 in v2.189). One entry point for every AI request in the app:
 *   complete(user, { feature, messages, system?, maxTokens?, json?, connectionId?, model? })
 * 1. permissions: vault configured + active Plus (402 plus_required) — no app key, no free allowance, no app-paid fallback
 * 2. connection — always ONE of the member's own connections, chosen by the member:
 *      the explicit one (must be the member's own, else 404) → the one the member routed this feature to → the member's default →
 *      the member's ONLY connection. Several connections and no default → 409 choose_default (never a guess).
 *    It never moves to another connection, another provider, another member's account or any app key when the chosen one fails:
 *    a failure is returned to the member as is (status + reason + remedy).
 * 3. model: explicit (validated; when the connection's model list is known it must be AVAILABLE there, else 409 model_unavailable)
 *    → the connection's default model → the provider's default in the Model Registry. Never upgraded or swapped for another model.
 * 4. the adapter calls the provider with the member's decrypted key (server-side only), usage is recorded, a bad key / exhausted
 *    quota / revoked OAuth link marks the connection so the hub can say so. Minors get a stricter system line. Inputs/outputs are
 *    never logged. A cost ESTIMATE is attached only when the provider's own model list states prices (never an invoice).
 * 5. v2.189.2: `actualModel` = the model the provider's RESPONSE names (null when it names none); `reportedCost` = OpenRouter's own
 *    `usage.cost` (credits) from that response, when present. A router id (OpenRouter Auto) is sent as chosen and gets no estimate. */
"use strict";
const SYS = "أنت مساعد ذكي داخل «مجتمع بلس»، شبكة اجتماعية عربية. أجب بلغة المستخدم، بوضوح واختصار واحترام. لا تدّعِ أنك إنسان، ولا تختلق حقائق؛ قل «لا أعرف» عند الشك.";
const SYS_MINOR = " المستخدم قاصر: التزم بمحتوى آمن ومناسب للعمر تماماً، وارفض بلطف أي طلب غير مناسب.";
const MODEL_RE = /^[\w./:@+-]{1,200}$/;
module.exports = function createRouter({ db, registry, connections, perms, usage, isMinor, fetchImpl, referer, clock = () => Date.now() }) {
  const { fail } = perms;
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
  async function pick(user, feature, connectionId) {
    if (connectionId) return perms.ownConnection(user.id, connectionId);
    const rows = await db.all("SELECT c.* FROM ai_provider_connections c JOIN ai_providers p ON p.id=c.provider_id WHERE c.user_id=$1 AND p.enabled=1 AND c.status IN ('active','quota','invalid','needs_relink') ORDER BY c.is_default DESC, c.created_at", [user.id]);
    const routed = rows.find((r) => parse(r.features, []).includes(feature)) || rows.find((r) => Number(r.is_default));
    if (routed) return routed;
    const all = await db.all("SELECT * FROM ai_provider_connections WHERE user_id=$1", [user.id]);
    if (all.length === 1 && rows.length === 1) return rows[0];
    if (all.length > 1) throw fail(409, "choose_default", "اختر اتصالك الافتراضي في مركز الذكاء أولاً — لا نختار مزوّداً بدلاً منك", { href: "#/aihub/defaults" });
    return null;
  }
  /** what would answer this feature for this member (no provider call): for UI state */
  async function resolve(user, feature = "chat") {
    if (!user) return null;
    const c = await pick(user, feature, null).catch(() => null);
    return c ? { connectionId: c.id, provider: c.provider_id, model: c.default_model || registry.def(c.provider_id)?.defaultModel || null, status: c.status } : null;
  }
  async function complete(user, o = {}) {
    await perms.requireUse(user);
    const feature = typeof o.feature === "string" && /^[a-z_]{2,30}$/.test(o.feature) ? o.feature : "chat";
    const c = await pick(user, feature, o.connectionId || null);
    if (!c) throw fail(409, "no_connection", perms.MSG.conn, { href: "#/aihub" });
    const p = await registry.provider(c.provider_id);
    if (!p || !Number(p.row.enabled)) throw fail(403, "provider_disabled", "هذا المزوّد موقوف مؤقتاً من الإدارة");
    if (c.status === "needs_relink" || c.status === "revoked" || (c.expires_at && Date.parse(c.expires_at) < clock())) {
      if (c.status !== "needs_relink") await connections.setStatus(user.id, c.id, "needs_relink");
      throw fail(409, "needs_relink", "أعد ربط حسابك لدى هذا المزوّد من مركز الذكاء", { href: "#/aihub/connection/" + c.id, remedy: connections.REMEDY.needs_relink });
    }
    const key = await connections.secretOf(user.id, c.id);
    if (!key) { await connections.setStatus(user.id, c.id, "needs_relink"); throw fail(409, "needs_relink", "أعد ربط حسابك لدى هذا المزوّد من مركز الذكاء", { href: "#/aihub/connection/" + c.id }); }
    const explicit = typeof o.model === "string" && MODEL_RE.test(o.model) ? o.model : null;
    const model = explicit || c.default_model || p.def.defaultModel || undefined;
    // v2.189.1: a model the provider retired or reroutes to another model is never sent (no silent substitute), whatever chose it
    if (model && registry.retired(c.provider_id, model)) throw fail(409, "model_unavailable", connections.MSG.model_retired, { remedy: connections.REMEDY.model_not_found, reason: "retired" });
    let known = null;
    if (model && (await connections.hasCache(user.id, c.id))) {
      known = await connections.modelRow(user.id, c.id, model);
      // explicit: must be listed and available; a default (connection / provider) the list marks unavailable is refused too (v2.189.1)
      if ((explicit && (!known || !known.available)) || (known && !known.available)) throw fail(409, "model_unavailable", connections.MSG.model_not_found, { remedy: connections.REMEDY.model_not_found, reason: known?.reason || "not_listed" });
    }
    const sys = { role: "system", content: (o.system || SYS) + ((await isMinor(user.id)) ? SYS_MINOR : "") };
    const msgs = [sys, ...(Array.isArray(o.messages) ? o.messages : [])];
    let out;
    try {
      out = await registry.adapter(c.provider_id, key, { model, fetchImpl, referer }).chat(msgs, { maxTokens: Math.min(4000, Math.max(16, Number(o.maxTokens) || 1200)), json: !!o.json, model });
    } catch (e) {
      const code = e instanceof registry.ProviderError ? e.code : "provider_error";
      if (code === "bad_key") await connections.markBadCredential(user.id, c.id, c.method);
      if (code === "quota") await connections.setStatus(user.id, c.id, "quota");
      await connections.noteError(user.id, c.id, code);
      await usage.record(user.id, { connectionId: c.id, providerId: c.provider_id, model, feature, ok: false, code }).catch(() => { });
      throw e instanceof registry.ProviderError ? connections.mapErr(e) : fail(502, "provider_error", connections.MSG.provider_error); // never the raw error (it may carry provider text)
    }
    await connections.touch(user.id, c.id);
    await usage.record(user.id, { connectionId: c.id, providerId: c.provider_id, model: out.model || model, feature, inTok: out.usage?.in, outTok: out.usage?.out });
    if (!String(out.text || "").trim()) throw fail(502, "empty", "لم يرسل النموذج رداً. جرّب نموذجاً آخر.");
    // v2.189.2: OpenRouter Auto (a router) — never an estimate; the member gets what the RESPONSE reports (model, usage.cost) or nothing
    const routed = !!(model && (registry.isRouter(c.provider_id, model) || known?.costVaries));
    const est = !routed && known?.estimate && out.usage ? { amount: +(((out.usage.in || 0) * known.estimate.inPerM + (out.usage.out || 0) * known.estimate.outPerM) / 1e6).toFixed(6), currency: known.estimate.currency, note: known.estimate.note } : null;
    return { text: out.text, provider: c.provider_id, connectionId: c.id, model: out.model || model || null, requestedModel: model || null, usage: out.usage || null,
      actualModel: out.served || null, routed, ...(out.reported ? { reportedCost: out.reported } : {}), ...(est ? { estimate: est } : {}) };
  }
  return { complete, resolve, SYS };
};
