/* AI Core — Secure Credential Vault (v2.188).
 * AES-256-GCM (node:crypto) with a master key from the environment ONLY:
 *   AI_VAULT_KEY            32 bytes, base64 (or AI_VAULT_KEY_FILE — lib/secrets.js)
 *   AI_VAULT_KEY_VERSION    integer, default 1 (stored per row with key_id → future rotation)
 *   AI_VAULT_KEY_PREVIOUS   the previous key during a rotation window (decrypt only), AI_VAULT_KEY_PREVIOUS_VERSION
 * There is NO fallback key: without a valid AI_VAULT_KEY the vault refuses to encrypt or decrypt (configured() = false) and
 * every endpoint that needs it answers 503 vault_not_configured. Each ciphertext is bound to its row with AAD
 * (`<purpose>|<user id>|<row id>`), so a ciphertext copied onto another member's row does not decrypt.
 * Plaintext never leaves this module except to the caller on the server; nothing here logs. */
"use strict";
const crypto = require("node:crypto");

class VaultError extends Error { constructor(code) { super(code); this.code = code; } }

function decodeKey(v) {
  if (!v || typeof v !== "string") return null;
  const s = v.trim();
  let buf = null;
  try { buf = Buffer.from(s, /^[A-Za-z0-9_-]+$/.test(s) && !/[+/=]/.test(s) ? "base64url" : "base64"); } catch { buf = null; }
  return buf && buf.length === 32 ? buf : null;
}
const keyIdOf = (buf) => crypto.createHash("sha256").update("mp-ai-vault|").update(buf).digest("hex").slice(0, 12);

/** @param {{ env?: Record<string,string|undefined>, secret?: (name: string) => string|null|undefined }} [o] */
function createVault(o = {}) {
  const env = o.env || process.env;
  const read = (k) => (o.secret ? o.secret(k) : env[k]) ?? env[k] ?? null;
  const cur = decodeKey(read("AI_VAULT_KEY"));
  const curVer = Number.isInteger(+env.AI_VAULT_KEY_VERSION) && +env.AI_VAULT_KEY_VERSION > 0 ? +env.AI_VAULT_KEY_VERSION : 1;
  const prev = decodeKey(read("AI_VAULT_KEY_PREVIOUS"));
  const prevVer = Number.isInteger(+env.AI_VAULT_KEY_PREVIOUS_VERSION) && +env.AI_VAULT_KEY_PREVIOUS_VERSION > 0 ? +env.AI_VAULT_KEY_PREVIOUS_VERSION : Math.max(1, curVer - 1);
  const keys = new Map();
  if (cur) keys.set(keyIdOf(cur), { key: cur, version: curVer });
  if (prev && (!cur || !prev.equals(cur))) keys.set(keyIdOf(prev), { key: prev, version: prevVer });
  const curId = cur ? keyIdOf(cur) : null;
  const misconfigured = !!read("AI_VAULT_KEY") && !cur; // set, but not 32 bytes of base64

  const aadOf = (aad) => Buffer.from(String(aad || ""), "utf8");
  return {
    configured: () => !!cur,
    /** safe status for admins / clients: never the key */
    status: () => ({ configured: !!cur, keyVersion: cur ? curVer : null, keyId: curId, rotation: keys.size > 1, misconfigured }),
    /** @returns {{ ciphertext: string, iv: string, tag: string, keyId: string, keyVersion: number }} */
    encrypt(plain, aad) {
      if (!cur) throw new VaultError("vault_not_configured");
      if (typeof plain !== "string" || !plain) throw new VaultError("bad_input");
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv("aes-256-gcm", cur, iv);
      c.setAAD(aadOf(aad));
      const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
      return { ciphertext: ct.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), keyId: curId, keyVersion: curVer };
    },
    /** @param {{ ciphertext: string, iv: string, tag: string, key_id?: string, keyId?: string }} row */
    decrypt(row, aad) {
      if (!cur && !prev) throw new VaultError("vault_not_configured");
      const k = keys.get(row.key_id || row.keyId);
      if (!k) throw new VaultError("key_unavailable");
      try {
        const d = crypto.createDecipheriv("aes-256-gcm", k.key, Buffer.from(row.iv, "base64"));
        d.setAAD(aadOf(aad));
        d.setAuthTag(Buffer.from(row.tag, "base64"));
        return Buffer.concat([d.update(Buffer.from(row.ciphertext, "base64")), d.final()]).toString("utf8");
      } catch { throw new VaultError("decrypt_failed"); }
    },
    /** true when the row was written with an older key (rotation can re-encrypt it) */
    stale: (row) => !!cur && (row.key_id || row.keyId) !== curId,
    /** compact form for short secrets kept in one column (e.g. the PKCE verifier) */
    seal(plain, aad) { const e = this.encrypt(plain, aad); return [e.keyId, e.iv, e.tag, e.ciphertext].join("."); },
    open(sealed, aad) { const [keyId, iv, tag, ciphertext] = String(sealed || "").split("."); return this.decrypt({ keyId, iv, tag, ciphertext }, aad); }
  };
}
/** ••••ab12 — the only form of a key that ever leaves the server */
const mask = (k) => { const s = String(k || ""); return s.length >= 8 ? "••••" + s.slice(-4) : "••••"; };

module.exports = { createVault, mask, VaultError, decodeKey };
