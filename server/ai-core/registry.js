/* AI Core — Provider Manager + Model Registry (v2.188).
 * • Providers live in ai_providers, models in ai_models (+ ai_model_capabilities). The catalogue (catalog.js) is upserted at boot
 *   without touching the `enabled` switch an admin set. Adapters are looked up by name, so a new provider or adapter is added with
 *   registerAdapter() / registerProvider() — no change to the core, the router or the routes.
 * • The global model list holds each provider's default model (seed). The member's live list comes from the provider with the
 *   member's own key (connections.models) and is not stored per member. */
"use strict";
const { CATALOG, CAPS } = require("./catalog");
const OAI = require("./adapters/openai-compatible");

/** @param {{ db: any, now: () => string, audit: any }} d */
module.exports = function createRegistry({ db, now, audit }) {
  const adapters = new Map([["openai_compatible", OAI.create]]);
  const defs = new Map(CATALOG.map((p) => [p.id, p])); // static definition (blurb, steps, keyPrefix, base) by provider id
  let ready = null;

  async function upsertProvider(p) {
    const at = now(), meta = JSON.stringify({ keyUrl: p.keyUrl || null, freeTier: !!p.freeTier, color: p.color || null, mono: p.mono || null });
    await db.run(`INSERT INTO ai_providers(id,name,maker,auth_type,adapter,base_url,enabled,meta,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,1,$7,$8,$8)
      ON CONFLICT (id) DO UPDATE SET name=$2, maker=$3, auth_type=$4, adapter=$5, base_url=$6, meta=$7, updated_at=$8`, [p.id, p.name, p.maker || null, p.auth, p.adapter || "openai_compatible", p.base || null, meta, at]);
    if (p.defaultModel) {
      const mid = p.id + ":" + p.defaultModel;
      await db.run(`INSERT INTO ai_models(id,provider_id,model_key,display_name,enabled,is_default,source,created_at,updated_at) VALUES($1,$2,$3,$3,1,1,'seed',$4,$4) ON CONFLICT (id) DO NOTHING`, [mid, p.id, p.defaultModel, at]);
      for (const c of p.caps || CAPS) await db.run("INSERT INTO ai_model_capabilities(model_id,capability) VALUES($1,$2) ON CONFLICT DO NOTHING", [mid, c]);
    }
  }
  const ensure = () => (ready ||= (async () => { for (const p of defs.values()) await upsertProvider(p); })().catch((e) => { ready = null; throw e; }));

  const def = (id) => defs.get(String(id || "")) || null;
  async function provider(id) { await ensure(); const row = await db.get("SELECT * FROM ai_providers WHERE id=$1", [String(id || "")]); return row && def(row.id) ? { row, def: def(row.id) } : null; }
  async function providers({ includeDisabled = false } = {}) {
    await ensure();
    const rows = await db.all(`SELECT * FROM ai_providers ${includeDisabled ? "" : "WHERE enabled=1"} ORDER BY created_at, id`);
    return rows.filter((r) => def(r.id)).map((r) => ({ row: r, def: def(r.id) }));
  }
  async function models(providerId) {
    await ensure();
    const rows = await db.all("SELECT * FROM ai_models WHERE provider_id=$1 AND enabled=1 ORDER BY is_default DESC, model_key", [providerId]);
    const out = [];
    for (const m of rows) out.push({ id: m.id, key: m.model_key, name: m.display_name || m.model_key, isDefault: !!Number(m.is_default), capabilities: (await db.all("SELECT capability FROM ai_model_capabilities WHERE model_id=$1 ORDER BY capability", [m.id])).map((x) => x.capability) });
    return out;
  }
  /** the adapter instance for a provider + key (server-side only) */
  function adapter(providerId, key, o = {}) {
    const p = def(providerId); if (!p) throw new Error("unknown_provider");
    const make = adapters.get(p.adapter || "openai_compatible"); if (!make) throw new Error("unknown_adapter");
    return make({ provider: p, key, ...o });
  }
  async function setEnabled(actor, providerId, enabled) {
    await ensure();
    const r = await db.run("UPDATE ai_providers SET enabled=$1, updated_at=$2 WHERE id=$3", [enabled ? 1 : 0, now(), providerId]);
    if (r.changes) await audit.log("provider_toggle", { actor: actor.id, targetType: "provider", targetId: providerId, meta: { enabled: !!enabled } });
    return !!r.changes;
  }
  /** public, client-safe view (no regexes, no base urls, no functions) */
  function publicView({ row, def: p }) {
    const meta = (() => { try { return typeof row.meta === "string" ? JSON.parse(row.meta) : row.meta || {}; } catch { return {}; } })();
    return { id: p.id, name: p.name, maker: p.maker, auth: row.auth_type, available: row.auth_type !== "oauth_pending" && !!Number(row.enabled),
      ...(row.auth_type === "oauth_pending" ? { note: "بانتظار موافقة المزوّد — نفعّله فور وصولها" } : {}),
      keyUrl: meta.keyUrl || null, freeTier: !!meta.freeTier, billing: "member", billingNote: "الاستخدام يُحتسب على حسابك لدى المزوّد مباشرة؛ مجتمع بلس لا يدفع عنك ولا يبيع رصيداً",
      blurb: p.blurb, steps: p.steps || null, privacy: p.privacy, color: p.color, mono: p.mono, defaultModel: p.defaultModel || null, en: p.en || null };
  }
  return {
    ensure, resync: () => { ready = null; return ensure(); }, def, provider, providers, models, adapter, setEnabled, publicView,
    keyLooksValid(providerId, key) { const p = def(providerId); if (!p || !key || key.length < 16 || key.length > 400 || /[^\x21-\x7E]/.test(key)) return false; return p.keyPrefix ? p.keyPrefix.test(key) : true; },
    /** pluggable: a new adapter (e.g. a non-OpenAI wire format) */
    registerAdapter(name, factory) { if (!/^[a-z0-9_]{2,40}$/.test(name) || typeof factory !== "function") throw new Error("bad_adapter"); adapters.set(name, factory); },
    /** pluggable: a new provider definition; persisted on the next ensure() */
    async registerProvider(p) {
      if (!p || !/^[a-z0-9_-]{2,40}$/.test(p.id) || !["oauth_pkce", "api_key", "oauth_pending"].includes(p.auth) || !p.name) throw new Error("bad_provider");
      if (p.adapter && !adapters.has(p.adapter)) throw new Error("unknown_adapter");
      defs.set(p.id, p); await upsertProvider(p);
    },
    ProviderError: OAI.ProviderError
  };
};
