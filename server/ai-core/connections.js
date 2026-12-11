/* AI Core — Provider Connections (v2.188, phase 2 in v2.189). A member links THEIR OWN provider account; several connections per
 * provider are allowed (e.g. a personal and a work key). Each connection's secret is one ai_credentials row encrypted by the vault
 * (AAD binds it to the member and the connection). After saving, only a masked tail (••••ab12), the provider and the dates ever
 * leave the server.
 *   • API key: shape check, then the provider's FREE key check (adapter.verify: the model list, or OpenRouter GET /key) before
 *     anything is stored, then the member's own model list is cached (ai_connection_models) with each model's capabilities.
 *   • OpenRouter: official OAuth PKCE (S256). The verifier is stored encrypted, the state is single use and expires in 10 min;
 *     a cancelled/denied consent deletes the state; a re-link of an existing connection replaces its key in place.
 *   • delete removes the credential with the connection (FK cascade + an explicit delete); replace re-encrypts a new key in place.
 *   • test (phase 2): format → key validity (free) → expiry → model access (free) → OPTIONAL tiny request only with the member's
 *     explicit consent (never automatic, cooldown + daily cap) → stable error code + remedy + latency, logged without any secret. */
"use strict";
const crypto = require("node:crypto");
const { mask } = require("./vault");

const MAX_PER_MEMBER = 20;
const b64u = (buf) => Buffer.from(buf).toString("base64url");
const FEATURE_RE = /^[a-z_]{2,30}$/;
const MODELS_TTL = 24 * 3600e3, LIVE_COOLDOWN = 60e3, LIVE_PER_DAY = 10;

module.exports = function createConnections({ db, vault, registry, perms, audit, now, newId, fetchImpl, clock, publicOrigin }) {
  const { fail } = perms;
  const aad = (uid, cid) => `ai_credential|${uid}|${cid}`;
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
  const cleanKey = (k) => String(k || "").trim().replace(/^Bearer\s+/i, "").replace(/\s+/g, "");
  /* one message + one remedy per stable code (adapters/errors.js); the UI shows both, never the provider's raw text */
  const MSG = {
    bad_key: "المفتاح غير صحيح أو أُلغي أو انتهت صلاحيته. أنشئ مفتاحاً جديداً من صفحة المزوّد.", quota: "رصيدك لدى المزوّد غير كافٍ أو بلغت حدّ الإنفاق.",
    permission: "المفتاح صحيح لكنه لا يملك صلاحية لهذا الطلب لدى المزوّد.", rate: "طلبات كثيرة على حسابك لدى المزوّد الآن. انتظر قليلاً.",
    model_not_found: "هذا النموذج غير متاح في حسابك.", outage: "خدمة المزوّد متعطلة أو مزدحمة الآن.", timeout: "تأخّر رد المزوّد. أعد المحاولة.",
    bad_request: "رفض المزوّد الطلب.", blocked: "حجب المزوّد هذا الطلب حسب سياسة المحتوى لديه.", provider_error: "تعذّر الوصول إلى المزوّد الآن.",
    expired: "انتهت صلاحية هذا المفتاح لدى المزوّد.", internal_error: "خطأ داخلي في مجتمع بلس — ليس من حسابك لدى المزوّد.",
    consent_required: "الاختبار الحي يرسل طلباً صغيراً قد يُحتسب على حسابك؛ يلزم موافقتك.", cooldown: "انتظر دقيقة قبل اختبار حي آخر لهذا الاتصال.",
    model_unverified: "لم نتحقق بعد من قدرات هذا النموذج من صفحة المزوّد الرسمية، لذلك لا يُعرض للاختيار.", model_retired: "أوقف المزوّد هذا النموذج أو صار يحوّله إلى نموذج آخر؛ لا نرسله بدلاً عنك.",
    daily_cap: "بلغت الحد اليومي للاختبارات الحية.", needs_relink: "أعد ربط هذا الاتصال.", key_format: "هذا لا يبدو مفتاحاً صالحاً لهذا المزوّد."
  };
  const REMEDY = {
    bad_key: "استبدل المفتاح من «استبدل المفتاح»، أو أعد الربط.", quota: "اشحن رصيدك أو ارفع حدّ الإنفاق في لوحة المزوّد، ثم أعد الاختبار.",
    permission: "تحقق من صلاحيات المفتاح ومنطقة حسابك وإعدادات مساحة العمل لدى المزوّد.", rate: "انتظر دقيقة ثم أعد المحاولة، أو ارفع حدودك لدى المزوّد.",
    model_not_found: "اختر نموذجاً آخر من «النماذج المتاحة».", outage: "أعد المحاولة لاحقاً؛ تحقق من صفحة حالة المزوّد.", timeout: "أعد المحاولة بعد قليل.",
    bad_request: "جرّب نموذجاً آخر أو رسالة أقصر.", blocked: "أعد صياغة الطلب.", provider_error: "أعد المحاولة لاحقاً.", expired: "أنشئ مفتاحاً جديداً وأعد الربط.",
    internal_error: "أعد المحاولة؛ إن تكرر فأبلغ الدعم (لا ترسل مفتاحك أبداً).", needs_relink: "اضغط «أعد الربط» لهذا الاتصال."
  };
  const STATUS = { bad_key: 400, rate: 429, quota: 402, permission: 403, model_not_found: 404, expired: 409 };
  const mapErr = (e) => (e instanceof registry.ProviderError ? fail(STATUS[e.code] || 502, e.code, MSG[e.code] || MSG.provider_error, { remedy: REMEDY[e.code] || null }) : e);

  async function view(r) {
    const c = await db.get("SELECT masked_tail, created_at, rotated_at, key_version FROM ai_credentials WHERE connection_id=$1", [r.id]);
    const expired = !!(r.expires_at && Date.parse(r.expires_at) < clock());
    const state = !c || r.status === "needs_relink" || r.status === "revoked" || expired ? "needs_relink" : r.status === "active" ? (r.last_check_status === "fail" && r.last_check_code && !["rate", "outage", "timeout"].includes(r.last_check_code) ? "error" : "connected") : "error";
    return { id: r.id, provider: r.provider_id, label: r.label || null, method: r.method, status: r.status, state, defaultModel: r.default_model || null,
      isDefault: !!Number(r.is_default), features: parse(r.features, []), masked: c?.masked_tail || null, hasCredential: !!c,
      createdAt: r.created_at, updatedAt: r.updated_at, keyUpdatedAt: c?.rotated_at || c?.created_at || null, lastUsedAt: r.last_used_at || null,
      expiresAt: r.expires_at || null, expired,
      lastCheck: r.last_check_at ? { at: r.last_check_at, ok: r.last_check_status === "ok", code: r.last_check_code || null, latencyMs: r.last_check_latency_ms == null ? null : Number(r.last_check_latency_ms), message: r.last_check_code ? MSG[r.last_check_code] || null : null, remedy: r.last_check_code ? REMEDY[r.last_check_code] || null : null } : null,
      lastError: r.last_error_code ? { code: r.last_error_code, at: r.last_error_at, message: MSG[r.last_error_code] || null, remedy: REMEDY[r.last_error_code] || null } : null,
      modelsCheckedAt: r.models_checked_at || null };
  }
  async function list(uid) {
    const rows = await db.all("SELECT * FROM ai_provider_connections WHERE user_id=$1 ORDER BY is_default DESC, created_at", [uid]);
    const out = []; for (const r of rows) out.push(await view(r)); return out;
  }
  async function providerOr404(pid, { needEnabled = true } = {}) {
    const p = await registry.provider(pid); if (!p) throw fail(404, "provider_not_found", "مزوّد غير معروف");
    if (needEnabled && !Number(p.row.enabled)) throw fail(403, "provider_disabled", "هذا المزوّد موقوف مؤقتاً من الإدارة");
    if (p.def.unsupported) throw fail(409, "provider_unsupported", "هذا المزوّد لا يتيح ربط الاشتراك بتطبيقات أخرى؛ استخدم مفتاح API من منصة المطورين");
    if (p.row.auth_type === "oauth_pending") throw fail(409, "provider_pending", "بانتظار موافقة المزوّد — نفعّله فور وصولها");
    return p;
  }
  async function writeCredential(t, uid, cid, key, { replace = false } = {}) {
    const e = vault.encrypt(key, aad(uid, cid)), at = now();
    if (replace) await t.run("UPDATE ai_credentials SET ciphertext=$1, iv=$2, tag=$3, key_id=$4, key_version=$5, masked_tail=$6, rotated_at=$7 WHERE connection_id=$8 AND user_id=$9", [e.ciphertext, e.iv, e.tag, e.keyId, e.keyVersion, mask(key), at, cid, uid]);
    else await t.run("INSERT INTO ai_credentials(id,connection_id,user_id,kind,ciphertext,iv,tag,key_id,key_version,masked_tail,created_at) VALUES($1,$2,$3,'api_key',$4,$5,$6,$7,$8,$9,$10)", [newId("aicred"), cid, uid, e.ciphertext, e.iv, e.tag, e.keyId, e.keyVersion, mask(key), at]);
  }
  /** insert a connection + its encrypted credential atomically; first connection of a member becomes the default */
  async function insert(uid, pid, method, key, { label = null, model = null, legacyRef = null, isDefault = null, features = [], expiresAt = null } = {}) {
    const cid = newId("aiconn"), at = now();
    await db.tx(async (t) => {
      const n = Number((await t.get("SELECT COUNT(*) AS n FROM ai_provider_connections WHERE user_id=$1", [uid]))?.n || 0);
      if (n >= MAX_PER_MEMBER) throw fail(409, "too_many_connections", `الحد ${MAX_PER_MEMBER} اتصالات لكل عضو`);
      const def = isDefault === null ? n === 0 : !!isDefault;
      if (def) await t.run("UPDATE ai_provider_connections SET is_default=0 WHERE user_id=$1", [uid]);
      await t.run(`INSERT INTO ai_provider_connections(id,user_id,provider_id,label,method,status,default_model,is_default,features,legacy_ref,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'active',$6,$7,$8,$9,$10,$10)`,
        [cid, uid, pid, label, method, model, def ? 1 : 0, JSON.stringify(features), legacyRef, at]);
      await writeCredential(t, uid, cid, key);
    });
    if (expiresAt) await setExpiry(uid, cid, expiresAt);
    return cid;
  }
  const cleanLabel = (v) => (typeof v === "string" ? [...v.trim()].filter((ch) => ch.charCodeAt(0) >= 32 && ch !== "<" && ch !== ">").join("").slice(0, 60) || null : null);
  const cleanModel = (v) => { const m = typeof v === "string" ? v.trim() : ""; if (!m) return null; if (m.length > 200 || !/^[\w./:@+-]+$/.test(m)) throw fail(400, "bad_model", "اسم النموذج غير صالح"); return m; };
  const isoOrNull = (v) => { const t = Date.parse(String(v || "")); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
  async function setExpiry(uid, cid, v) { await db.run("UPDATE ai_provider_connections SET expires_at=$1 WHERE id=$2 AND user_id=$3", [isoOrNull(v), cid, uid]); }

  /* ---------- the member's model list (Model Registry, per connection) ---------- */
  /** merge one provider listing into what the member sees: capabilities from the provider list → curated official page → unknown */
  function shape(pid, m) {
    const cur = registry.modelInfo(pid, m.id);
    const caps = m.caps || (cur ? { in: cur.in, out: cur.out, features: cur.features } : null);
    const src = m.caps ? "provider" : cur ? "curated" : null;
    const chat = caps ? caps.out.includes("text") : m.chat !== false;
    const gone = registry.retired(pid, m.id); // v2.189.1: retired / rerouted by the provider → never offered, never sent
    return { id: m.id, name: m.name || cur?.name || m.id, capabilities: caps, capsSource: src, capsUrl: src === "curated" ? cur.source : null, ctx: m.ctx || cur?.ctx || null,
      available: chat && !m.deprecated && !gone, reason: !chat ? "not_chat" : gone ? "retired" : m.deprecated ? "deprecated" : null, free: m.free, pricing: m.pricing || null };
  }
  async function storeModels(uid, cid, pid, listed) {
    const at = now(), rows = listed.map((m) => shape(pid, m));
    // a verified model the provider documents but this member's key does not list → «unavailable on your account / needs permission»
    const seen = new Set(rows.map((r) => r.id));
    for (const c of require("./models-curated").CURATED.filter((x) => x.provider === pid && !seen.has(x.id)))
      rows.push({ id: c.id, name: c.name, capabilities: { in: c.in, out: c.out, features: c.features }, capsSource: "curated", capsUrl: c.source, ctx: c.ctx || null, available: false, reason: "not_in_account", pricing: null });
    await db.tx(async (t) => {
      await t.run("DELETE FROM ai_connection_models WHERE connection_id=$1 AND user_id=$2", [cid, uid]);
      for (const r of rows.slice(0, 450)) await t.run(`INSERT INTO ai_connection_models(connection_id,user_id,model_key,display_name,available,reason,capabilities,caps_source,context_window,pricing,fetched_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (connection_id, model_key) DO NOTHING`,
        [cid, uid, r.id, String(r.name || r.id).slice(0, 200), r.available ? 1 : 0, r.reason, r.capabilities ? JSON.stringify({ ...r.capabilities, url: r.capsUrl || null }) : null, r.capsSource, r.ctx, r.pricing ? JSON.stringify(r.pricing) : null, at]);
      await t.run("UPDATE ai_provider_connections SET models_checked_at=$1 WHERE id=$2 AND user_id=$3", [at, cid, uid]);
    });
    return rows;
  }
  const ESTIMATE_NOTE = "تقدير من أسعار المزوّد المعلنة، وليس فاتورة المزوّد";
  // (ai_connection_models has no provider column; router ids are namespaced «openrouter/…», so the OpenRouter check is exact)
  const costVaries = (r, pricing) => pricing?.variable === true || registry.isRouter("openrouter", r.model_key);
  const rowView = (r) => {
    const caps = parse(r.capabilities, null), pricing = parse(r.pricing, null);
    // v2.189.1 status: available (capabilities proven by the provider's list or an official page) / unverified (listed by the provider,
    // capabilities unknown → hidden from the picker, still answers an OLD conversation or default that already names it) / the reason
    const available = !!Number(r.available), status = !available ? r.reason || "unavailable" : r.caps_source ? "available" : "unverified";
    return { id: r.model_key, name: r.display_name || r.model_key, available, reason: r.reason || null, status, selectable: status === "available",
      capabilities: caps ? { in: caps.in || [], out: caps.out || [], features: caps.features || [] } : null, capsSource: r.caps_source || null, capsUrl: caps?.url || null,
      ctx: r.context_window == null ? null : Number(r.context_window),
      // v2.189.2: a router (OpenRouter Auto) or a model the provider lists with no fixed price → no estimate, ever; the note says why
      ...(costVaries(r, pricing) ? { costVaries: true, costNote: registry.ROUTER_NOTE } : {}),
      estimate: pricing && !costVaries(r, pricing) && Number.isFinite(Number(pricing.inPerM)) && Number.isFinite(Number(pricing.outPerM)) ? { inPerM: pricing.inPerM, outPerM: pricing.outPerM, currency: pricing.currency || "USD", note: ESTIMATE_NOTE } : null };
  };
  async function cachedModels(uid, cid) { return (await db.all("SELECT * FROM ai_connection_models WHERE connection_id=$1 AND user_id=$2 ORDER BY available DESC, model_key", [cid, uid])).map(rowView); }
  async function modelRow(uid, cid, key) { const r = await db.get("SELECT * FROM ai_connection_models WHERE connection_id=$1 AND user_id=$2 AND model_key=$3", [cid, uid, key]); return r ? rowView(r) : null; }
  const hasCache = async (uid, cid) => !!(await db.get("SELECT 1 AS x FROM ai_connection_models WHERE connection_id=$1 AND user_id=$2 LIMIT 1", [cid, uid]));

  const adapterOf = (pid, key, o = {}) => registry.adapter(pid, key, { fetchImpl, timeoutMs: 20000, ...o });
  const verifyKey = (ad) => (typeof ad.verify === "function" ? ad.verify() : ad.models().then(() => ({})));

  async function createWithKey(user, b, { verify = true } = {}) {
    perms.requireVault(); await perms.requirePlus(user);
    const p = await providerOr404(b.provider);
    if (p.row.auth_type !== "api_key") throw fail(409, "use_oauth", "هذا المزوّد يُربط بضغطة واحدة");
    const key = cleanKey(b.key);
    if (!registry.keyLooksValid(p.def.id, key)) throw fail(400, "key_format", `هذا لا يبدو مفتاح ${p.def.name}. انسخه كاملاً من صفحة المزوّد.`);
    const label = cleanLabel(b.label), wanted = cleanModel(b.model);
    let model = wanted || p.def.defaultModel || null, listed = null, info = {};
    if (verify) {
      const ad = adapterOf(p.def.id, key);
      try { info = (await verifyKey(ad)) || {}; } catch (e) { throw mapErr(e); }
      if (info.expiresAt && Date.parse(info.expiresAt) < clock()) throw fail(409, "expired", MSG.expired, { remedy: REMEDY.expired });
      try { listed = await ad.models(); } catch { listed = null; } // the key is valid; the list can be fetched again later
      if (listed && (!wanted || !listed.some((m) => m.id === wanted))) model = listed.find((m) => m.id === p.def.defaultModel)?.id || (wanted && !listed.length ? wanted : null) || p.def.defaultModel || listed[0]?.id || null;
    }
    const cid = await insert(user.id, p.def.id, "api_key", key, { label, model, expiresAt: info.expiresAt || null });
    if (listed) await storeModels(user.id, cid, p.def.id, listed).catch(() => { });
    await audit.log("connection_create", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: p.def.id, method: "api_key" } });
    return view(await db.get("SELECT * FROM ai_provider_connections WHERE id=$1", [cid]));
  }
  async function replaceKey(user, cid, b, { verify = true } = {}) {
    perms.requireVault();
    const r = await perms.ownConnection(user.id, cid);
    if (r.method !== "api_key") throw fail(409, "use_oauth", "أعد الربط بضغطة واحدة لهذا المزوّد");
    const key = cleanKey(b.key);
    if (!registry.keyLooksValid(r.provider_id, key)) throw fail(400, "key_format", MSG.key_format);
    let info = {}, listed = null;
    if (verify) {
      const ad = adapterOf(r.provider_id, key);
      try { info = (await verifyKey(ad)) || {}; } catch (e) { throw mapErr(e); }
      if (info.expiresAt && Date.parse(info.expiresAt) < clock()) throw fail(409, "expired", MSG.expired, { remedy: REMEDY.expired });
      try { listed = await ad.models(); } catch { listed = null; }
    }
    await db.tx(async (t) => {
      const has = await t.get("SELECT 1 AS x FROM ai_credentials WHERE connection_id=$1 AND user_id=$2", [cid, user.id]);
      await writeCredential(t, user.id, cid, key, { replace: !!has });
      await t.run("UPDATE ai_provider_connections SET status='active', expires_at=$1, last_error_code=NULL, last_error_at=NULL, last_check_status=NULL, last_check_code=NULL, updated_at=$2 WHERE id=$3 AND user_id=$4", [isoOrNull(info.expiresAt), now(), cid, user.id]);
    });
    if (listed) await storeModels(user.id, cid, r.provider_id, listed).catch(() => { });
    await audit.log("connection_key_replace", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: r.provider_id } });
    return view(await perms.ownConnection(user.id, cid));
  }
  async function remove(user, cid) {
    const r = await perms.ownConnection(user.id, cid);
    await db.tx(async (t) => {
      await t.run("DELETE FROM ai_credentials WHERE connection_id=$1 AND user_id=$2", [cid, user.id]);
      await t.run("DELETE FROM ai_connection_models WHERE connection_id=$1 AND user_id=$2", [cid, user.id]);
      await t.run("UPDATE ai_conversations SET connection_id=NULL WHERE connection_id=$1 AND user_id=$2", [cid, user.id]);
      await t.run("DELETE FROM ai_provider_connections WHERE id=$1 AND user_id=$2", [cid, user.id]);
      // v2.189: the default moves only to another connection of the SAME provider; otherwise the member picks a new default
      // (the router then asks instead of sending to another provider the member did not choose)
      if (Number(r.is_default)) { const next = await t.get("SELECT id FROM ai_provider_connections WHERE user_id=$1 AND provider_id=$2 ORDER BY created_at LIMIT 1", [user.id, r.provider_id]); if (next) await t.run("UPDATE ai_provider_connections SET is_default=1 WHERE id=$1", [next.id]); }
    });
    await audit.log("connection_delete", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: r.provider_id } });
    return { ok: true, removed: true };
  }
  async function update(user, cid, b) {
    const r = await perms.ownConnection(user.id, cid), set = {};
    if (b.label !== undefined) set.label = cleanLabel(b.label);
    if (b.defaultModel !== undefined) {
      set.default_model = cleanModel(b.defaultModel);
      if (set.default_model && (await hasCache(user.id, cid))) { // only a model this connection can actually use
        const m = await modelRow(user.id, cid, set.default_model);
        if (!m || !m.available) throw fail(409, "model_unavailable", MSG.model_not_found, { remedy: REMEDY.model_not_found, reason: m?.reason || "not_listed" });
        // v2.189.1: a NEW choice must be a model whose capabilities are proven; keeping the current one is always allowed
        if (!m.selectable && set.default_model !== r.default_model) throw fail(409, "model_unverified", MSG.model_unverified, { reason: "unverified" });
      }
    }
    if (b.features !== undefined) { if (!Array.isArray(b.features) || b.features.length > 20 || !b.features.every((f) => typeof f === "string" && FEATURE_RE.test(f))) throw fail(400, "bad_request", "قائمة الميزات غير صالحة"); set.features = JSON.stringify([...new Set(b.features)]); }
    if (b.isDefault !== undefined && typeof b.isDefault !== "boolean") throw fail(400, "bad_request", "قيمة غير صالحة");
    if (!Object.keys(set).length && b.isDefault === undefined) throw fail(400, "bad_request", "لا تغييرات");
    await db.tx(async (t) => {
      if (b.isDefault === true) { await t.run("UPDATE ai_provider_connections SET is_default=0 WHERE user_id=$1", [user.id]); set.is_default = 1; }
      if (b.isDefault === false) set.is_default = 0;
      if (set.features) for (const o of await t.all("SELECT id, features FROM ai_provider_connections WHERE user_id=$1 AND id<>$2", [user.id, cid])) { // one connection per feature
        const f = parse(o.features, []).filter((x) => !JSON.parse(set.features).includes(x));
        await t.run("UPDATE ai_provider_connections SET features=$1 WHERE id=$2", [JSON.stringify(f), o.id]);
      }
      const keys = Object.keys(set);
      await t.run(`UPDATE ai_provider_connections SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(", ")}, updated_at=$${keys.length + 1} WHERE id=$${keys.length + 2} AND user_id=$${keys.length + 3}`, [...keys.map((k) => set[k]), now(), cid, user.id]);
    });
    await audit.log("connection_update", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: r.provider_id, fields: Object.keys(set) } });
    return view(await perms.ownConnection(user.id, cid));
  }
  /** SERVER-SIDE ONLY: the decrypted secret of a member's own connection. Never put the result in a response or a log. */
  async function secretOf(uid, cid) {
    perms.requireVault();
    const c = await db.get("SELECT * FROM ai_credentials WHERE connection_id=$1 AND user_id=$2", [cid, uid]);
    if (!c) return null;
    try { return vault.decrypt(c, aad(uid, cid)); }
    catch (e) { await audit.log("credential_unreadable", { actor: null, subject: uid, targetType: "connection", targetId: cid, meta: { reason: e.code || "decrypt_failed" } }); return null; }
  }
  /** the models THIS connection can use. Cached per connection (24 h); `refresh` re-reads the provider with the member's key (free). */
  async function models(user, cid, { refresh = false } = {}) {
    perms.requireVault(); await perms.requirePlus(user);
    const r = await perms.ownConnection(user.id, cid);
    const fresh = r.models_checked_at && clock() - Date.parse(r.models_checked_at) < MODELS_TTL && (await hasCache(user.id, cid));
    if (refresh || !fresh) {
      const key = await secretOf(user.id, cid);
      if (!key) throw fail(409, "needs_relink", MSG.needs_relink, { remedy: REMEDY.needs_relink });
      let listed;
      try { listed = await adapterOf(r.provider_id, key, { timeoutMs: 45000 }).models(); }
      catch (e) { await noteError(user.id, cid, e?.code || "internal_error"); throw mapErr(e); }
      await storeModels(user.id, cid, r.provider_id, listed);
    }
    const list = await cachedModels(user.id, cid);
    return { connection: cid, provider: r.provider_id, current: r.default_model || null, appSupports: registry.appSupports, checkedAt: (await perms.ownConnection(user.id, cid)).models_checked_at || null, models: list,
      estimateNote: list.some((m) => m.estimate) ? ESTIMATE_NOTE : "لا يعلن هذا المزوّد أسعاره في قائمة النماذج؛ لا نعرض تقديراً للتكلفة" };
  }
  async function setStatus(uid, cid, status) { await db.run("UPDATE ai_provider_connections SET status=$1, updated_at=$2 WHERE id=$3 AND user_id=$4", [status, now(), cid, uid]); }
  async function noteError(uid, cid, code) { await db.run("UPDATE ai_provider_connections SET last_error_code=$1, last_error_at=$2 WHERE id=$3 AND user_id=$4", [String(code).slice(0, 40), now(), cid, uid]).catch(() => { }); }
  async function touch(uid, cid) { await db.run("UPDATE ai_provider_connections SET last_used_at=$1, last_error_code=NULL, last_error_at=NULL, status=CASE WHEN status IN ('invalid','quota') THEN 'active' ELSE status END WHERE id=$2 AND user_id=$3", [now(), cid, uid]); }
  /** a provider answer that says the credential is no longer usable: an OAuth link → needs_relink; a pasted key → invalid */
  async function markBadCredential(uid, cid, method) { await setStatus(uid, cid, method === "oauth" ? "needs_relink" : "invalid"); }

  /* ---------- connection test (phase 2) ---------- */
  async function logCheck(uid, cid, pid, stage, ok, code, ms, modelKey, live) {
    await db.run("INSERT INTO ai_connection_checks(id,connection_id,user_id,provider_id,stage,ok,code,latency_ms,model_key,live,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [newId("aichk"), cid, uid, pid, stage, ok ? 1 : 0, code || null, ms == null ? null : Math.round(ms), modelKey || null, live ? 1 : 0, now()]).catch(() => { });
  }
  /**
   * @param {{ id: string }} user @param {string} cid
   * @param {{ model?: string, live?: boolean, consent?: boolean }} b  live=true sends ONE tiny request — only with consent=true
   */
  async function test(user, cid, b = {}) {
    perms.requireVault(); await perms.requirePlus(user);
    const r = await perms.ownConnection(user.id, cid), pid = r.provider_id, stages = [], t0 = clock();
    const wantLive = b.live === true;
    if (wantLive && b.consent !== true) throw fail(400, "consent_required", MSG.consent_required);
    if (wantLive) {
      const last = await db.get("SELECT created_at FROM ai_connection_checks WHERE connection_id=$1 AND user_id=$2 AND live=1 ORDER BY created_at DESC LIMIT 1", [cid, user.id]);
      if (last && clock() - Date.parse(last.created_at) < LIVE_COOLDOWN) throw fail(429, "cooldown", MSG.cooldown);
      const since = new Date(clock() - 864e5).toISOString();
      if (Number((await db.get("SELECT COUNT(*) AS n FROM ai_connection_checks WHERE user_id=$1 AND live=1 AND created_at >= $2", [user.id, since]))?.n || 0) >= LIVE_PER_DAY) throw fail(429, "daily_cap", MSG.daily_cap);
    }
    const model = cleanModel(b.model) || r.default_model || registry.def(pid)?.defaultModel || null;
    const done = async (ok, code) => {
      const ms = clock() - t0;
      await db.run("UPDATE ai_provider_connections SET last_check_at=$1, last_check_status=$2, last_check_code=$3, last_check_latency_ms=$4 WHERE id=$5 AND user_id=$6", [now(), ok ? "ok" : "fail", code || null, Math.round(ms), cid, user.id]);
      if (!ok && code && code !== "internal_error") await noteError(user.id, cid, code);
      if (ok && ["invalid", "quota"].includes(r.status)) await setStatus(user.id, cid, "active");
      if (!ok && code === "bad_key") await markBadCredential(user.id, cid, r.method);
      if (!ok && code === "expired") await setStatus(user.id, cid, "needs_relink");
      if (!ok && code === "quota") await setStatus(user.id, cid, "quota");
      await audit.log("connection_test", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: pid, ok, code: code || null, live: wantLive && ok !== null } });
      return { ok, code: code || null, message: code ? MSG[code] || MSG.provider_error : null, remedy: code ? REMEDY[code] || null : null, latencyMs: Math.round(ms), model, live: stages.some((s) => s.stage === "live" && !s.skipped), stages,
        ...(stages.some((s) => s.stage === "live" && !s.skipped) ? {} : { liveNote: "لم يُرسل أي طلب مدفوع. الاختبار الحي اختياري ويحتاج موافقتك." }) };
    };
    const stage = async (name, fn, { live = false } = {}) => {
      const s0 = clock();
      try { const v = await fn(); const ms = clock() - s0; stages.push({ stage: name, ok: true, latencyMs: Math.round(ms) }); await logCheck(user.id, cid, pid, name, true, null, ms, model, live); return { ok: true, v }; }
      catch (e) {
        const ms = clock() - s0, code = e instanceof registry.ProviderError ? e.code : e?.code && MSG[e.code] ? e.code : "internal_error";
        stages.push({ stage: name, ok: false, code, latencyMs: Math.round(ms), message: MSG[code] || MSG.provider_error, remedy: REMEDY[code] || null });
        await logCheck(user.id, cid, pid, name, false, code, ms, model, live); return { ok: false, code };
      }
    };
    // 1. stored credential + format (no network)
    const key = await secretOf(user.id, cid);
    const f = await stage("format", async () => { if (!key) throw Object.assign(new Error("x"), { code: "needs_relink" }); if (!registry.keyLooksValid(pid, key)) throw Object.assign(new Error("x"), { code: "key_format" }); });
    if (!f.ok) { if (f.code === "needs_relink") await setStatus(user.id, cid, "needs_relink"); return done(false, f.code); }
    let ad = null;
    // 2. key validity — the provider's free check (no tokens)
    const v = await stage("key", () => { ad = adapterOf(pid, key); return verifyKey(ad); });
    if (!v.ok) return done(false, v.code);
    if (v.v?.expiresAt) await setExpiry(user.id, cid, v.v.expiresAt);
    // 3. expiry (when the provider reports it)
    const exp = v.v?.expiresAt || r.expires_at;
    if (exp && Date.parse(exp) < clock()) { stages.push({ stage: "expiry", ok: false, code: "expired", message: MSG.expired, remedy: REMEDY.expired }); await logCheck(user.id, cid, pid, "expiry", false, "expired", 0, model, false); return done(false, "expired"); }
    if (v.v && v.v.limitRemaining != null && v.v.limitRemaining <= 0) { stages.push({ stage: "balance", ok: false, code: "quota", message: MSG.quota, remedy: REMEDY.quota }); await logCheck(user.id, cid, pid, "balance", false, "quota", 0, model, false); return done(false, "quota"); }
    // 4. model access — is the chosen model in THIS key's own list (free)
    const ml = await stage("model", async () => {
      const listed = await ad.models();
      await storeModels(user.id, cid, pid, listed);
      if (model && listed.length && !listed.some((m) => m.id === model)) throw new registry.ProviderError("model_not_found", 404);
      const row = model ? await modelRow(user.id, cid, model) : null;
      if (row && !row.available) throw new registry.ProviderError("model_not_found", 404);
    });
    if (!ml.ok) return done(false, ml.code);
    // 5. optional live request — ONLY with the member's explicit consent, never automatic, cooldown + daily cap
    if (!wantLive) { stages.push({ stage: "live", ok: null, skipped: true }); return done(true, null); }
    const lv = await stage("live", () => ad.chat([{ role: "user", content: "Reply with: OK" }], { maxTokens: 16, model }), { live: true });
    if (lv.ok) { await touch(user.id, cid); return done(true, null); }
    return done(false, lv.code);
  }

  /* ---------- OAuth PKCE (OpenRouter) ---------- */
  const TTL = 10 * 60e3;
  async function oauthStart(user, pid, req, { connectionId = null, external = false } = {}) {
    perms.requireVault(); await perms.requirePlus(user);
    const p = await providerOr404(pid);
    if (p.row.auth_type !== "oauth_pkce") throw fail(409, "use_key", "هذا المزوّد يُربط بمفتاح");
    let relink = null;
    if (connectionId) { relink = await perms.ownConnection(user.id, connectionId); if (relink.provider_id !== p.def.id || relink.method !== "oauth") throw fail(409, "bad_relink", "هذا الاتصال لا يُعاد ربطه بهذه الطريقة"); }
    // v2.191.1: "ext." marks a flow opened in the system browser (Pi Browser frames the app and openrouter.ai refuses frames),
    // so the callback answers with a small "linked, go back" page instead of redirecting into a signed-out app.
    const state = (external ? "ext." : "") + b64u(crypto.randomBytes(24)), verifier = b64u(crypto.randomBytes(48)), t = clock();
    await db.run("DELETE FROM ai_oauth_states WHERE expires_at < $1 OR user_id=$2", [new Date(t).toISOString(), user.id]);
    await db.run("INSERT INTO ai_oauth_states(state,user_id,provider_id,verifier_enc,expires_at,created_at,connection_id) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [state, user.id, p.def.id, vault.seal(verifier, `oauth|${user.id}|${state}`), new Date(t + TTL).toISOString(), new Date(t).toISOString(), relink?.id || null]);
    const u = new URL("https://openrouter.ai/auth");
    u.searchParams.set("callback_url", publicOrigin(req) + "/api/ai-core/oauth/" + p.def.id + "/callback");
    u.searchParams.set("code_challenge", b64u(crypto.createHash("sha256").update(verifier).digest()));
    u.searchParams.set("code_challenge_method", "S256");
    u.searchParams.set("state", state);
    return { url: u.toString(), expiresIn: TTL / 1000 };
  }
  /** @returns {Promise<{ ok: boolean, code?: string, connection?: string }>} */
  async function oauthFinish(pid, q) {
    const state = typeof q.state === "string" ? q.state.slice(0, 200) : "";
    if (q.error) { // the member cancelled or denied on the provider's page: the pending state is discarded
      if (state) { const row = await db.get("SELECT user_id FROM ai_oauth_states WHERE state=$1 AND provider_id=$2", [state, pid]); await db.run("DELETE FROM ai_oauth_states WHERE state=$1", [state]); if (row) await audit.log("oauth_denied", { actor: row.user_id, targetType: "provider", targetId: pid }); }
      return { ok: false, code: "denied" };
    }
    const code = typeof q.code === "string" ? q.code.slice(0, 400) : "";
    if (!code || !state) return { ok: false, code: "missing" };
    const row = await db.get("SELECT * FROM ai_oauth_states WHERE state=$1 AND provider_id=$2", [state, pid]);
    if (row) await db.run("DELETE FROM ai_oauth_states WHERE state=$1", [state]); // single use: a replayed code/state finds nothing
    if (!row || Date.parse(row.expires_at) < clock()) return { ok: false, code: "expired" };
    if (!vault.configured()) return { ok: false, code: "vault" };
    let verifier; try { verifier = vault.open(row.verifier_enc, `oauth|${row.user_id}|${state}`); } catch { return { ok: false, code: "expired" }; }
    let key = null;
    try {
      const r = await fetchImpl("https://openrouter.ai/api/v1/auth/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }), signal: AbortSignal.timeout(20000) });
      if (r.ok) key = String((await r.json())?.key || "") || null;
    } catch { key = null; }
    if (!key) return { ok: false, code: "exchange" };
    const u = await db.get("SELECT id FROM users WHERE id=$1", [row.user_id]); if (!u) return { ok: false, code: "user" };
    if (!(await perms.isPlus(u.id))) return { ok: false, code: "plus" };
    const existing = row.connection_id ? await db.get("SELECT * FROM ai_provider_connections WHERE id=$1 AND user_id=$2 AND provider_id=$3 AND method='oauth'", [row.connection_id, u.id, pid]) : null;
    if (existing) { // re-link: the same connection gets the new key; its id, label, default and conversations stay
      await db.tx(async (t) => {
        const has = await t.get("SELECT 1 AS x FROM ai_credentials WHERE connection_id=$1 AND user_id=$2", [existing.id, u.id]);
        await writeCredential(t, u.id, existing.id, key, { replace: !!has });
        await t.run("UPDATE ai_provider_connections SET status='active', expires_at=NULL, last_error_code=NULL, last_error_at=NULL, last_check_status=NULL, last_check_code=NULL, updated_at=$1 WHERE id=$2 AND user_id=$3", [now(), existing.id, u.id]);
      });
      await audit.log("oauth_relink", { actor: u.id, targetType: "connection", targetId: existing.id, meta: { provider: pid } });
      return { ok: true, connection: existing.id, relinked: true };
    }
    const cid = await insert(u.id, pid, "oauth", key, { model: registry.def(pid)?.defaultModel || null });
    await audit.log("oauth_link", { actor: u.id, targetType: "connection", targetId: cid, meta: { provider: pid } });
    return { ok: true, connection: cid };
  }
  return { list, view, createWithKey, replaceKey, remove, update, secretOf, models, test, setStatus, touch, noteError, markBadCredential, insert, oauthStart, oauthFinish, modelRow, hasCache, MSG, REMEDY, mapErr, aad, ESTIMATE_NOTE };
};
