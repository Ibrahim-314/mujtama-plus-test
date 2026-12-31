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
const CODES = ["bad_key", "quota", "permission", "model_not_found", "rate", "outage", "timeout", "bad_request", "blocked", "provider_error", "cancelled"];
const QUOTA_RE = /insufficient[_ ]quota|exceeded your current quota|credit[_ ]balance|spend[_ ]limit|enforced_spend_limit_reached|insufficient[_ ]balance|payment[_ ]required|billing|prepay|out of credits|insufficient credits|outstanding balance|payment needed|openrouter_key_limit|openrouter_credits/i;
const BADKEY_RE = /api[_ ]?key[_ ]?invalid|api key not valid|invalid[_ ]api[_ ]key|incorrect api key|invalid x-api-key|reported as leaked|key (?:is|was) (?:revoked|disabled|expired)|invalid credentials|authentication/i;
const MODEL_RE = /model[^.]{0,60}(?:not found|does not exist|not exist|is not supported|unknown|invalid|retired|decommissioned)|unknown model|invalid model/i;
const BLOCKED_RE = /moderation|content[_ ]policy|safety[_ ]system/i; // matched words only (no provider code is assumed)
/** @param {number} status @param {string} text raw response body (never logged, only matched) */
function classify(status, text = "") {
  const t = String(text || "").slice(0, 4000);
  if (status === 401) return "bad_key";
  if (status === 402) return /openrouter_in_flight_budget/.test(t) ? "rate" : "quota"; // OpenRouter: in-flight budget is transient (Retry-After)
  if (status === 403) return QUOTA_RE.test(t) ? "quota" : /leaked|blocked key|api key/i.test(t) && BADKEY_RE.test(t) ? "bad_key" : "permission";
  if (status === 404) return "model_not_found";
  if (status === 429) return QUOTA_RE.test(t) ? "quota" : "rate";
  if (status === 408) return "timeout";
  if (status === 498 || status === 529 || (status >= 500 && status <= 599)) return status === 504 ? "timeout" : "outage";
  if (status === 400 || status === 422) {
    if (BADKEY_RE.test(t)) return "bad_key";
    if (QUOTA_RE.test(t) || /failed_precondition|FAILED_PRECONDITION/.test(t)) return "quota";
    if (MODEL_RE.test(t)) return "model_not_found";
    if (BLOCKED_RE.test(t)) return "blocked"; // v2.233: an image prompt refused by the provider's safety system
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
/* v2.190 (phase 3) — streaming. One reader for every provider's server-sent events (OpenAI-style chat chunks, Anthropic events,
 * Gemini ?alt=sse), as the SSE spec frames them: `event:` / `data:` lines, a blank line ends an event, multi-line data joined with
 * "\n", lines starting with ":" are comments (OpenRouter «: OPENROUTER PROCESSING», DeepSeek keep-alives) and only prove the
 * connection is alive. Errors BEFORE the stream starts are plain HTTP errors → classify(); errors mid-stream are events the adapter
 * maps itself. `signal` = the member pressed stop → ProviderError("cancelled"); no first byte in `firstByteMs` or a silence longer
 * than `idleMs` → ProviderError("timeout"). The body is always released (reader.cancel) so the provider connection closes. */
const STREAM_LIMIT_MS = 5 * 60e3;
async function* sse(fetchImpl, url, init, { signal, firstByteMs = 45000, idleMs = 60000, totalMs = STREAM_LIMIT_MS } = {}) {
  const ac = new AbortController();
  let why = null, timer = null;
  const stop = (w) => { if (!why) why = w; ac.abort(); };
  const arm = (ms, w) => { clearTimeout(timer); timer = setTimeout(() => stop(w), ms); };
  const onAbort = () => stop("cancelled");
  if (signal) { if (signal.aborted) throw new ProviderError("cancelled"); signal.addEventListener("abort", onAbort, { once: true }); }
  const total = setTimeout(() => stop("timeout"), totalMs);
  arm(firstByteMs, "timeout");
  let r, reader = null;
  try {
    try { r = await fetchImpl(url, { ...init, signal: ac.signal }); }
    catch { throw new ProviderError(why === "cancelled" ? "cancelled" : why === "timeout" ? "timeout" : "provider_error"); }
    if (!r.ok) { const t = await r.text().catch(() => ""); throw new ProviderError(why === "cancelled" ? "cancelled" : classify(r.status, t), r.status); }
    const ct = String(r.headers?.get?.("content-type") || "");
    if (/application\/json/i.test(ct) || !r.body) { // a provider that answered in one piece (or an error body with status 200)
      const t = await r.text().catch(() => { throw new ProviderError(why === "cancelled" ? "cancelled" : "provider_error"); });
      if (why) throw new ProviderError(why);
      yield { event: "json", data: t }; return;
    }
    reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "", ev = "", data = [];
    arm(idleMs, "timeout");
    for (;;) {
      let chunk;
      try { chunk = await reader.read(); }
      catch { throw new ProviderError(why === "cancelled" ? "cancelled" : why === "timeout" ? "timeout" : "provider_error"); }
      if (why) throw new ProviderError(why);
      if (chunk.done) break;
      arm(idleMs, "timeout");
      buf += dec.decode(chunk.value, { stream: true });
      let i;
      while ((i = buf.search(/\r\n|\r|\n/)) >= 0) {
        const line = buf.slice(0, i), nl = buf[i] === "\r" && buf[i + 1] === "\n" ? 2 : 1;
        buf = buf.slice(i + nl);
        if (line === "") { if (data.length) yield { event: ev || "message", data: data.join("\n") }; ev = ""; data = []; continue; }
        if (line[0] === ":") { yield { event: "comment", data: "" }; continue; }
        const c = line.indexOf(":"), field = c < 0 ? line : line.slice(0, c), val = c < 0 ? "" : line.slice(c + 1).replace(/^ /, "");
        if (field === "event") ev = val; else if (field === "data") data.push(val);
      }
    }
    buf += dec.decode();
    if (buf.trim()) { const c = buf.indexOf(":"); if (c > 0 && buf.slice(0, c) === "data") data.push(buf.slice(c + 1).replace(/^ /, "")); }
    if (data.length) yield { event: ev || "message", data: data.join("\n") };
    if (why) throw new ProviderError(why);
  } finally {
    clearTimeout(timer); clearTimeout(total);
    if (signal) signal.removeEventListener("abort", onAbort);
    if (reader) { try { await reader.cancel(); } catch { /* closed */ } }
    else if (r?.body && !r.bodyUsed) { try { await r.body.cancel(); } catch { /* closed */ } }
    ac.abort(); // the provider connection is closed whatever happened (stop, error, done)
  }
}
const jsonOr = (s) => { try { return JSON.parse(s); } catch { return null; } };
module.exports = { ProviderError, classify, request, CODES, sse, jsonOr, STREAM_LIMIT_MS };
