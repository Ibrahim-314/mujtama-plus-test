/* AI Core — adapter for every OpenAI-compatible endpoint (chat/completions + GET /models). Moved from lib/aihub-lib.js (v2.77).
 * Errors map to stable codes (bad_key, quota, rate, model_not_found, bad_request, timeout, provider_error) so the UI can say
 * something useful. The key travels only in the request headers to the provider; inputs and outputs are never logged. */
"use strict";
const CODES = { 400: "bad_request", 401: "bad_key", 403: "bad_key", 402: "quota", 404: "model_not_found", 429: "rate" };
class ProviderError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status || 0; } }
const HIDE = /embed|whisper|tts|dall-e|image|moderation|audio|transcri|realtime|guard|rerank/i;

/** @param {{ provider: any, key: string, model?: string, fetchImpl?: typeof fetch, timeoutMs?: number, referer?: string }} o */
function create({ provider: p, key, model, fetchImpl = fetch, timeoutMs = 45000, referer }) {
  const url = (path) => String(p.base || "").replace(/\/$/, "") + path;
  const headers = () => ({ "Content-Type": "application/json", Authorization: "Bearer " + key,
    ...(p.id === "anthropic" ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : {}),
    ...(p.id === "openrouter" ? { "HTTP-Referer": referer || "https://mujtama.plus", "X-Title": "Mujtama Plus" } : {}) });
  async function call(method, path, body) {
    let r;
    try { r = await fetchImpl(url(path), { method, headers: headers(), body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) }); }
    catch (e) { throw new ProviderError(e?.name === "TimeoutError" || e?.name === "AbortError" ? "timeout" : "provider_error"); }
    if (!r.ok) {
      let code = CODES[r.status] || "provider_error";
      if (r.status === 429 || r.status === 400) { const t = await r.text().catch(() => ""); if (/quota|insufficient|credit|billing|balance/i.test(t)) code = "quota"; else if (r.status === 400 && /api.?key|invalid.*key|unauthori/i.test(t)) code = "bad_key"; }
      throw new ProviderError(code, r.status);
    }
    return r.json().catch(() => { throw new ProviderError("provider_error", r.status); });
  }
  return {
    name: p.id, model: model || p.defaultModel,
    async models() {
      const j = await call("GET", p.models || "/models");
      return (Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : []).map((m) => ({
        id: String(m.id || m.name || "").replace(/^models\//, ""), name: String(m.display_name || m.name || m.id || "").replace(/^models\//, ""),
        free: p.id === "openrouter" ? /:free$/.test(String(m.id || "")) || (m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0) : undefined,
        ctx: Number(m.context_length || m.context_window || 0) || undefined
      })).filter((m) => m.id && !HIDE.test(m.id)).slice(0, 400);
    },
    async chat(messages, { maxTokens = 800, json = false, temperature = 0.4, model: m } = {}) {
      /* v2.188.1: Anthropic's OpenAI-compatibility layer answers 400 to response_format json_object (only json_schema + strict) and,
       * on Claude 4.7+, to any temperature below 1 (docs: platform.claude.com «OpenAI SDK compatibility»). For Anthropic the JSON
       * request stays in the prompt (every caller already asks for JSON in its text and parses leniently) and the provider default
       * temperature is used. Other providers unchanged. */
      const strictCompat = p.id === "anthropic";
      const j = await call("POST", "/chat/completions", { model: m || model || p.defaultModel, messages, max_tokens: maxTokens, ...(strictCompat ? {} : { temperature }), ...(json && !strictCompat ? { response_format: { type: "json_object" } } : {}) });
      return { text: String(j?.choices?.[0]?.message?.content ?? ""), model: j?.model || m || model, usage: { in: Number(j?.usage?.prompt_tokens) || 0, out: Number(j?.usage?.completion_tokens) || 0 } };
    }
  };
}
module.exports = { create, ProviderError };
