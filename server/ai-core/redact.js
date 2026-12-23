/* AI Core — redaction (v2.188). Used by lib/log.js (every log line), the AI audit logger and the error paths, so a provider
 * key, OAuth code, PKCE verifier or bearer token can never reach a log, an audit row or an error message. */
"use strict";
const SENSITIVE_FIELD = /(^|_|-)(key|apikey|api_key|secret|token|access_token|refresh_token|authorization|password|passwd|cookie|credential|credentials|verifier|code_verifier|ciphertext|plaintext|private)($|_|-)/i;
const PATTERNS = [
  /\bsk-ant-[A-Za-z0-9_-]{8,}/g, /\bsk-or-v1-[A-Za-z0-9_-]{8,}/g, /\bsk-[A-Za-z0-9_-]{16,}/g, /\bAIza[0-9A-Za-z_-]{20,}/g,
  /\bgsk_[0-9A-Za-z]{16,}/g, /\bxai-[0-9A-Za-z]{16,}/g, /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, /\bghp_[A-Za-z0-9]{20,}/g
];
const R = "[redacted]";
function redactString(s) {
  let out = String(s);
  for (const re of PATTERNS) out = out.replace(re, R);
  return out;
}
/** deep copy with sensitive fields and key-shaped strings replaced; depth-limited, cycle-safe */
function redact(v, depth = 0, seen = new WeakSet()) {
  if (v == null) return v;
  if (typeof v === "string") return redactString(v);
  if (typeof v !== "object") return v;
  if (depth > 6 || seen.has(v)) return "[…]";
  seen.add(v);
  if (v instanceof Error) return { message: redactString(v.message), code: /** @type {any} */ (v).code, stack: v.stack ? redactString(v.stack) : undefined };
  if (Array.isArray(v)) return v.slice(0, 100).map((x) => redact(x, depth + 1, seen));
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = SENSITIVE_FIELD.test(k) && x != null && x !== "" && typeof x !== "boolean" ? R : redact(x, depth + 1, seen);
  return out;
}
module.exports = { redact, redactString, SENSITIVE_FIELD };
