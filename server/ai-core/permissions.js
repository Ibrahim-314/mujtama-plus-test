/* AI Core — Permissions (v2.188). The server is the only authority:
 *   • auth: every member route is wrapped by ctx.requireUser (401)
 *   • Plus membership: AI use needs an ACTIVE Plus through the CURRENT membership system (services/membership.js isPlus →
 *     services/ai.js ai_subscriptions). No new AI subscription exists. Managing / deleting one's own keys and conversations stays
 *     open without Plus, so a lapsed member can always remove their data.
 *   • vault: no AI_VAULT_KEY → 503 vault_not_configured for anything that stores or reads a key
 *   • ownership: connections and conversations are read with `AND user_id=$me`; another member's id answers 404 (no enumeration)
 *   • admin: role admin only; admins never see a key value (no API returns one) */
"use strict";
const { HttpError } = require("../lib/core");
const fail = (status, code, msg, details) => Object.assign(new HttpError(status, msg, code), details ? { details } : {});
const MSG = {
  plus: "مركز الذكاء متاح لأعضاء Plus النشطين. استخدامك يكون بحسابك الخاص لدى المزوّد.",
  vault: "مركز الذكاء غير مفعّل بعد على الخادم (مفتاح التشفير غير مضبوط).",
  conn: "اربط حساب مزوّد ذكاء أولاً من مركز الذكاء."
};
module.exports = function createPermissions({ db, vault, membership, isPlusOverride }) {
  async function isPlus(uid) {
    if (typeof isPlusOverride === "function") return !!(await isPlusOverride(uid));
    try { return !!(await membership()?.isPlus?.(uid)); } catch { return false; }
  }
  return {
    MSG, fail, isPlus,
    requireVault() { if (!vault.configured()) throw fail(503, "vault_not_configured", MSG.vault); },
    async requirePlus(user) { if (!(await isPlus(user.id))) throw fail(402, "plus_required", MSG.plus, { upsell: { href: "#/membership" } }); },
    /** everything an AI request needs before a provider is called */
    async requireUse(user) { this.requireVault(); await this.requirePlus(user); },
    async ownConnection(uid, id) {
      const r = typeof id === "string" && id.length <= 80 ? await db.get("SELECT * FROM ai_provider_connections WHERE id=$1 AND user_id=$2", [id, uid]) : null;
      if (!r) throw fail(404, "connection_not_found", "الاتصال غير موجود");
      return r;
    },
    async ownConversation(uid, id) {
      const r = typeof id === "string" && id.length <= 80 ? await db.get("SELECT * FROM ai_conversations WHERE id=$1 AND user_id=$2", [id, uid]) : null;
      if (!r) throw fail(404, "conversation_not_found", "المحادثة غير موجودة");
      return r;
    },
    isAdmin: (u) => u?.role === "admin"
  };
};
