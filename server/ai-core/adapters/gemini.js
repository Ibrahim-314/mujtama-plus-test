/* AI Core — native Google Gemini API adapter (v2.189). Not the OpenAI-compatibility layer: Google's own REST API, as documented at
 * https://aistudio.google.com/api-reference (verified 2026-12-11, details in docs/AI-PROVIDERS.md):
 *   base     https://generativelanguage.googleapis.com/v1beta
 *   auth     header `x-goog-api-key: <key>` (never the ?key= query string, so the key stays out of URLs and any proxy log)
 *   models   GET /models?pageSize=1000[&pageToken=…] → { models: [{ name: "models/<id>", baseModelId, displayName, inputTokenLimit,
 *            outputTokenLimit, supportedGenerationMethods, thinking }], nextPageToken } — only models whose methods include
 *            generateContent can chat. The list reports no modalities; those come from models-curated.js (official model pages).
 *   chat     POST /models/{model}:generateContent { systemInstruction, contents: [{ role: "user"|"model", parts: [{ text }] }],
 *            generationConfig: { maxOutputTokens, responseMimeType } } → candidates[0].content.parts[].text, usageMetadata
 *            (promptTokenCount, candidatesTokenCount). No temperature: Gemini 3.6+ / 4 ignore it and will reject it (troubleshooting).
 *   errors   400 INVALID_ARGUMENT (API_KEY_INVALID → bad_key), 401, 402 Prepay depleted, 403 PERMISSION_DENIED (billing / verification /
 *            leaked key), 404, 429 RESOURCE_EXHAUSTED, 500, 503, 504 → adapters/errors.js. A prompt blocked for safety → `blocked`.
 * Note (Google): models.list only proves the key exists; it does not prove the project may run inference — the member-consented
 * live test in the connection check is the only proof. */
"use strict";
const { ProviderError, classify, request, sse, jsonOr } = require("./errors");

/** OpenAI-style messages → Gemini systemInstruction + contents (roles user/model, consecutive same roles merged) */
function toGemini(messages) {
  const sys = [], contents = [];
  for (const m of messages || []) {
    const text = String(m?.content ?? "");
    // v2.191 (phase 4): attachments → parts [{ inlineData: { mimeType, data } }] (images and PDFs), text parts in the member's order
    const parts = Array.isArray(m?.parts) ? m.parts.filter((x) => x.type !== "text" || x.text).map((x) => (x.type === "image" || x.type === "pdf" ? { inlineData: { mimeType: x.mime, data: x.data } } : { text: String(x.text) })) : null;
    if (!parts && !text) continue;
    if (m.role === "system") { sys.push(text); continue; }
    const role = m.role === "assistant" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...(parts || [{ text }])); else contents.push({ role, parts: parts || [{ text }] });
  }
  return { ...(sys.length ? { systemInstruction: { parts: [{ text: sys.join("\n\n") }] } } : {}), contents };
}

/* v2.233 «خلفية من وصفك» — native image generation through generateContent. v2.233.2: model gemini-nano-banana-3 (Nano Banana 3, GA
 * December 2026, verified 2026-12-31): https://aistudio.google.com/docs/models/gemini-nano-banana-3 (model code; «supports … the
 * generateContent API»; Paid Tier only — the free tier is «Not available») and
 * https://docs.cloud.google.com/gemini/platform/models/guides/gemini-nano-banana-3 («Migrate to Nano Banana 3»: «pass an explicit
 * aspectRatio whenever your application requires a fixed frame»; omitted imageSize defaults to 1K; remove temperature/topP/topK/seed):
 *   POST /models/gemini-nano-banana-3:generateContent { contents, generationConfig: { responseModalities: ["IMAGE"],
 *   imageConfig: { aspectRatio: "9:16" | "1:1", imageSize: "1K" } } } → candidates[0].content.parts[].inlineData { mimeType, data }.
 *   The request body is unchanged from 2.1: aspectRatio stays set (the «leave aspectRatio and imageSize unset» advice in
 *   https://docs.cloud.google.com/gemini/platform/models/capabilities/gemini-image-generation-best-practices is for small multi-turn
 *   in-place edits, not a fresh portrait frame). Nano Banana 3 answers image/jpeg when no output mime is asked (accepted below).
 *   `thought: true` parts are interim «thought images» (not the result) and are skipped. No maxOutputTokens (image models do not
 *   support it). A prompt blocked for safety → `blocked`. A key on the free tier gets 429 RESOURCE_EXHAUSTED «exceeded your current
 *   quota … billing» (free-tier limit 0) or 403 PERMISSION_DENIED (billing / tier) → `quota` (errors.js); background.js then tells the
 *   member that Nano Banana 3 needs a paid Gemini key. */
const IMAGE_MODEL = "gemini-nano-banana-3";
const IMAGE_MIME = /^image\/(png|jpeg|webp)$/;
/** @param {{ provider: any, key: string, model?: string, fetchImpl?: typeof fetch, timeoutMs?: number }} o */
function create({ provider: p, key, model, fetchImpl = fetch, timeoutMs = 45000 }) {
  const base = String(p.base || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
  const headers = { "Content-Type": "application/json", "x-goog-api-key": key };
  const get = (path) => request(fetchImpl, base + path, { method: "GET", headers }, timeoutMs);
  async function models() {
    const out = []; let token = "";
    for (let page = 0; page < 3; page++) { // 3 × 1000 is far above Google's catalogue; bounded so a bad token never loops
      const j = await get("/models?pageSize=1000" + (token ? "&pageToken=" + encodeURIComponent(token) : ""));
      for (const m of Array.isArray(j?.models) ? j.models : []) {
        const id = String(m.baseModelId || m.name || "").replace(/^models\//, "");
        if (!id) continue;
        const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        out.push({ id: String(m.name || id).replace(/^models\//, ""), name: String(m.displayName || id), ctx: Number(m.inputTokenLimit) || undefined,
          chat: methods.includes("generateContent"), caps: null, capsSource: null, pricing: null });
      }
      token = typeof j?.nextPageToken === "string" ? j.nextPageToken : "";
      if (!token) break;
    }
    return out.filter((m) => m.chat).slice(0, 400);
  }
  /** v2.233: one image from a prompt → { mime, data (base64), model }. The prompt and the image are never logged. */
  async function image({ prompt, size = "portrait" } = {}) {
    const text = String(prompt || "").trim(); if (!text) throw new ProviderError("bad_request", 400);
    const j = await request(fetchImpl, `${base}/models/${IMAGE_MODEL}:generateContent`, { method: "POST", headers,
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text }] }], generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: size === "square" ? "1:1" : "9:16", imageSize: "1K" } } }) }, Math.max(timeoutMs, 120000));
    if (j?.promptFeedback?.blockReason) throw new ProviderError("blocked", 200);
    const c = j?.candidates?.[0];
    if (!c && j?.promptFeedback) throw new ProviderError("blocked", 200);
    const img = (c?.content?.parts || []).filter((x) => x?.inlineData && !x.thought && IMAGE_MIME.test(String(x.inlineData.mimeType || "")) && typeof x.inlineData.data === "string" && x.inlineData.data).pop();
    if (!img) throw new ProviderError(/SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION|IMAGE_SAFETY|NO_IMAGE/.test(String(c?.finishReason || "")) ? "blocked" : "provider_error", 200);
    return { mime: img.inlineData.mimeType, data: img.inlineData.data.replace(/\s+/g, ""), model: typeof j?.modelVersion === "string" ? j.modelVersion.slice(0, 200) : IMAGE_MODEL };
  }
  return {
    name: p.id, model: model || p.defaultModel, models, image, imageModel: IMAGE_MODEL,
    async verify() { await get("/models?pageSize=1"); return {}; },
    async chat(messages, { maxTokens = 800, json = false, model: m } = {}) {
      const id = String(m || model || p.defaultModel || "").replace(/^models\//, "");
      if (!/^[\w.:@+-]{1,200}$/.test(id)) throw new ProviderError("model_not_found", 404);
      const j = await request(fetchImpl, `${base}/models/${encodeURIComponent(id)}:generateContent`, { method: "POST", headers,
        body: JSON.stringify({ ...toGemini(messages), generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: "application/json" } : {}) } }) }, timeoutMs);
      if (j?.promptFeedback?.blockReason) throw new ProviderError("blocked", 200);
      const c = j?.candidates?.[0];
      if (!c && j?.promptFeedback) throw new ProviderError("blocked", 200);
      const text = (c?.content?.parts || []).map((x) => (typeof x?.text === "string" && !x.thought ? x.text : "")).join("");
      if (!text && /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(String(c?.finishReason || ""))) throw new ProviderError("blocked", 200);
      return { text, model: j?.modelVersion || id, usage: { in: Number(j?.usageMetadata?.promptTokenCount) || 0, out: Number(j?.usageMetadata?.candidatesTokenCount) || 0 } };
    },
    /* v2.190 (phase 3) — streamed generateContent: POST /models/{m}:streamGenerateContent?alt=sse (same body; the key stays in the
     * x-goog-api-key header, never in the URL). Each `data:` is a GenerateContentResponse chunk: text parts are shown, `thought` parts
     * only switch to «thinking»; usageMetadata (last one wins) and modelVersion are read when present; a prompt blocked for safety
     * → blocked; an error object mid-stream → the stable code. */
    async chatStream(messages, { maxTokens = 800, json = false, model: m, signal, onDelta = () => {}, onPhase = () => {} } = {}) {
      const id = String(m || model || p.defaultModel || "").replace(/^models\//, "");
      if (!/^[\w.:@+-]{1,200}$/.test(id)) throw new ProviderError("model_not_found", 404);
      let text = "", served = null, usage = null, finish = null;
      const body = JSON.stringify({ ...toGemini(messages), generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: "application/json" } : {}) } });
      for await (const e of sse(fetchImpl, `${base}/models/${encodeURIComponent(id)}:streamGenerateContent?alt=sse`, { method: "POST", headers, body }, { signal, firstByteMs: timeoutMs })) {
        if (e.event === "comment") { onPhase("alive"); continue; }
        const parsed = jsonOr(e.data); if (!parsed) continue;
        for (const j of Array.isArray(parsed) ? parsed : [parsed]) { // one piece (JSON array) or one chunk per event
          if (j?.error) throw new ProviderError(classify(Number(j.error.code) || 500, String(j.error.status || "") + " " + String(j.error.message || "")), Number(j.error.code) || 500);
          if (j?.promptFeedback?.blockReason) throw new ProviderError("blocked", 200);
          if (!served && typeof j?.modelVersion === "string") served = j.modelVersion.slice(0, 200);
          const c = j?.candidates?.[0];
          for (const x of c?.content?.parts || []) {
            if (x?.thought) { onPhase("thinking"); continue; }
            if (typeof x?.text === "string" && x.text) { text += x.text; onDelta(x.text); }
          }
          if (c?.finishReason) finish = String(c.finishReason);
          if (j?.usageMetadata) usage = { in: Number(j.usageMetadata.promptTokenCount) || 0, out: Number(j.usageMetadata.candidatesTokenCount) || 0 };
        }
      }
      if (!text && /SAFETY|PROHIBITED|BLOCKLIST|SPII|RECITATION/.test(String(finish || ""))) throw new ProviderError("blocked", 200);
      return { text, model: served || id, served, usage, finish };
    }
  };
}
module.exports = { create, toGemini, IMAGE_MODEL };
