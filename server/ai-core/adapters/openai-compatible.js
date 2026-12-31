/* AI Core — adapter for the providers whose OWN docs define an OpenAI-style API: OpenAI, DeepSeek, Mistral, Groq, xAI, OpenRouter
 * (base urls, auth and model-list shapes in docs/AI-PROVIDERS.md). Moved from lib/aihub-lib.js (v2.77), provider-aware since v2.189:
 *   • auth: `Authorization: Bearer <key>` (all six document it). OpenRouter also gets HTTP-Referer / X-Title (its app attribution).
 *   • verify(): the free check that proves the key — GET /models, except OpenRouter whose catalogue is public: GET /api/v1/key
 *     (also returns the key's expiry and remaining limit, so «expired» and «no credit» are told apart without spending tokens).
 *   • models(): OpenRouter GET /models/user (only the models this key may use); capabilities are read from the list when the
 *     provider reports them (OpenRouter architecture + supported_parameters, DeepSeek input/output_modalities, Mistral
 *     capabilities); prices only from the list itself (OpenRouter per-token USD, xAI cents per 100M tokens) — never guessed.
 *   • chat(): POST /chat/completions. OpenAI's current models are reasoning models: `max_completion_tokens` (max_tokens is
 *     deprecated and rejected by reasoning models) and no temperature. Anthropic via its OpenAI-compatibility layer (kept only for
 *     the phase-1 path; the catalogue now uses the native `anthropic` adapter): no response_format json_object, no temperature.
 *   • v2.189.2: chat() also returns `served` (the response's own `model`) and, for OpenRouter, `reported` (its `usage.cost`, credits)
 *     only when the response carries them — see docs/AI-PROVIDERS.md «OpenRouter Auto».
 *   • errors → the stable codes of adapters/errors.js. The key travels only in request headers; inputs/outputs are never logged. */
"use strict";
const { ProviderError, classify, request, sse, jsonOr } = require("./errors");
/** providers whose own API reference documents `stream_options: { include_usage }` on chat completions (v2.190) */
const USAGE_OPT = new Set(["openai", "deepseek"]);
const HIDE = /embed|whisper|tts|dall-e|moderation|transcri|realtime|guard|rerank/i; // list noise only — capabilities are never inferred from it
const MOD = { file: "pdf" };
/* v2.191 (phase 4): a user turn with attachments (`parts`, built by attachments.js) in the documented Chat Completions content-part
 * shape: text → {type:"text"}; image → {type:"image_url", image_url:{url: data URL}} (Mistral documents image_url as the data-URL
 * STRING); PDF → {type:"file", file:{filename, file_data}} (OpenAI and OpenRouter only — attachments.js sends a PDF natively nowhere
 * else). Plain messages are sent exactly as before. */
function toWire(pid, messages) {
  return (messages || []).map((m) => {
    if (!Array.isArray(m?.parts)) return m;
    return { role: m.role, content: m.parts.map((x) => {
      if (x.type === "image") { const url = `data:${x.mime};base64,${x.data}`; return { type: "image_url", image_url: pid === "mistral" ? url : { url } }; }
      if (x.type === "pdf") return { type: "file", file: { filename: x.name, file_data: `data:application/pdf;base64,${x.data}` } };
      return { type: "text", text: String(x.text ?? "") };
    }) };
  });
}
const hasPdf = (messages) => (messages || []).some((m) => Array.isArray(m?.parts) && m.parts.some((x) => x.type === "pdf"));
/* OpenRouter: a PDF sent natively is processed by the model itself (engine "native", billed as input tokens) — never its paid OCR */
const pdfPlugin = (pid, messages) => (pid === "openrouter" && hasPdf(messages) ? { plugins: [{ id: "file-parser", pdf: { engine: "native" } }] } : {});
const normMods = (a) => (Array.isArray(a) ? [...new Set(a.map((x) => MOD[String(x).toLowerCase()] || String(x).toLowerCase()).filter((x) => /^(text|image|audio|video|pdf)$/.test(x)))] : null);

function capsFromList(pid, m) {
  if (pid === "openrouter" && m.architecture) {
    const sp = Array.isArray(m.supported_parameters) ? m.supported_parameters : [];
    const inp = normMods(m.architecture.input_modalities), out = normMods(m.architecture.output_modalities);
    if (inp && out) return { in: inp, out, features: [...(sp.includes("structured_outputs") || sp.includes("response_format") ? ["json"] : []), ...(sp.includes("tools") ? ["tools"] : []), ...(sp.includes("reasoning") ? ["reasoning"] : [])] };
  }
  if (pid === "deepseek" && (m.input_modalities || m.output_modalities)) {
    const inp = normMods(m.input_modalities), out = normMods(m.output_modalities);
    if (inp && out) return { in: inp, out, features: [] };
  }
  if (pid === "mistral" && m.capabilities && typeof m.capabilities === "object") {
    const c = m.capabilities;
    return { in: ["text", ...(c.vision ? ["image"] : [])], out: c.completion_chat ? ["text"] : [], features: [...(c.function_calling ? ["tools"] : [])] };
  }
  return null;
}
function priceFromList(pid, m) {
  if (pid === "openrouter" && m.pricing) {
    const i = Number(m.pricing.prompt), o = Number(m.pricing.completion);
    if (Number.isFinite(i) && Number.isFinite(o) && i >= 0 && o >= 0) return { inPerM: +(i * 1e6).toFixed(6), outPerM: +(o * 1e6).toFixed(6), currency: "USD", source: "provider_list" };
  }
  // v2.189.2: OpenRouter routers (e.g. openrouter/auto) list "-1" — no price of their own (billed at the routed model's price).
  // Marked `variable`, never turned into an estimate.
  if (pid === "openrouter" && m.pricing && (Number(m.pricing.prompt) < 0 || Number(m.pricing.completion) < 0)) return { variable: true, source: "provider_list" };
  if (pid === "xai") { // USD cents per 100M tokens → USD per 1M tokens = value / 10000
    const i = Number(m.prompt_text_token_price), o = Number(m.completion_text_token_price);
    if (Number.isFinite(i) && Number.isFinite(o) && m.prompt_text_token_price != null && m.completion_text_token_price != null) return { inPerM: i / 10000, outPerM: o / 10000, currency: "USD", source: "provider_list" };
  }
  return null;
}

/* v2.233 «خلفية من وصفك» — image generation, ONLY where the provider's own API reference documents POST /images/generations
 * (verified 2026-12-31; docs/AI-PROVIDERS.md «توليد الصور»). The model is the documented image model, never the member's chat model:
 *   openai  https://developers.openai.com/api/reference/resources/images/methods/generate — `gpt-image-2.6-flare` («quick iterations»),
 *           size 1024x1536 (documented portrait size) or 1024x1024, quality medium, output_format webp → data[0].b64_json (GPT image
 *           models always answer in base64; `response_format` is unsupported for them, so it is not sent)
 *   xai     https://docs.grok.com/developers/rest-api-reference/inference/images — `grok-imagine-image-2.0`, aspect_ratio 9:16 or 1:1,
 *           resolution 1k, response_format b64_json → data[0].b64_json (+ data[0].mime_type)
 *   openrouter https://openrouter.ai/docs/features/multimodal/image-generation — the dedicated Image API POST /api/v1/images (NOT chat
 *           completions), `openai/gpt-image-2` (the doc's own example model; discovery GET /api/v1/images/models), aspect_ratio 9:16
 *           or 1:1, quality medium, output_format webp, n 1, no response_format → inline base64 (the documented default) in
 *           data[0].b64_json + data[0].media_type. A signed `url` is never fetched (no outbound fetch of provider links). Billing:
 *           402 limit_source openrouter_credits / 403 openrouter_key_limit → quota; 402 openrouter_in_flight_budget → rate (transient).
 * DeepSeek / Mistral / Groq: no image-generation endpoint verified for this connector → no image() at all. */
const IMAGE = {
  openai: { model: "gpt-image-2.6-flare", mime: "image/webp", body: (portrait) => ({ size: portrait ? "1024x1536" : "1024x1024", quality: "medium", output_format: "webp", n: 1 }) },
  xai: { model: "grok-imagine-image-2.0", mime: "image/jpeg", body: (portrait) => ({ aspect_ratio: portrait ? "9:16" : "1:1", resolution: "1k", response_format: "b64_json", n: 1 }) },
  openrouter: { model: "openai/gpt-image-2", mime: "image/webp", path: "/images", body: (portrait) => ({ aspect_ratio: portrait ? "9:16" : "1:1", quality: "medium", output_format: "webp", n: 1 }) }
};
/** base64 from b64_json — a bare string or a data: URL (data:image/…;base64,…) — or from a data: URL in `url`; never an http(s) link */
const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,/i;
function b64Of(d) {
  for (const v of [d?.b64_json, d?.url]) {
    if (typeof v !== "string" || !v) continue;
    const m = v.match(DATA_URL);
    if (m) return { data: v.slice(m[0].length).replace(/\s+/g, ""), mime: m[1].toLowerCase() };
    if (v === d.b64_json) return { data: v.replace(/\s+/g, ""), mime: null };
  }
  return { data: "", mime: null };
}
const IMAGE_MIME = /^image\/(png|jpeg|webp)$/;
/** @param {{ provider: any, key: string, model?: string, fetchImpl?: typeof fetch, timeoutMs?: number, referer?: string }} o */
function create({ provider: p, key, model, fetchImpl = fetch, timeoutMs = 45000, referer }) {
  const url = (path) => String(p.base || "").replace(/\/$/, "") + path;
  const headers = () => ({ "Content-Type": "application/json",
    ...(p.id === "anthropic" ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : { Authorization: "Bearer " + key }), // Anthropic: send only one auth header
    ...(p.id === "openrouter" ? { "HTTP-Referer": referer || "https://mujtama.plus", "X-Title": "Mujtama Plus" } : {}) });
  const call = (method, path, body) => request(fetchImpl, url(path), { method, headers: headers(), body: body ? JSON.stringify(body) : undefined }, timeoutMs);
  async function models() {
    const j = await call("GET", p.models || "/models");
    const list = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
    return list.map((m) => {
      const id = String(m.id || m.name || "").replace(/^models\//, "");
      const caps = capsFromList(p.id, m);
      return { id, name: String(m.display_name || m.name || m.id || "").replace(/^models\//, ""),
        free: p.id === "openrouter" ? /:free$/.test(id) || (m.pricing && Number(m.pricing.prompt) === 0 && Number(m.pricing.completion) === 0) : undefined,
        ctx: Number(m.context_length || m.context_window || m.max_context_length || 0) || undefined,
        caps, capsSource: caps ? "provider" : null, pricing: priceFromList(p.id, m), deprecated: m.archived === true || undefined };
    }).filter((m) => m.id && !(HIDE.test(m.id) && !m.caps)).slice(0, 400);
  }
  const imgDef = IMAGE[p.id] || null;
  /** v2.233: one image from a prompt → { mime, data (base64), model }. The prompt and the image are never logged. */
  async function image({ prompt, size = "portrait" } = {}) {
    const text = String(prompt || "").trim(); if (!text) throw new ProviderError("bad_request", 400);
    const j = await request(fetchImpl, url(imgDef.path || "/images/generations"), { method: "POST", headers: headers(), body: JSON.stringify({ model: imgDef.model, prompt: text, ...imgDef.body(size !== "square") }) }, Math.max(timeoutMs, 120000));
    if (j?.error) throw new ProviderError(classify(Number(j.error.code) || 400, String(j.error.code || "") + " " + String(j.error.message || "")), Number(j.error.code) || 400);
    const d = Array.isArray(j?.data) ? j.data[0] : null, got = b64Of(d), data = got.data;
    if (!data) throw new ProviderError(j?.data && !d ? "blocked" : "provider_error", 200);
    const typed = [got.mime, d.mime_type, d.media_type].find((x) => typeof x === "string" && IMAGE_MIME.test(x));
    const mime = typed || (typeof j.output_format === "string" && IMAGE_MIME.test("image/" + j.output_format) ? "image/" + j.output_format : imgDef.mime);
    return { mime, data, model: typeof j?.model === "string" && j.model.trim() ? j.model.trim().slice(0, 200) : imgDef.model };
  }
  return {
    name: p.id, model: model || p.defaultModel, models, ...(imgDef ? { image, imageModel: imgDef.model } : {}),
    /** the free key check (no tokens): { expiresAt?, limitRemaining? } — throws ProviderError */
    async verify() {
      if (p.keyCheck) {
        const j = await call("GET", p.keyCheck), d = j?.data || {};
        return { expiresAt: typeof d.expires_at === "string" ? d.expires_at : null, limitRemaining: d.limit_remaining == null ? null : Number(d.limit_remaining), freeTier: d.is_free_tier === true };
      }
      await models(); return {};
    },
    async chat(messages, { maxTokens = 800, json = false, temperature = 0.4, model: m } = {}) {
      const strictCompat = p.id === "anthropic", reasoning = p.id === "openai";
      const j = await call("POST", "/chat/completions", { model: m || model || p.defaultModel, messages: toWire(p.id, messages), ...pdfPlugin(p.id, messages),
        ...(reasoning ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
        ...(strictCompat || reasoning ? {} : { temperature }), ...(json && !strictCompat ? { response_format: { type: "json_object" } } : {}) });
      const err = j?.error || j?.choices?.[0]?.error; // OpenRouter: an error after the 200 status arrives in the body
      if (err) throw new ProviderError(classify(Number(err.code) || 502, String(err.message || "") + " " + String(err?.metadata?.error_type || "")), Number(err.code) || 502);
      // v2.189.2: `served` = the model the RESPONSE says answered (OpenRouter: «Model used for completion»; for openrouter/auto the model
      // the router picked) — null when the response does not say. `reported` = OpenRouter's own `usage.cost` («Cost in credits»,
      // optional) only when it is a real number in THIS response; nothing is computed or estimated here.
      const served = typeof j?.model === "string" && j.model.trim() ? j.model.trim().slice(0, 200) : null;
      const u = j?.usage || {}, cost = typeof u.cost === "number" && Number.isFinite(u.cost) && u.cost >= 0 ? u.cost : null;
      const reported = p.id === "openrouter" && cost != null ? { amount: cost, unit: "credits", byok: u.is_byok === true, source: "provider_response" } : null;
      return { text: String(j?.choices?.[0]?.message?.content ?? ""), model: served || m || model, served, usage: { in: Number(u.prompt_tokens) || 0, out: Number(u.completion_tokens) || 0 }, ...(reported ? { reported } : {}) };
    },
    /* v2.190 (phase 3) — streamed chat: the same request with `stream: true` (all six document data-only SSE ending with
     * `data: [DONE]`). `stream_options.include_usage` only where the provider documents it (OpenAI, DeepSeek); the others report
     * usage on their last chunk by themselves (OpenRouter's final usage chunk, Mistral) or in `x_groq.usage` (Groq), or not at all
     * → usage stays null (never guessed). A reasoning delta (`reasoning_content` xAI/DeepSeek, `reasoning` OpenRouter) only switches
     * the member's view to «thinking»; its text is not shown or stored. A mid-stream error (OpenRouter: a chunk with a top-level
     * `error` and finish_reason "error") → ProviderError with the stable code. Stop = the caller's signal aborts the connection
     * (OpenRouter documents that this stops processing and billing for providers that support it). */
    async chatStream(messages, { maxTokens = 800, json = false, temperature = 0.4, model: m, signal, onDelta = () => {}, onPhase = () => {} } = {}) {
      const strictCompat = p.id === "anthropic", reasoning = p.id === "openai";
      const body = { model: m || model || p.defaultModel, messages: toWire(p.id, messages), ...pdfPlugin(p.id, messages), stream: true,
        ...(USAGE_OPT.has(p.id) ? { stream_options: { include_usage: true } } : {}),
        ...(reasoning ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
        ...(strictCompat || reasoning ? {} : { temperature }), ...(json && !strictCompat ? { response_format: { type: "json_object" } } : {}) };
      let text = "", served = null, usage = null, reported = null, finish = null;
      const take = (j) => {
        const err = j?.error || j?.choices?.[0]?.error;
        if (err) throw new ProviderError(classify(Number(err.code) || 502, String(err.message || "") + " " + String(err?.metadata?.error_type || "")), Number(err.code) || 502);
        if (!served && typeof j?.model === "string" && j.model.trim()) served = j.model.trim().slice(0, 200);
        const c = j?.choices?.[0], d = c?.delta || c?.message || {};
        if (typeof d.content === "string" && d.content) { text += d.content; onDelta(d.content); }
        else if ((typeof d.reasoning_content === "string" && d.reasoning_content) || (typeof d.reasoning === "string" && d.reasoning)) onPhase("thinking");
        if (c?.finish_reason) finish = String(c.finish_reason);
        const u = j?.usage || j?.x_groq?.usage;
        if (u && typeof u === "object") {
          usage = { in: Number(u.prompt_tokens) || 0, out: Number(u.completion_tokens) || 0 };
          if (p.id === "openrouter" && typeof u.cost === "number" && Number.isFinite(u.cost) && u.cost >= 0) reported = { amount: u.cost, unit: "credits", byok: u.is_byok === true, source: "provider_response" };
        }
      };
      for await (const e of sse(fetchImpl, url("/chat/completions"), { method: "POST", headers: headers(), body: JSON.stringify(body) }, { signal, firstByteMs: timeoutMs })) {
        if (e.event === "comment") { onPhase("alive"); continue; }
        if (e.data === "[DONE]") break;
        const j = jsonOr(e.data); if (!j) continue;
        take(j);
      }
      if (finish === "error" && !text) throw new ProviderError("provider_error", 502);
      if (!text && finish === "content_filter") throw new ProviderError("blocked", 200);
      return { text, model: served || m || model, served, usage, finish, ...(reported ? { reported } : {}) };
    }
  };
}
module.exports = { create, ProviderError, capsFromList, priceFromList, toWire, IMAGE };
