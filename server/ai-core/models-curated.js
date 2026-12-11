/* AI Core — curated model facts (v2.189, phase 2). Used ONLY where a provider's model-list endpoint does not report what a model
 * can do (OpenAI, Groq and xAI list ids/prices only; Gemini lists methods and token limits but no modalities). Each entry was read
 * from the provider's official model page on `verifiedAt` and cites it in `source`; nothing here is inferred from a model's name.
 * A model the member's key lists but that is not here (and whose provider reports nothing) shows «capabilities unknown» — it is not
 * guessed. Anthropic, DeepSeek, Mistral and OpenRouter report capabilities in their own model list, which wins over this file.
 *
 * Capability vocabulary (input → output):
 *   in:  text, image, audio, video, pdf      out: text, image, audio
 *   features: json (structured output / JSON mode), tools (function calling), reasoning
 * v2.189.1 (close-out audit, 2026-12-11): every entry re-read on its official page. Facts describe the model AS CALLED BY OUR ADAPTER
 * (OpenAI → Chat Completions, Gemini → generateContent, Anthropic → Messages): a capability the provider offers only on another API
 * (e.g. GPT-6.1 Terra tool calling is Responses-API-only) is not listed. `maxIn` / `maxOut` only where the page states them. What the
 * app itself sends today is APP_SUPPORTS below (text in, text out, JSON mode) — shown to members next to the model's own facts.
 * Prices are NOT kept here: a cost estimate only uses prices the provider itself returns in its model list (OpenRouter, xAI). */
"use strict";
const D = "2026-12-11";
const M = (provider, id, name, inp, out, features, source, extra = {}) => ({ provider, id, name, in: inp, out, features, source, verifiedAt: D, ...extra });
const CURATED = [
  // OpenAI — https://developers.openai.com/api/docs/models (each model page: «Modalities», «Endpoints: Chat Completions», «Features»)
  M("openai", "gpt-6-luna", "GPT-6 Luna", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6-luna", { ctx: 1050000, maxOut: 128000, note: "Chat Completions: function calling only with reasoning_effort none" }),
  M("openai", "gpt-6.2-sol", "GPT-6.2 Sol", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6.2-sol", { ctx: 1050000, maxIn: 922000, maxOut: 128000, note: "reasoning effort none is rejected" }),
  M("openai", "gpt-6.2-astra", "GPT-6.2 Astra", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6.2-astra", { ctx: 1050000, maxIn: 922000, maxOut: 128000, note: "reasoning effort none is rejected" }),
  M("openai", "gpt-6.1-terra", "GPT-6.1 Terra", ["text", "image"], ["text"], ["json", "reasoning"], "https://developers.openai.com/api/docs/models/gpt-6.1-terra", { ctx: 1050000, maxOut: 128000, note: "tool calling requires the Responses API (not Chat Completions)" }),
  // Google Gemini — each model page https://aistudio.google.com/docs/models/<id> («Inputs: Text, Image, Video, Audio, Documents · Output: Text»,
  // Function calling / Structured outputs supported, Image / Audio generation not supported, context 1,048,576)
  M("gemini", "gemini-4-hydrogen", "Gemini 4 Hydrogen", ["text", "image", "audio", "video", "pdf"], ["text"], ["json", "tools", "reasoning"], "https://aistudio.google.com/docs/models/gemini-4-hydrogen", { ctx: 1048576 }),
  M("gemini", "gemini-4-neon", "Gemini 4 Neon", ["text", "image", "audio", "video", "pdf"], ["text"], ["json", "tools", "reasoning"], "https://aistudio.google.com/docs/models/gemini-4-neon", { ctx: 1048576 }),
  M("gemini", "gemini-4-carbon", "Gemini 4 Carbon", ["text", "image", "audio", "video", "pdf"], ["text"], ["json", "tools", "reasoning"], "https://aistudio.google.com/docs/models/gemini-4-carbon", { ctx: 1048576 }),
  // Anthropic — https://platform.claude.com/docs/en/about-claude/models/overview («All current models support text and image input, text output, … tool use»)
  M("anthropic", "claude-haiku-5-5", "Claude Haiku 5.5", ["text", "image"], ["text"], ["tools", "reasoning"], "https://platform.claude.com/docs/en/about-claude/models/overview", { ctx: 1000000, maxOut: 128000 }),
  M("anthropic", "claude-sonnet-5-5", "Claude Sonnet 5.5", ["text", "image"], ["text"], ["tools", "reasoning"], "https://platform.claude.com/docs/en/about-claude/models/overview", { ctx: 1000000, maxOut: 128000 }),
  M("anthropic", "claude-opus-5-5", "Claude Opus 5.5", ["text", "image"], ["text"], ["tools", "reasoning"], "https://platform.claude.com/docs/en/about-claude/models/overview", { ctx: 1000000, maxOut: 128000 }),
  // DeepSeek — https://api-docs.deepseek.com/quick_start/pricing (deepseek-flash: Vision ✓; deepseek-v4-pro: Vision not supported; JSON output ✓, Tool Calls ✓)
  M("deepseek", "deepseek-flash", "DeepSeek V4.1 Flash", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://api-docs.deepseek.com/quick_start/pricing", { ctx: 1048576, maxOut: 393216 }),
  M("deepseek", "deepseek-v4-pro", "DeepSeek V4 Pro", ["text"], ["text"], ["json", "tools", "reasoning"], "https://api-docs.deepseek.com/quick_start/pricing", { ctx: 1048576, maxOut: 393216 }),
  // Mistral — https://docs.mistral.ai/llms/models/mistral-small-4-0-26-03/llms.txt («Input modalities: Text, Image»; Function Calling, Structured Outputs)
  M("mistral", "mistral-small-latest", "Mistral Small 4", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://docs.mistral.ai/llms/models/mistral-small-4-0-26-03/llms.txt", { ctx: 256000 }),
  // Groq — each model page (INPUT Text · OUTPUT Text · Tool Use, JSON Object/Schema Mode, Reasoning · context 131,072 · max output 65,536)
  M("groq", "openai/gpt-oss-120b", "GPT OSS 120B", ["text"], ["text"], ["json", "tools", "reasoning"], "https://console.groq.com/docs/model/openai/gpt-oss-120b", { ctx: 131072, maxOut: 65536 }),
  M("groq", "openai/gpt-oss-20b", "GPT OSS 20B", ["text"], ["text"], ["json", "tools", "reasoning"], "https://console.groq.com/docs/model/openai/gpt-oss-20b", { ctx: 131072, maxOut: 65536 }),
  // xAI — https://docs.grok.com/developers/models/<id> («Modalities: Text, Image → Text»; Function calling, Structured outputs, Reasoning)
  M("xai", "grok-4.3", "Grok 4.3", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://docs.grok.com/developers/models/grok-4.3", { ctx: 1000000 }),
  M("xai", "grok-4.7", "Grok 4.7", ["text", "image"], ["text"], ["json", "tools", "reasoning"], "https://docs.grok.com/developers/models/grok-4.7", { ctx: 500000 }),
  // OpenRouter's auto router — its entry in the public list https://openrouter.ai/api/v1/models (architecture + supported_parameters);
  // the member's own /models/user listing wins over this. What it can do depends on the model it routes to.
  M("openrouter", "openrouter/auto", "OpenRouter Auto", ["text", "image", "audio", "pdf", "video"], ["text", "image"], ["json", "tools", "reasoning"], "https://openrouter.ai/api/v1/models", { ctx: 2000000, note: "routes each request to a model chosen by OpenRouter" })
];
/* Models the provider has RETIRED or now silently REROUTES to a different model (an official page says so). The app never sends them:
 * a member who still has one as a default or in an old conversation gets «model_unavailable» and picks a model — never a silent
 * substitute (a different, sometimes pricier, model). Rows stay in the database; old conversations still open. */
const R = (provider, id, replacement, status, source) => ({ provider, id, replacement, status, source });
const RETIRED = [
  R("gemini", "gemini-2.5-flash", "gemini-3.5-flash-lite", "rerouted", "https://aistudio.google.com/docs/models"),
  R("gemini", "gemini-2.5-pro", "gemini-3.8-flash", "rerouted", "https://aistudio.google.com/docs/models"),
  R("gemini", "gemini-4-argon", "gemini-4-carbon", "rerouted", "https://aistudio.google.com/docs/models"),
  R("gemini", "gemini-2.0-flash", null, "shut_down", "https://aistudio.google.com/docs/models"),
  R("gemini", "gemini-2.0-flash-lite", null, "shut_down", "https://aistudio.google.com/docs/models"),
  R("gemini", "gemini-3-pro-preview", null, "shut_down", "https://aistudio.google.com/docs/models"),
  R("gemini", "gemini-3.1-flash-lite-preview", null, "shut_down", "https://aistudio.google.com/docs/models"),
  R("deepseek", "deepseek-chat", "deepseek-flash", "shut_down", "https://api-docs.deepseek.com/news/news260424"),
  R("deepseek", "deepseek-reasoner", "deepseek-flash", "shut_down", "https://api-docs.deepseek.com/news/news260424"),
  R("deepseek", "deepseek-v4-flash", "deepseek-flash", "rerouted", "https://api-docs.deepseek.com/quick_start/pricing"),
  R("deepseek", "deepseek-v4-flash-vision-exp", "deepseek-flash", "rerouted", "https://api-docs.deepseek.com/quick_start/pricing"),
  ...["gpt-5", "gpt-5-mini", "gpt-5-nano", "gpt-5-pro", "o3", "o3-pro", "o3-mini", "o4-mini", "o1", "gpt-4", "gpt-4-turbo", "gpt-3.5-turbo", "gpt-4.1-nano"]
    .map((id) => R("openai", id, null, "shut_down", "https://developers.openai.com/api/docs/deprecations"))
];
const RBY = new Map(RETIRED.map((m) => [m.provider + ":" + m.id, m]));
/** @returns {null | { replacement: string|null, status: "rerouted"|"shut_down", source: string }} */
const retired = (provider, id) => RBY.get(provider + ":" + String(id || "").replace(/^models\//, "")) || null;
/* v2.189.2 — ROUTERS: model ids that are not one model but a router choosing a model per request. OpenRouter documents for
 * `openrouter/auto`: «each request is billed at the price of the model it is routed to, so it has no price of its own» and «the
 * response's `model` field tells you which model served it» (https://openrouter.ai/openrouter/auto/llms.txt,
 * https://openrouter.ai/docs/guides/routing/routers/auto-router). Its public list states no price (prompt/completion "-1").
 * So: no estimate is ever shown for it, the member sees ROUTER_NOTE next to it, and after a reply the app shows the `model` /
 * `usage.cost` the response itself reports — nothing else, never a guess. The app always SENDS the id the member chose. */
const ROUTERS = new Set(["openrouter:openrouter/auto"]);
const isRouter = (provider, id) => ROUTERS.has(provider + ":" + String(id || ""));
const ROUTER_NOTE = ["«OpenRouter Auto» يختار OpenRouter فيه النموذج لكل طلب، فقد يتغيّر النموذج الفعلي من طلب لآخر. التكلفة ليست ثابتة: تُحتسب بسعر النموذج الذي اختاره OpenRouter فعلاً، وتُخصم من حسابك ومفتاحك أنت في OpenRouter. لا نعرض سعراً تقديرياً له، ولا نغيّر اختيارك.",
  "With «OpenRouter Auto», OpenRouter picks the model for each request, so the actual model may change from one request to the next. The cost is not fixed: it is charged at the price of the model OpenRouter actually chose, to your own OpenRouter account and key. We show no estimated price for it and never change your choice."];
/** what Mujtama+ itself sends and reads today, whatever the model can do (adapters: text messages, text reply, optional JSON mode) */
const APP_SUPPORTS = { in: ["text"], out: ["text"], features: ["json"] };
const BY = new Map(CURATED.map((m) => [m.provider + ":" + m.id, m]));
/** @returns {null | { in: string[], out: string[], features: string[], source: string, verifiedAt: string, ctx?: number, name: string }} */
const curated = (provider, id) => BY.get(provider + ":" + id) || null;
/** flat capability list stored in ai_model_capabilities: chat + in:<m> + out:<m> + features */
const flat = (c) => [...(c.out.includes("text") ? ["chat"] : []), ...c.in.map((x) => "in:" + x), ...c.out.map((x) => "out:" + x), ...c.features];
module.exports = { CURATED, curated, flat, RETIRED, retired, APP_SUPPORTS, VERIFIED_AT: D, ROUTERS, isRouter, ROUTER_NOTE };
