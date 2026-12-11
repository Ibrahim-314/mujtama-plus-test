/* AI Core — one error vocabulary for every provider adapter (v2.189). Each adapter turns its provider's documented HTTP errors into
 * a stable code, so the member sees the real reason and a remedy, never the provider's raw text (which may echo input):
 *   bad_key          401 · Gemini 400 API_KEY_INVALID · a key reported as leaked/blocked                → «invalid key»
 *   quota            402 (DeepSeek / OpenRouter / Anthropic billing_error / Gemini Prepay depleted) · OpenAI 429
 *                    insufficient_quota|credit_balance_exhausted|*_spend_limit_* · Anthropic 400 spend limit or
 *                    429 enforced_spend_limit_reached · Gemini 403 billing / payment needed                 → «insufficient balance»
 *   permission       403 (key valid but not allowed: region, workspace, verification, guardrail)        → «missing permission»
 *   model_not_found  404 · 400 naming an unknown model                                                → «model unavailable»
 *   rate             429 (requests/tokens per minute or a daily quota)                                   → «rate limit»
 *   outage           500 · 502 · 503 · 504 · 529 (Anthropic overloaded) · 498 (Groq flex capacity)      → «provider outage»
 *   timeout          no answer in time · bad_request other 4xx · blocked safety block · provider_error anything else
 * Sources: docs/AI-PROVIDERS.md (official error pages, verified 2026-12-11). */
"use strict";
class ProviderError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status || 0; } }
const CODES = ["bad_key", "quota", "permission", "model_not_found", "rate", "outage", "timeout", "bad_request", "blocked", "provider_error"];
const QUOTA_RE = /insufficient[_ ]quota|exceeded your current quota|credit[_ ]balance|spend[_ ]limit|enforced_spend_limit_reached|insufficient[_ ]balance|payment[_ ]required|billing|prepay|out of credits|insufficient credits|outstanding balance|payment needed/i;
const BADKEY_RE = /api[_ ]?key[_ ]?invalid|api key not valid|invalid[_ ]api[_ ]key|incorrect api key|invalid x-api-key|reported as leaked|key (?:is|was) (?:revoked|disabled|expired)|invalid credentials|authentication/i;
const MODEL_RE = /model[^.]{0,60}(?:not found|does not exist|not exist|is not supported|unknown|invalid|retired|decommissioned)|unknown model|invalid model/i;
/** @param {number} status @param {string} text raw response body (never logged, only matched) */
function classify(status, text = "") {
  const t = String(text || "").slice(0, 4000);
  if (status === 401) return "bad_key";
  if (status === 402) return "quota";
  if (status === 403) return QUOTA_RE.test(t) ? "quota" : /leaked|blocked key|api key/i.test(t) && BADKEY_RE.test(t) ? "bad_key" : "permission";
  if (status === 404) return "model_not_found";
  if (status === 429) return QUOTA_RE.test(t) ? "quota" : "rate";
  if (status === 408) return "timeout";
  if (status === 498 || status === 529 || (status >= 500 && status <= 599)) return status === 504 ? "timeout" : "outage";
  if (status === 400 || status === 422) {
    if (BADKEY_RE.test(t)) return "bad_key";
    if (QUOTA_RE.test(t) || /failed_precondition|FAILED_PRECONDITION/.test(t)) return "quota";
    if (MODEL_RE.test(t)) return "model_not_found";
    return "bad_request";
  }
  return status >= 400 && status < 500 ? "bad_request" : "provider_error";
}
/** fetch wrapper used by every adapter: timeout → ProviderError("timeout"), network → provider_error, !ok → classify */
async function request(fetchImpl, url, init, timeoutMs) {
  let r;
  try { r = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) { throw new ProviderError(e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "provider_error"); }
  if (!r.ok) { const t = await r.text().catch(() => ""); throw new ProviderError(classify(r.status, t), r.status); }
  return r.json().catch(() => { throw new ProviderError("provider_error", r.status); });
}
module.exports = { ProviderError, classify, request, CODES };
