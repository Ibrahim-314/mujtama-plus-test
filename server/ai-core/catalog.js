/* AI Core — provider catalogue (v2.188): the providers the registry seeds into ai_providers / ai_models at boot.
 * Moved from lib/aihub-lib.js (v2.77). Pluggable: registry.registerProvider() adds one at runtime without touching the core.
 * auth: oauth_pkce = official one-tap OAuth (OpenRouter), api_key = the member pastes a key from the provider's own page,
 * oauth_pending = listed but off until the provider approves our client (ChatGPT sign-in) — honest, no button.
 * billing: every provider bills the MEMBER's own account. `freeTier` only says the provider itself offers a limited free tier;
 * the app never presents a paid service as free and never pays for usage. */
"use strict";
const CATALOG = [
  { id: "openrouter", name: "OpenRouter", maker: "OpenRouter", auth: "oauth_pkce", base: "https://openrouter.ai/api/v1", models: "/models", defaultModel: "openrouter/auto", freeTier: true,
    blurb: "ضغطة واحدة تفتح لك نماذج ChatGPT وClaude وGemini وDeepSeek وغيرها من حسابك، ومنها نماذج مجانية.",
    privacy: "تُرسل رسالتك إلى OpenRouter ثم إلى مزوّد النموذج الذي تختاره، وتُحتسب على رصيدك في OpenRouter.", color: "#6467F2", mono: "OR" },
  { id: "chatgpt", name: "ChatGPT", maker: "OpenAI", auth: "oauth_pending", base: "https://api.openai.com/v1", models: "/models", defaultModel: "", freeTier: false,
    blurb: "سجّل دخولك بحساب ChatGPT واستخدم اشتراك Plus أو Pro داخل التطبيق دون أي مفتاح.",
    privacy: "يُستخدم اشتراكك في ChatGPT بإذنك، ويمكنك فصل الربط متى شئت من إعدادات ChatGPT أو من هنا.", color: "#10A37F", mono: "GPT" },
  { id: "gemini", name: "Gemini", maker: "Google", auth: "api_key", base: "https://generativelanguage.googleapis.com/v1beta/openai", models: "/models", keyUrl: "https://aistudio.google.com/app/apikey", keyPrefix: /^AIza[0-9A-Za-z_-]{30,}$/, defaultModel: "gemini-2.5-flash", freeTier: true,
    blurb: "مفتاح مجاني من Google AI Studio بدقيقة واحدة، بحدود استخدام يومية مجانية.",
    steps: ["افتح Google AI Studio وسجّل دخولك بحساب Google", "اضغط «Create API key»", "انسخ المفتاح والصقه هنا"],
    privacy: "في الطبقة المجانية قد تستخدم Google ما ترسله لتحسين منتجاتها. لا ترسل معلومات خاصة.", color: "#4285F4", mono: "G" },
  { id: "groq", name: "Groq", maker: "Groq", auth: "api_key", base: "https://api.groq.com/openai/v1", models: "/models", keyUrl: "https://console.groq.com/keys", keyPrefix: /^gsk_[0-9A-Za-z]{20,}$/, defaultModel: "openai/gpt-oss-120b", freeTier: true,
    blurb: "سريع جداً، ومفتاحه مجاني بحدود يومية.",
    steps: ["افتح لوحة Groq وسجّل دخولك", "اضغط «Create API Key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى Groq لمعالجتها فقط.", color: "#F55036", mono: "Gq" },
  { id: "openai", name: "OpenAI API", maker: "OpenAI", auth: "api_key", base: "https://api.openai.com/v1", models: "/models", keyUrl: "https://platform.openai.com/api-keys", keyPrefix: /^sk-[0-9A-Za-z_-]{20,}$/, defaultModel: "gpt-4o-mini", freeTier: false,
    blurb: "نماذج GPT عبر منصة مطوري OpenAI، بالدفع حسب الاستخدام من رصيدك.",
    steps: ["افتح منصة OpenAI وسجّل دخولك", "اضغط «Create new secret key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى OpenAI وتُحتسب على رصيدك في المنصة.", color: "#0D0D0D", mono: "AI" },
  { id: "anthropic", name: "Claude", maker: "Anthropic", auth: "api_key", base: "https://api.anthropic.com/v1", models: "/models", keyUrl: "https://console.anthropic.com/settings/keys", keyPrefix: /^sk-ant-[0-9A-Za-z_-]{20,}$/, defaultModel: "", freeTier: false,
    blurb: "نماذج Claude من Anthropic، بالدفع حسب الاستخدام من رصيدك.",
    steps: ["افتح لوحة Anthropic وسجّل دخولك", "اضغط «Create Key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى Anthropic وتُحتسب على رصيدك.", color: "#D97757", mono: "C",
    extraHeaders: (key) => ({ "x-api-key": key, "anthropic-version": "2023-06-01" }) },
  { id: "deepseek", name: "DeepSeek", maker: "DeepSeek", auth: "api_key", base: "https://api.deepseek.com", models: "/models", keyUrl: "https://platform.deepseek.com/api_keys", keyPrefix: /^sk-[0-9A-Za-z]{20,}$/, defaultModel: "deepseek-chat", freeTier: false,
    blurb: "نماذج قوية بأسعار منخفضة جداً.",
    steps: ["افتح منصة DeepSeek وسجّل دخولك", "اضغط «Create new API key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى DeepSeek وتُحتسب على رصيدك.", color: "#4D6BFE", mono: "DS" },
  { id: "mistral", name: "Mistral", maker: "Mistral AI", auth: "api_key", base: "https://api.mistral.ai/v1", models: "/models", keyUrl: "https://console.mistral.ai/api-keys", defaultModel: "mistral-small-latest", freeTier: false,
    blurb: "نماذج أوروبية سريعة، وفيها خطة تجريبية.",
    steps: ["افتح لوحة Mistral وسجّل دخولك", "اختر «API Keys» ثم «Create new key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى Mistral وتُحتسب على حسابك.", color: "#FA520F", mono: "M" },
  { id: "xai", name: "Grok", maker: "xAI", auth: "api_key", base: "https://api.x.ai/v1", models: "/models", keyUrl: "https://console.x.ai", keyPrefix: /^xai-[0-9A-Za-z]{20,}$/, defaultModel: "", freeTier: false,
    blurb: "نماذج Grok من xAI، بالدفع حسب الاستخدام.",
    steps: ["افتح لوحة xAI وسجّل دخولك", "أنشئ مفتاح API جديداً", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى xAI وتُحتسب على رصيدك.", color: "#111111", mono: "X" }
];
const EN = {
  openrouter: { blurb: "One tap opens ChatGPT, Claude, Gemini, DeepSeek and more from your own account, including free models." },
  chatgpt: { blurb: "Sign in with your ChatGPT account and use your Plus or Pro plan in the app, no key needed." },
  gemini: { blurb: "A free key from Google AI Studio in a minute, with free daily limits.", steps: ["Open Google AI Studio and sign in with your Google account", "Tap «Create API key»", "Copy the key and paste it here"] },
  groq: { blurb: "Very fast, with a free key and daily limits.", steps: ["Open the Groq console and sign in", "Tap «Create API Key»", "Copy the key and paste it here"] },
  openai: { blurb: "GPT models through the OpenAI developer platform, paid per use from your credit.", steps: ["Open the OpenAI platform and sign in", "Tap «Create new secret key»", "Copy the key and paste it here"] },
  anthropic: { blurb: "Claude models from Anthropic, paid per use from your credit.", steps: ["Open the Anthropic console and sign in", "Tap «Create Key»", "Copy the key and paste it here"] },
  deepseek: { blurb: "Strong models at very low prices.", steps: ["Open the DeepSeek platform and sign in", "Tap «Create new API key»", "Copy the key and paste it here"] },
  mistral: { blurb: "Fast European models, with a trial plan.", steps: ["Open the Mistral console and sign in", "Choose «API Keys», then «Create new key»", "Copy the key and paste it here"] },
  xai: { blurb: "Grok models from xAI, paid per use.", steps: ["Open the xAI console and sign in", "Create a new API key", "Copy the key and paste it here"] }
};
for (const p of CATALOG) if (EN[p.id]) p.en = EN[p.id];
/** extra capability hints per seeded default model (the live model list comes from the provider with the member's key) */
const CAPS = ["chat", "json"];
module.exports = { CATALOG, CAPS };
