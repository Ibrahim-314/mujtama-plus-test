/* AI Core — native Anthropic Messages API adapter (v2.189). Not the OpenAI-compatibility layer. Documented at
 * https://platform.claude.com/docs (verified 2026-12-11, details in docs/AI-PROVIDERS.md):
 *   base     https://api.anthropic.com/v1
 *   auth     `x-api-key: <key>` (Anthropic: send ONE of Authorization: Bearer / x-api-key, not both) + `anthropic-version: 2026-10-21`
 *            (the current version; it removes temperature/top_p/top_k, so none is sent)
 *   models   GET /models?limit=1000[&after_id=…] → { data: [{ id, display_name, capabilities{ image_input, pdf_input,
 *            structured_outputs, … }, lifecycle: active|deprecated|retired, max_input_tokens }], has_more, last_id }
 *            Capabilities are read from the list itself (never from a model's name). Retired models are not listed by default.
 *   chat     POST /messages { model, max_tokens, system, messages: [{ role: user|assistant, content }] } → content[{ type:"text", text }],
 *            usage{ input_tokens, output_tokens }, stop_reason ("refusal" → blocked)
 *   errors   400 invalid_request_error (incl. spend limit), 401 authentication_error (also an EXPIRED key), 402 billing_error,
 *            403 permission_error, 404 not_found_error, 413, 429 rate_limit_error (details.error_code enforced_spend_limit_reached →
 *            quota), 500 api_error, 504 timeout_error, 529 overloaded_error → adapters/errors.js */
"use strict";
const { ProviderError, request } = require("./errors");
const VERSION = "2026-10-21";
const sup = (o) => !!(o && typeof o === "object" && o.supported === true);

function toAnthropic(messages) {
  const sys = [], out = [];
  for (const m of messages || []) {
    const text = String(m?.content ?? "");
    if (!text) continue;
    if (m.role === "system") { sys.push(text); continue; }
    const role = m.role === "assistant" ? "assistant" : "user";
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += "\n\n" + text; else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== "user") out.shift(); // the Messages API starts with a user turn
  return { system: sys.join("\n\n") || undefined, messages: out };
}
function capsOf(c) {
  if (!c || typeof c !== "object") return null;
  return { in: ["text", ...(sup(c.image_input) ? ["image"] : []), ...(sup(c.pdf_input) ? ["pdf"] : [])], out: ["text"],
    features: [...(sup(c.structured_outputs) ? ["json"] : []), ...(c.thinking && c.thinking.supported ? ["reasoning"] : [])] };
}

/** @param {{ provider: any, key: string, model?: string, fetchImpl?: typeof fetch, timeoutMs?: number }} o */
function create({ provider: p, key, model, fetchImpl = fetch, timeoutMs = 45000 }) {
  const base = String(p.base || "https://api.anthropic.com/v1").replace(/\/$/, "");
  const headers = { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": VERSION };
  async function models() {
    const out = []; let after = "";
    for (let page = 0; page < 3; page++) {
      const j = await request(fetchImpl, `${base}/models?limit=1000${after ? "&after_id=" + encodeURIComponent(after) : ""}`, { method: "GET", headers }, timeoutMs);
      for (const m of Array.isArray(j?.data) ? j.data : []) {
        if (!m?.id || m.lifecycle === "retired") continue;
        const caps = capsOf(m.capabilities);
        out.push({ id: String(m.id), name: String(m.display_name || m.id), ctx: Number(m.max_input_tokens) || undefined, caps, capsSource: caps ? "provider" : null, pricing: null, deprecated: m.lifecycle === "deprecated" || undefined });
      }
      if (!j?.has_more || !j?.last_id) break;
      after = String(j.last_id);
    }
    return out.slice(0, 400);
  }
  return {
    name: p.id, model: model || p.defaultModel, models,
    async verify() { await request(fetchImpl, `${base}/models?limit=1`, { method: "GET", headers }, timeoutMs); return {}; },
    async chat(messages, { maxTokens = 800, model: m } = {}) {
      const { system, messages: msgs } = toAnthropic(messages);
      if (!msgs.length) throw new ProviderError("bad_request", 400);
      const j = await request(fetchImpl, `${base}/messages`, { method: "POST", headers, body: JSON.stringify({ model: m || model || p.defaultModel, max_tokens: maxTokens, ...(system ? { system } : {}), messages: msgs }) }, timeoutMs);
      const text = (Array.isArray(j?.content) ? j.content : []).map((b) => (b?.type === "text" ? String(b.text || "") : "")).join("");
      if (!text && j?.stop_reason === "refusal") throw new ProviderError("blocked", 200);
      return { text, model: j?.model || m || model, usage: { in: Number(j?.usage?.input_tokens) || 0, out: Number(j?.usage?.output_tokens) || 0 } };
    }
  };
}
module.exports = { create, toAnthropic, capsOf, VERSION };
