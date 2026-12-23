/* AI Core — Provider Manager + Model Registry (v2.188).
 * • Providers live in ai_providers, models in ai_models (+ ai_model_capabilities). The catalogue (catalog.js) is upserted at boot
 *   without touching the `enabled` switch an admin set. Adapters are looked up by name, so a new provider or adapter is added with
 *   registerAdapter() / registerProvider() — no change to the core, the router or the routes.
 * • The global model list holds each provider's default model (seed). The member's live list comes from the provider with the
 *   member's own key (connections.models) and is not stored per member. */
"use strict";
const { CATALOG, CAPS, CONSUMER_NOTE, COST_NOTE } = require("./catalog");
const OAI = require("./adapters/openai-compatible");
const { CURATED, curated, flat, retired, APP_SUPPORTS, isRouter, ROUTER_NOTE } = require("./models-curated");

/** @param {{ db: any, now: () => string, audit: any }} d */
module.exports = function createRegistry({ db, now, audit }) {
  // v2.189: native adapters for the providers whose API is not OpenAI-shaped (no assumed compatibility)
  const adapters = new Map([["openai_compatible", OAI.create], ["gemini", require("./adapters/gemini").create], ["anthropic", require("./adapters/anthropic").create]]);
  const defs = new Map(CATALOG.map((p) => [p.id, p])); // static definition (blurb, steps, keyPrefix, base) by provider id
  let ready = null;

  async function upsertProvider(p) {
    const at = now(), meta = JSON.stringify({ keyUrl: p.keyUrl || null, freeTier: !!p.freeTier, color: p.color || null, mono: p.mono || null });
    await db.run(`INSERT INTO ai_providers(id,name,maker,auth_type,adapter,base_url,enabled,meta,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,1,$7,$8,$8)
      ON CONFLICT (id) DO UPDATE SET name=$2, maker=$3, auth_type=$4, adapter=$5, base_url=$6, meta=$7, updated_at=$8`, [p.id, p.name, p.maker || null, p.auth, p.adapter || "openai_compatible", p.base || null, meta, at]);
    // v2.189: verified model facts (models-curated.js) are upserted with their source; no model row is ever deleted, so a past
    // conversation that names an older model still opens (ai_messages keeps the model key as text). A replaced default is only
    // un-flagged (is_default=0), never removed.
    for (const c of CURATED.filter((x) => x.provider === p.id)) {
      const mid = p.id + ":" + c.id, meta = JSON.stringify({ source: c.source, verifiedAt: c.verifiedAt, in: c.in, out: c.out, features: c.features });
      await db.run(`INSERT INTO ai_models(id,provider_id,model_key,display_name,enabled,is_default,context_window,source,meta,created_at,updated_at) VALUES($1,$2,$3,$4,1,$5,$6,'curated',$7,$8,$8)
        ON CONFLICT (id) DO UPDATE SET display_name=$4, is_default=$5, context_window=$6, source='curated', meta=$7, updated_at=$8`, [mid, p.id, c.id, c.name, c.id === p.defaultModel ? 1 : 0, c.ctx || null, meta, at]);
      for (const cap of flat(c)) await db.run("INSERT INTO ai_model_capabilities(model_id,capability) VALUES($1,$2) ON CONFLICT DO NOTHING", [mid, cap]);
    }
    if (p.defaultModel) {
      const mid = p.id + ":" + p.defaultModel;
      await db.run(`INSERT INTO ai_models(id,provider_id,model_key,display_name,enabled,is_default,source,created_at,updated_at) VALUES($1,$2,$3,$3,1,1,'seed',$4,$4) ON CONFLICT (id) DO NOTHING`, [mid, p.id, p.defaultModel, at]);
      if (!curated(p.id, p.defaultModel)) for (const c of p.caps || CAPS) await db.run("INSERT INTO ai_model_capabilities(model_id,capability) VALUES($1,$2) ON CONFLICT DO NOTHING", [mid, c]);
      await db.run("UPDATE ai_models SET is_default=0 WHERE provider_id=$1 AND model_key<>$2 AND is_default=1", [p.id, p.defaultModel]);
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
    for (const m of rows) {
      const meta = (() => { try { return typeof m.meta === "string" ? JSON.parse(m.meta) : m.meta || {}; } catch { return {}; } })();
      // v2.189.1: explicit status — verified (official page, models-curated.js) / unverified (a phase-1 seed nobody re-checked) /
      // retired (the provider shut it down or reroutes it). Rows are never deleted (old conversations keep their model key).
      const status = retired(providerId, m.model_key) ? "retired" : m.source === "curated" && curated(providerId, m.model_key) ? "verified" : "unverified";
      out.push({ id: m.id, key: m.model_key, name: m.display_name || m.model_key, isDefault: !!Number(m.is_default), source: m.source, status, ctx: m.context_window || null,
        verified: m.source === "curated" ? { source: meta.source || null, at: meta.verifiedAt || null } : null,
        capabilities: (await db.all("SELECT capability FROM ai_model_capabilities WHERE model_id=$1 ORDER BY capability", [m.id])).map((x) => x.capability) });
    }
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
      ...(row.auth_type === "oauth_pending" ? { note: p.unsupported ? "غير مدعوم من المزوّد: الاشتراك لا يشمل الوصول البرمجي (API)" : "بانتظار موافقة المزوّد — نفعّله فور وصولها" } : {}),
      ...(p.unsupported ? { unsupported: true, available: false } : {}),
      adapter: p.adapter || "openai_compatible", integration: { status: p.unsupported ? "unsupported" : "mock_tested", realTested: !!p.realTested, verifiedAt: p.verifiedAt || null, docs: p.docs || [] },
      consumerNote: CONSUMER_NOTE, ...(p.unsupported ? {} : { costNote: COST_NOTE(p.maker || p.name) }), keyFormat: p.keyPrefix ? String(p.keyPrefix.source).replace(/^\^/, "").split(/[[(]/)[0] || null : null,
      keyUrl: meta.keyUrl || null, freeTier: !!meta.freeTier, billing: "member", billingNote: "الاستخدام يُحتسب على حسابك لدى المزوّد مباشرة؛ مجتمع بلس لا يدفع عنك ولا يبيع رصيداً",
      blurb: p.blurb, steps: p.steps || null, privacy: p.privacy, color: p.color, mono: p.mono, defaultModel: p.defaultModel || null, en: p.en || null };
  }
  return {
    ensure, resync: () => { ready = null; return ensure(); }, def, ids: () => [...defs.keys()], provider, providers, models, adapter, setEnabled, publicView,
    /** shape check before any network call: printable ASCII, 16–400 chars; the prefix only where the provider documents one */
    keyLooksValid(providerId, key) { const p = def(providerId); if (!p || !key || key.length < 16 || key.length > 400 || /[^\x21-\x7E]/.test(key)) return false; return p.keyPrefix ? p.keyPrefix.test(key) : true; },
    /** verified facts of a model (models-curated.js) or null — never guessed from the name */
    modelInfo: (providerId, modelKey) => curated(providerId, modelKey),
    /** the provider retired this model or reroutes it to another one (official page) → never sent; null otherwise */
    retired: (providerId, modelKey) => retired(providerId, modelKey),
    /** v2.189.2: a router id (OpenRouter Auto) — the provider picks the model per request; its cost is not fixed (ROUTER_NOTE) */
    isRouter: (providerId, modelKey) => isRouter(providerId, modelKey), ROUTER_NOTE,
    /** what the app itself sends/reads today, whatever the model can do */
    appSupports: APP_SUPPORTS,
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
