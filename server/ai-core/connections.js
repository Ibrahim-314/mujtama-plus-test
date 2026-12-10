/* AI Core — Provider Connections (v2.188). A member links THEIR OWN provider account; several connections per provider are allowed
 * (e.g. a personal and a work key). Each connection's secret is one ai_credentials row encrypted by the vault (AAD binds it to the
 * member and the connection). After saving, only a masked tail (••••ab12), the provider and the dates ever leave the server.
 *   • API key: shape check, then a live check against the provider (GET /models) with that key before anything is stored.
 *   • OpenRouter: official OAuth PKCE (S256). The verifier is stored encrypted, the state is single use and expires in 10 min.
 *   • delete removes the credential with the connection (FK cascade + an explicit delete); replace re-encrypts a new key in place. */
"use strict";
const crypto = require("node:crypto");
const { mask } = require("./vault");

const MAX_PER_MEMBER = 20;
const b64u = (buf) => Buffer.from(buf).toString("base64url");
const FEATURE_RE = /^[a-z_]{2,30}$/;

module.exports = function createConnections({ db, vault, registry, perms, audit, now, newId, fetchImpl, clock, publicOrigin }) {
  const { fail } = perms;
  const aad = (uid, cid) => `ai_credential|${uid}|${cid}`;
  const parse = (v, d) => { if (v && typeof v === "object") return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
  const cleanKey = (k) => String(k || "").trim().replace(/^Bearer\s+/i, "").replace(/\s+/g, "");
  const MSG = {
    bad_key: "المفتاح غير صحيح أو أُلغي. أنشئ مفتاحاً جديداً من صفحة المزوّد.", quota: "انتهى رصيدك أو حدّك لدى المزوّد.",
    rate: "طلبات كثيرة على حسابك لدى المزوّد الآن. انتظر قليلاً.", model_not_found: "هذا النموذج غير متاح في حسابك.",
    timeout: "تأخّر رد المزوّد. أعد المحاولة.", bad_request: "رفض المزوّد الطلب.", provider_error: "تعذّر الوصول إلى المزوّد الآن."
  };
  const mapErr = (e) => (e instanceof registry.ProviderError ? fail(e.code === "bad_key" ? 400 : e.code === "rate" ? 429 : 502, e.code, MSG[e.code] || MSG.provider_error) : e);

  async function view(r) {
    const c = await db.get("SELECT masked_tail, created_at, rotated_at, key_version FROM ai_credentials WHERE connection_id=$1", [r.id]);
    return { id: r.id, provider: r.provider_id, label: r.label || null, method: r.method, status: r.status, defaultModel: r.default_model || null,
      isDefault: !!Number(r.is_default), features: parse(r.features, []), masked: c?.masked_tail || null, hasCredential: !!c,
      createdAt: r.created_at, updatedAt: r.updated_at, keyUpdatedAt: c?.rotated_at || c?.created_at || null, lastUsedAt: r.last_used_at || null };
  }
  async function list(uid) {
    const rows = await db.all("SELECT * FROM ai_provider_connections WHERE user_id=$1 ORDER BY is_default DESC, created_at", [uid]);
    const out = []; for (const r of rows) out.push(await view(r)); return out;
  }
  async function providerOr404(pid, { needEnabled = true } = {}) {
    const p = await registry.provider(pid); if (!p) throw fail(404, "provider_not_found", "مزوّد غير معروف");
    if (needEnabled && !Number(p.row.enabled)) throw fail(403, "provider_disabled", "هذا المزوّد موقوف مؤقتاً من الإدارة");
    if (p.row.auth_type === "oauth_pending") throw fail(409, "provider_pending", "بانتظار موافقة المزوّد — نفعّله فور وصولها");
    return p;
  }
  async function writeCredential(t, uid, cid, key, { replace = false } = {}) {
    const e = vault.encrypt(key, aad(uid, cid)), at = now();
    if (replace) await t.run("UPDATE ai_credentials SET ciphertext=$1, iv=$2, tag=$3, key_id=$4, key_version=$5, masked_tail=$6, rotated_at=$7 WHERE connection_id=$8 AND user_id=$9", [e.ciphertext, e.iv, e.tag, e.keyId, e.keyVersion, mask(key), at, cid, uid]);
    else await t.run("INSERT INTO ai_credentials(id,connection_id,user_id,kind,ciphertext,iv,tag,key_id,key_version,masked_tail,created_at) VALUES($1,$2,$3,'api_key',$4,$5,$6,$7,$8,$9,$10)", [newId("aicred"), cid, uid, e.ciphertext, e.iv, e.tag, e.keyId, e.keyVersion, mask(key), at]);
  }
  /** insert a connection + its encrypted credential atomically; first connection of a member becomes the default */
  async function insert(uid, pid, method, key, { label = null, model = null, legacyRef = null, isDefault = null, features = [] } = {}) {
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
    return cid;
  }
  const cleanLabel = (v) => (typeof v === "string" ? [...v.trim()].filter((ch) => ch.charCodeAt(0) >= 32 && ch !== "<" && ch !== ">").join("").slice(0, 60) || null : null);
  const cleanModel = (v) => { const m = typeof v === "string" ? v.trim() : ""; if (!m) return null; if (m.length > 200 || !/^[\w./:@+-]+$/.test(m)) throw fail(400, "bad_model", "اسم النموذج غير صالح"); return m; };

  async function createWithKey(user, b, { verify = true } = {}) {
    perms.requireVault(); await perms.requirePlus(user);
    const p = await providerOr404(b.provider);
    if (p.row.auth_type !== "api_key") throw fail(409, "use_oauth", "هذا المزوّد يُربط بضغطة واحدة");
    const key = cleanKey(b.key);
    if (!registry.keyLooksValid(p.def.id, key)) throw fail(400, "key_format", `هذا لا يبدو مفتاح ${p.def.name}. انسخه كاملاً من صفحة المزوّد.`);
    const label = cleanLabel(b.label), wanted = cleanModel(b.model);
    let model = wanted || p.def.defaultModel || null;
    if (verify) {
      let list;
      try { list = await registry.adapter(p.def.id, key, { fetchImpl, timeoutMs: 20000 }).models(); } catch (e) { throw mapErr(e); }
      if (!wanted || !list.some((m) => m.id === wanted)) model = list.find((m) => m.id === p.def.defaultModel)?.id || list[0]?.id || p.def.defaultModel || null;
    }
    const cid = await insert(user.id, p.def.id, "api_key", key, { label, model });
    await audit.log("connection_create", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: p.def.id, method: "api_key" } });
    return view(await db.get("SELECT * FROM ai_provider_connections WHERE id=$1", [cid]));
  }
  async function replaceKey(user, cid, b, { verify = true } = {}) {
    perms.requireVault();
    const r = await perms.ownConnection(user.id, cid);
    if (r.method !== "api_key") throw fail(409, "use_oauth", "أعد الربط بضغطة واحدة لهذا المزوّد");
    const key = cleanKey(b.key);
    if (!registry.keyLooksValid(r.provider_id, key)) throw fail(400, "key_format", "هذا لا يبدو مفتاحاً صالحاً لهذا المزوّد");
    if (verify) { try { await registry.adapter(r.provider_id, key, { fetchImpl, timeoutMs: 20000 }).models(); } catch (e) { throw mapErr(e); } }
    await db.tx(async (t) => {
      const has = await t.get("SELECT 1 AS x FROM ai_credentials WHERE connection_id=$1 AND user_id=$2", [cid, user.id]);
      await writeCredential(t, user.id, cid, key, { replace: !!has });
      await t.run("UPDATE ai_provider_connections SET status='active', updated_at=$1 WHERE id=$2 AND user_id=$3", [now(), cid, user.id]);
    });
    await audit.log("connection_key_replace", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: r.provider_id } });
    return view(await perms.ownConnection(user.id, cid));
  }
  async function remove(user, cid) {
    const r = await perms.ownConnection(user.id, cid);
    await db.tx(async (t) => {
      await t.run("DELETE FROM ai_credentials WHERE connection_id=$1 AND user_id=$2", [cid, user.id]);
      await t.run("UPDATE ai_conversations SET connection_id=NULL WHERE connection_id=$1 AND user_id=$2", [cid, user.id]);
      await t.run("DELETE FROM ai_provider_connections WHERE id=$1 AND user_id=$2", [cid, user.id]);
      if (Number(r.is_default)) { const next = await t.get("SELECT id FROM ai_provider_connections WHERE user_id=$1 ORDER BY created_at LIMIT 1", [user.id]); if (next) await t.run("UPDATE ai_provider_connections SET is_default=1 WHERE id=$1", [next.id]); }
    });
    await audit.log("connection_delete", { actor: user.id, targetType: "connection", targetId: cid, meta: { provider: r.provider_id } });
    return { ok: true, removed: true };
  }
  async function update(user, cid, b) {
    const r = await perms.ownConnection(user.id, cid), set = {};
    if (b.label !== undefined) set.label = cleanLabel(b.label);
    if (b.defaultModel !== undefined) set.default_model = cleanModel(b.defaultModel);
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
  async function models(user, cid) {
    perms.requireVault(); await perms.requirePlus(user);
    const r = await perms.ownConnection(user.id, cid), key = await secretOf(user.id, cid);
    if (!key) throw fail(409, "needs_relink", "أعد ربط هذا الاتصال");
    try { const list = await registry.adapter(r.provider_id, key, { fetchImpl }).models(); return { connection: cid, provider: r.provider_id, current: r.default_model || null, models: list }; }
    catch (e) { throw mapErr(e); }
  }
  async function setStatus(uid, cid, status) { await db.run("UPDATE ai_provider_connections SET status=$1, updated_at=$2 WHERE id=$3 AND user_id=$4", [status, now(), cid, uid]); }
  async function touch(uid, cid) { await db.run("UPDATE ai_provider_connections SET last_used_at=$1, status=CASE WHEN status IN ('invalid','quota') THEN 'active' ELSE status END WHERE id=$2 AND user_id=$3", [now(), cid, uid]); }

  /* ---------- OAuth PKCE (OpenRouter) ---------- */
  const TTL = 10 * 60e3;
  async function oauthStart(user, pid, req) {
    perms.requireVault(); await perms.requirePlus(user);
    const p = await providerOr404(pid);
    if (p.row.auth_type !== "oauth_pkce") throw fail(409, "use_key", "هذا المزوّد يُربط بمفتاح");
    const state = b64u(crypto.randomBytes(24)), verifier = b64u(crypto.randomBytes(48)), t = clock();
    await db.run("DELETE FROM ai_oauth_states WHERE expires_at < $1 OR user_id=$2", [new Date(t).toISOString(), user.id]);
    await db.run("INSERT INTO ai_oauth_states(state,user_id,provider_id,verifier_enc,expires_at,created_at) VALUES($1,$2,$3,$4,$5,$6)",
      [state, user.id, p.def.id, vault.seal(verifier, `oauth|${user.id}|${state}`), new Date(t + TTL).toISOString(), new Date(t).toISOString()]);
    const u = new URL("https://openrouter.ai/auth");
    u.searchParams.set("callback_url", publicOrigin(req) + "/api/ai-core/oauth/" + p.def.id + "/callback");
    u.searchParams.set("code_challenge", b64u(crypto.createHash("sha256").update(verifier).digest()));
    u.searchParams.set("code_challenge_method", "S256");
    u.searchParams.set("state", state);
    return { url: u.toString(), expiresIn: TTL / 1000 };
  }
  /** @returns {Promise<{ ok: boolean, code?: string, connection?: string }>} */
  async function oauthFinish(pid, q) {
    if (q.error) return { ok: false, code: "denied" };
    const code = typeof q.code === "string" ? q.code.slice(0, 400) : "", state = typeof q.state === "string" ? q.state.slice(0, 200) : "";
    if (!code || !state) return { ok: false, code: "missing" };
    const row = await db.get("SELECT * FROM ai_oauth_states WHERE state=$1 AND provider_id=$2", [state, pid]);
    if (row) await db.run("DELETE FROM ai_oauth_states WHERE state=$1", [state]); // single use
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
    const cid = await insert(u.id, pid, "oauth", key, { model: registry.def(pid)?.defaultModel || null });
    await audit.log("oauth_link", { actor: u.id, targetType: "connection", targetId: cid, meta: { provider: pid } });
    return { ok: true, connection: cid };
  }
  return { list, view, createWithKey, replaceKey, remove, update, secretOf, models, setStatus, touch, insert, oauthStart, oauthFinish, MSG, mapErr, aad };
};
