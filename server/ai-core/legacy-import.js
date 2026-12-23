/* AI Core — one-time import of the v2.77 «مركز الذكاء» links (ai_links_legacy, archived by migration 100) into the new vault.
 * Runs at boot when AI_VAULT_KEY is set; idempotent (ai_provider_connections.legacy_ref = '<user>|<provider>' is UNIQUE).
 * The old secret is opened with the old seal key (AIHUB_SEAL_KEY / PROVIDER_SEAL_KEY [+ _PREVIOUS] or the key kept in
 * notify_keys 'aihub_seal'), re-encrypted with AES-256-GCM under AI_VAULT_KEY, and the default provider / feature routing of
 * ai_link_prefs_legacy is carried over. A secret that cannot be opened becomes a connection in status needs_relink (no
 * credential) so the member sees it and re-links — nothing is invented. The legacy rows themselves are never modified. */
"use strict";
const crypto = require("node:crypto");
const P = require("../lib/providers");
const FEATURE_MAP = { chat: "chat", assistant: "assistant", digest: "digest", community: "community", search: "search", messages: "messages", studio: "studio" };

module.exports = async function legacyImport({ db, vault, registry, connections, audit, now, newId, secret, logger }) {
  if (!vault.configured()) return { skipped: "vault_not_configured" };
  const has = db.dialect === "postgres" ? !!(await db.get("SELECT to_regclass('public.ai_links_legacy') AS t"))?.t : !!(await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='ai_links_legacy'"));
  if (!has) return { skipped: "no_legacy" };
  const rows = await db.all("SELECT l.* FROM ai_links_legacy l JOIN users u ON u.id=l.user_id WHERE NOT EXISTS (SELECT 1 FROM ai_provider_connections c WHERE c.legacy_ref = l.user_id || '|' || l.provider)");
  if (!rows.length) return { imported: 0, relink: 0 };
  await registry.ensure();
  const keys = [];
  for (const k of [secret("AIHUB_SEAL_KEY"), secret("PROVIDER_SEAL_KEY"), secret("AIHUB_SEAL_KEY_PREVIOUS"), secret("PROVIDER_SEAL_KEY_PREVIOUS")]) if (k) keys.push(crypto.createHash("sha256").update("aihub|" + k).digest("base64url"));
  const stored = await db.get("SELECT value FROM notify_keys WHERE name='aihub_seal'").catch(() => null);
  if (stored?.value) keys.push(stored.value);
  const open = (s) => { for (const k of keys) { const v = P.unseal(k, s); if (v) return v; } return null; };
  const prefsOf = async (uid) => { const r = await db.get("SELECT * FROM ai_link_prefs_legacy WHERE user_id=$1", [uid]).catch(() => null); let f = {}; try { f = JSON.parse(r?.features || "{}") || {}; } catch { f = {}; } return { def: r?.default_provider || null, features: f }; };
  let imported = 0, relink = 0;
  for (const r of rows) {
    if (!registry.def(r.provider) || r.method === "siwc") continue;
    const pr = await prefsOf(r.user_id), ref = r.user_id + "|" + r.provider;
    const feats = Object.entries(pr.features).filter(([k, v]) => v === r.provider && FEATURE_MAP[k]).map(([k]) => FEATURE_MAP[k]);
    const key = open(r.secret);
    try {
      if (key) {
        await connections.insert(r.user_id, r.provider, r.method === "oauth" ? "oauth" : "api_key", key, { model: r.model || null, legacyRef: ref, isDefault: pr.def === r.provider ? true : null, features: feats });
        imported++;
      } else {
        const at = now();
        await db.run(`INSERT INTO ai_provider_connections(id,user_id,provider_id,label,method,status,default_model,is_default,features,legacy_ref,created_at,updated_at) VALUES($1,$2,$3,NULL,$4,'needs_relink',$5,0,$6,$7,$8,$8) ON CONFLICT (legacy_ref) DO NOTHING`,
          [newId("aiconn"), r.user_id, r.provider, r.method === "oauth" ? "oauth" : "api_key", r.model || null, JSON.stringify(feats), ref, at]);
        relink++;
      }
    } catch (e) { logger?.warn?.("ai legacy import: one link skipped", { provider: r.provider, err: e?.code || "error" }); }
  }
  await audit.log("legacy_import", { actor: null, subject: null, targetType: "system", targetId: "ai_links_legacy", meta: { imported, relink } });
  return { imported, relink };
};
