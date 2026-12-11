/* AI Core — vault key rotation (v2.189, phase 2). A SAFE re-encryption of the members' stored provider keys from an older
 * AI_VAULT_KEY to the current one, without breaking any connection:
 *   1. Deploy with the NEW key in AI_VAULT_KEY (AI_VAULT_KEY_VERSION + 1) and the OLD key in AI_VAULT_KEY_PREVIOUS
 *      (+ AI_VAULT_KEY_PREVIOUS_VERSION). From that moment new keys are written with the new key and old ones still open
 *      (vault.decrypt looks the key up by the key_id stored on each row) — nothing breaks even if step 2 never runs.
 *   2. plan()      counts rows per key_id/version and how many are stale and can / cannot be opened (no writes)
 *      dryRun()    opens + re-seals every stale row in memory and checks the round trip (no writes)
 *      backup()    writes the ENCRYPTED rows (ciphertext/iv/tag/key_id/key_version — never plaintext) to a JSON file + sha256
 *      apply()     re-encrypts row by row, each in its own transaction, guarded by `AND key_id=<old>` so a concurrent change
 *                  is never overwritten; every new ciphertext is decrypted again before it is written
 *      restore()   puts the backed-up encrypted columns back (rows that still exist), e.g. if the new key must be withdrawn
 *   3. When plan() shows 0 stale rows, AI_VAULT_KEY_PREVIOUS can be removed.
 * PKCE states (ai_oauth_states) live 10 minutes and are not rotated. The CLI is server/scripts/ai-vault-rotate.js; it refuses
 * --apply without --backup and an explicit confirmation flag. NEVER run it on production without the owner's decision;
 * this release does not run it anywhere but tests. Nothing here logs or returns a key. */
"use strict";
const crypto = require("node:crypto");
const aad = (r) => `ai_credential|${r.user_id}|${r.connection_id}`;

async function plan(db, vault) {
  const rows = await db.all("SELECT id, connection_id, user_id, ciphertext, iv, tag, key_id, key_version FROM ai_credentials");
  const byKey = {}; let stale = 0, openable = 0, unopenable = 0;
  for (const r of rows) {
    const k = `${r.key_id}@v${r.key_version}`; byKey[k] = (byKey[k] || 0) + 1;
    if (!vault.stale(r)) continue;
    stale++;
    try { vault.decrypt(r, aad(r)); openable++; } catch { unopenable++; }
  }
  return { total: rows.length, current: vault.status().keyId, currentVersion: vault.status().keyVersion, byKey, stale, openable, unopenable };
}
async function dryRun(db, vault) {
  const rows = (await db.all("SELECT id, connection_id, user_id, ciphertext, iv, tag, key_id, key_version FROM ai_credentials")).filter((r) => vault.stale(r));
  let ok = 0; const failed = [];
  for (const r of rows) {
    try { const p = vault.decrypt(r, aad(r)), e = vault.encrypt(p, aad(r)); if (vault.decrypt({ ...e, key_id: e.keyId }, aad(r)) !== p) throw new Error("roundtrip"); ok++; }
    catch { failed.push(r.id); }
  }
  return { stale: rows.length, wouldRotate: ok, failed };
}
async function backup(db) {
  const rows = await db.all("SELECT id, connection_id, user_id, ciphertext, iv, tag, key_id, key_version, masked_tail FROM ai_credentials ORDER BY id");
  const body = JSON.stringify({ kind: "ai_credentials_encrypted_backup", at: new Date().toISOString(), rows });
  return { json: body, sha256: crypto.createHash("sha256").update(body).digest("hex"), count: rows.length };
}
async function apply(db, vault, { now = () => new Date().toISOString() } = {}) {
  const rows = (await db.all("SELECT id, connection_id, user_id, ciphertext, iv, tag, key_id, key_version FROM ai_credentials")).filter((r) => vault.stale(r));
  let rotated = 0; const failed = [];
  for (const r of rows) {
    try {
      const p = vault.decrypt(r, aad(r)), e = vault.encrypt(p, aad(r));
      if (vault.decrypt({ ...e, key_id: e.keyId }, aad(r)) !== p) throw new Error("roundtrip");
      const res = await db.tx(async (t) => t.run("UPDATE ai_credentials SET ciphertext=$1, iv=$2, tag=$3, key_id=$4, key_version=$5, rotated_at=$6 WHERE id=$7 AND key_id=$8",
        [e.ciphertext, e.iv, e.tag, e.keyId, e.keyVersion, now(), r.id, r.key_id]));
      if (res && res.changes === 0) failed.push(r.id); else rotated++;
    } catch { failed.push(r.id); }
  }
  return { stale: rows.length, rotated, failed };
}
async function restore(db, json) {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  if (data?.kind !== "ai_credentials_encrypted_backup" || !Array.isArray(data.rows)) throw new Error("not an ai_credentials backup");
  let restored = 0;
  for (const r of data.rows) {
    const res = await db.run("UPDATE ai_credentials SET ciphertext=$1, iv=$2, tag=$3, key_id=$4, key_version=$5 WHERE id=$6 AND connection_id=$7 AND user_id=$8", [r.ciphertext, r.iv, r.tag, r.key_id, r.key_version, r.id, r.connection_id, r.user_id]);
    if (res?.changes) restored++;
  }
  return { restored, inBackup: data.rows.length };
}
module.exports = { plan, dryRun, backup, apply, restore };
