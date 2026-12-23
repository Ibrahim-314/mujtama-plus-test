/* AI Core — Audit Logger (v2.188). Sensitive and admin AI operations → ai_audit_logs (metadata redacted, never a secret) and the
 * app's tamper-evident audit chain (ctx.audit). Actions: connection_create / connection_key_replace / connection_delete /
 * connection_update / oauth_link / provider_toggle / legacy_import / vault_unavailable … Best effort: an audit failure never
 * breaks the member's action, and is logged without the metadata. */
"use strict";
const { redact } = require("./redact");
module.exports = function createAudit({ db, now, newId, appAudit, logger }) {
  async function log(action, { actor = null, subject = null, targetType = null, targetId = null, meta = null } = {}) {
    try {
      const safe = meta ? JSON.stringify(redact(meta)).slice(0, 2000) : null;
      await db.run("INSERT INTO ai_audit_logs(id,actor_id,subject_user_id,action,target_type,target_id,meta,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [newId("aiaud"), actor, subject || actor, action, targetType, targetId, safe, now()]);
      try { appAudit?.("ai_core_" + action, targetId || subject || actor, safe, actor); } catch { /* best effort */ }
    } catch (e) { logger?.warn?.("ai audit write failed", { action, err: e?.message }); }
  }
  /** a member's own AI audit trail (never another member's) */
  const forUser = (uid, limit = 50) => db.all("SELECT action, target_type, target_id, created_at FROM ai_audit_logs WHERE subject_user_id=$1 ORDER BY created_at DESC LIMIT $2", [uid, Math.min(200, limit)]);
  return { log, forUser };
};
