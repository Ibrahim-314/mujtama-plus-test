"use strict";
/* v2.214 (security phase 1): webhook signing secrets are stored encrypted (AES-256-GCM), never as plain text.
 *   Key       WEBHOOK_SECRET_KEY (or WEBHOOK_SECRET_KEY_FILE), base64url/base64/hex of 32 bytes, kept OUT of the database
 *             (host environment / secrets file). Rotation: put the new key in WEBHOOK_SECRET_KEY and the old one in
 *             WEBHOOK_SECRET_KEY_PREVIOUS; values sealed with the old key still open, and are re-sealed with the new key on use.
 *   Format    "whk1:<kid>:<iv>:<tag>:<ciphertext>" (base64url). kid = first 12 hex of sha256(key) picks the key; the webhook id
 *             is bound as AAD, so a ciphertext copied onto another webhook row does not open.
 *   No key    in production: nothing is sealed or opened (503 / delivery refused). Outside production: an ephemeral key for
 *             this process only (dev and tests; secrets do not survive a restart) — never a fixed key in the code.
 *   Tampered / unknown kid → open() throws; a delivery is refused, never signed with a guess. */
const crypto = require("node:crypto");
const { secretSet } = require("./secrets");

const PREFIX = "whk1:";
function parseKey(s) {
  const t = String(s || "").trim(); if (!t) return null;
  for (const enc of ["base64url", "base64", "hex"]) { try { const b = Buffer.from(t, enc); if (b.length === 32) return b; } catch { /* next */ } }
  return null;
}
const kidOf = (k) => crypto.createHash("sha256").update(k).digest("hex").slice(0, 12);
let ephemeral = null;
function keys(env = process.env) {
  const names = ["WEBHOOK_SECRET_KEY"];
  const raw = env === process.env ? secretSet(names[0]) : [env.WEBHOOK_SECRET_KEY, env.WEBHOOK_SECRET_KEY_PREVIOUS].filter(Boolean);
  const list = raw.map(parseKey);
  if (raw.length && list.some((k) => !k)) throw Object.assign(new Error("WEBHOOK_SECRET_KEY must be 32 bytes (base64url, base64 or hex)"), { code: "webhook_key_invalid" });
  if (list.length) return list;
  if (env.NODE_ENV === "production") return [];
  return [(ephemeral ||= crypto.randomBytes(32))];
}
const unavailable = () => Object.assign(new Error("webhook secret key not configured"), { code: "webhook_key_missing" });
function seal(plain, aad, env) {
  const [k] = keys(env); if (!k) throw unavailable();
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", k, iv); c.setAAD(Buffer.from(String(aad)));
  const ct = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return PREFIX + [kidOf(k), iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(":");
}
const isSealed = (v) => typeof v === "string" && v.startsWith(PREFIX);
/** → { plain, stale } (stale: sealed with a previous key, re-seal it). Throws on a missing key, unknown kid or tampering. */
function open(sealed, aad, env) {
  if (!isSealed(sealed)) throw Object.assign(new Error("webhook secret is not sealed"), { code: "webhook_secret_plain" });
  const ks = keys(env); if (!ks.length) throw unavailable();
  const [kid, iv, tag, ct] = sealed.slice(PREFIX.length).split(":");
  const i = ks.findIndex((k) => kidOf(k) === kid);
  if (i < 0) throw Object.assign(new Error("webhook secret sealed with an unknown key"), { code: "webhook_key_unknown" });
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", ks[i], Buffer.from(iv, "base64url")); d.setAAD(Buffer.from(String(aad))); d.setAuthTag(Buffer.from(tag, "base64url"));
    return { plain: Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8"), stale: i > 0 };
  } catch { throw Object.assign(new Error("webhook secret failed authentication"), { code: "webhook_secret_tampered" }); }
}
module.exports = { seal, open, isSealed, keys, PREFIX, _resetEphemeral: () => { ephemeral = null; } };
