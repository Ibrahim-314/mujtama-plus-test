/* AI Core — curated model facts (v2.189, phase 2). Used ONLY where a provider's model-list endpoint does not report what a model
 * can do (OpenAI, Groq and xAI list ids/prices only; Gemini lists methods and token limits but no modalities). Each entry was read
 * from the provider's official model page on `verifiedAt` and cites it in `source`; nothing here is inferred from a model's name.
 * A model the member's key lists but that is not here (and whose provider reports nothing) shows «capabilities unknown» — it is not
 * guessed. Anthropic, DeepSeek, Mistral and OpenRouter report capabilities in their own model list, which wins over this file.
 *
 * Capability vocabulary (input → output):
 *   in:  text, image, audio, video, pdf      out: text, image, audio
 *   features: json (structured output / JSON mode), tools (function calling), reasoning
 * Prices are NOT kept here: a cost estimate only uses prices the provider itself returns in its model list (OpenRouter, xAI). */
"use strict";
const D = "2026-12-11";
const M = (provider, id, name, inp, out, features, source, extra = {}) => ({ provider, id, name, in: inp, out, features, source, verifiedAt: D, ...extra });
const CURATED = [
  // OpenAI — https://developers.openai.com/api/docs/models (each model page: «Input modalities / Output modalities», Chat Completions «Supported»)
  M("openai", "gpt-6-luna", "GPT-6 Luna", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6-luna", { ctx: 1050000 }),
  M("openai", "gpt-6.2-sol", "GPT-6.2 Sol", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6.2-sol", { ctx: 1050000 }),
  M("openai", "gpt-6.2-astra", "GPT-6.2 Astra", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6.2-astra", { ctx: 1050000 }),
  M("openai", "gpt-6.1-terra", "GPT-6.1 Terra", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6.1-terra", { ctx: 1050000 }),
  // Google Gemini — https://aistudio.google.com/docs/models (Gemini 4 cards: «Modalities: Text, Image, Audio, Video, Documents»; text output)
  M("gemini", "gemini-4-hydrogen", "Gemini 4 Hydrogen", ["text", "image", "audio", "video", "pdf"], ["text"], ["json", "tools", "reasoning"], "https://aistudio.google.com/docs/models/gemini-4-hydrogen", { ctx: 1048576 }),
  M("gemini", "gemini-4-neon", "Gemini 4 Neon", ["text", "image", "audio", "video", "pdf"], ["text"], ["json", "tools", "reasoning"], "https://aistudio.google.com/docs/models", { ctx: 1048576 }),
  M("gemini", "gemini-4-carbon", "Gemini 4 Carbon", ["text", "image", "audio", "video", "pdf"], ["text"], ["json", "tools", "reasoning"], "https://aistudio.google.com/docs/models", { ctx: 1048576 }),
  // Anthropic — https://platform.claude.com/docs/en/about-claude/models/overview («All current models support text and image input, text output»)
  M("anthropic", "claude-haiku-5-5", "Claude Haiku 5.5", ["text", "image"], ["text"], ["tools", "reasoning"], "https://platform.claude.com/docs/en/about-claude/models/overview", { ctx: 1000000 }),
  M("anthropic", "claude-sonnet-5-5", "Claude Sonnet 5.5", ["text", "image"], ["text"], ["tools", "reasoning"], "https://platform.claude.com/docs/en/about-claude/models/overview", { ctx: 1000000 }),
  M("anthropic", "claude-opus-5-5", "Claude Opus 5.5", ["text", "image"], ["text"], ["tools", "reasoning"], "https://platform.claude.com/docs/en/about-claude/models/overview", { ctx: 1000000 }),
  // DeepSeek — https://api-docs.deepseek.com/quick_start/pricing (deepseek-flash: Vision ✓; deepseek-v4-pro: Vision not supported; JSON output ✓)
  M("deepseek", "deepseek-flash", "DeepSeek V4.1 Flash", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://api-docs.deepseek.com/quick_start/pricing", { ctx: 1000000 }),
  M("deepseek", "deepseek-v4-pro", "DeepSeek V4 Pro", ["text"], ["text"], ["json", "tools", "reasoning"], "https://api-docs.deepseek.com/quick_start/pricing", { ctx: 1000000 }),
  // Mistral — https://docs.mistral.ai/llms/models/mistral-small-4-0-26-03/llms.txt («Input modalities: Text, Image»)
  M("mistral", "mistral-small-latest", "Mistral Small 4", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://docs.mistral.ai/llms/models/mistral-small-4-0-26-03/llms.txt", { ctx: 256000 }),
  // Groq — https://console.groq.com/docs/model/openai/gpt-oss-120b (INPUT Text · OUTPUT Text)
  M("groq", "openai/gpt-oss-120b", "GPT OSS 120B", ["text"], ["text"], ["json", "tools", "reasoning"], "https://console.groq.com/docs/model/openai/gpt-oss-120b", { ctx: 131072 }),
  M("groq", "openai/gpt-oss-20b", "GPT OSS 20B", ["text"], ["text"], ["json", "tools", "reasoning"], "https://console.groq.com/docs/models", { ctx: 131072 }),
  // xAI — https://docs.grok.com/developers/models/grok-4.3 («Modalities: text, image → text»)
  M("xai", "grok-4.3", "Grok 4.3", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://docs.grok.com/developers/models/grok-4.3", { ctx: 1000000 }),
  M("xai", "grok-4.7", "Grok 4.7", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://docs.grok.com/developers/models/grok-4.7", { ctx: 500000 }),
  // OpenRouter's auto router — https://openrouter.ai/docs (routes to a model on the member's own OpenRouter account)
  M("openrouter", "openrouter/auto", "OpenRouter Auto", ["text"], ["text"], [], "https://openrouter.ai/docs/api/api-reference/models/get-models")
];
const BY = new Map(CURATED.map((m) => [m.provider + ":" + m.id, m]));
/** @returns {null | { in: string[], out: string[], features: string[], source: string, verifiedAt: string, ctx?: number, name: string }} */
const curated = (provider, id) => BY.get(provider + ":" + id) || null;
/** flat capability list stored in ai_model_capabilities: chat + in:<m> + out:<m> + features */
const flat = (c) => [...(c.out.includes("text") ? ["chat"] : []), ...c.in.map((x) => "in:" + x), ...c.out.map((x) => "out:" + x), ...c.features];
module.exports = { CURATED, curated, flat, VERIFIED_AT: D };
