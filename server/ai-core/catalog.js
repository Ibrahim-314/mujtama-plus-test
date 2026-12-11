/* AI Core — provider catalogue (v2.188): the providers the registry seeds into ai_providers / ai_models at boot.
 * Moved from lib/aihub-lib.js (v2.77). Pluggable: registry.registerProvider() adds one at runtime without touching the core.
 * auth: oauth_pkce = official one-tap OAuth (OpenRouter), api_key = the member pastes a key from the provider's own page,
 * oauth_pending = listed but off until the provider approves our client (ChatGPT sign-in) — honest, no button.
 * billing: every provider bills the MEMBER's own account. `freeTier` only says the provider itself offers a limited free tier;
 * the app never presents a paid service as free and never pays for usage. */
"use strict";
/* v2.189 (phase 2): every provider is wired to its OWN documented API — `adapter` picks the wire format:
 *   openai_compatible  OpenAI, DeepSeek, Mistral, Groq, xAI, OpenRouter (each documents an OpenAI-style /chat/completions + GET /models)
 *   gemini             Google's native Gemini API (x-goog-api-key, GET /v1beta/models, POST /v1beta/models/{m}:generateContent)
 *   anthropic          Anthropic's native Messages API (x-api-key + anthropic-version, GET /v1/models, POST /v1/messages)
 * `keyCheck` is the free, documented endpoint that proves a key is valid (no tokens spent): the model list, except OpenRouter whose
 * catalogue is public, so its GET /api/v1/key is used. `docs` are the official pages these facts were verified against (2026-12-11);
 * docs/AI-PROVIDERS.md keeps the details. `keyPrefix` is enforced only where the provider documents the prefix (Anthropic sk-ant-,
 * OpenRouter sk-or-); elsewhere only the shape is checked, so a new key format never locks a member out. No provider here has been
 * exercised with a REAL key yet (mocked HTTP only) — `realTested` stays false until the owner runs docs/AI-PROVIDERS.md §manual. */
const VERIFIED = "2026-12-11";
const CATALOG = [
  { id: "openrouter", name: "OpenRouter", maker: "OpenRouter", auth: "oauth_pkce", adapter: "openai_compatible", base: "https://openrouter.ai/api/v1", models: "/models/user", keyCheck: "/key", defaultModel: "openrouter/auto", freeTier: true,
    keyPrefix: /^sk-or-[0-9A-Za-z_-]{16,}$/, docs: ["https://openrouter.ai/docs/guides/overview/auth/oauth", "https://openrouter.ai/docs/api-reference/errors", "https://openrouter.ai/docs/api/api-reference/models/get-models", "https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key"],
    blurb: "ضغطة واحدة تفتح لك نماذج ChatGPT وClaude وGemini وDeepSeek وغيرها من حسابك أنت في OpenRouter، ويُحتسب الاستخدام على رصيدك هناك بسعر كل نموذج.",
    privacy: "تُرسل رسالتك إلى OpenRouter ثم إلى مزوّد النموذج الذي تختاره، وتُحتسب على رصيدك في OpenRouter.", color: "#6467F2", mono: "OR" },
  { id: "chatgpt", name: "ChatGPT", maker: "OpenAI", auth: "oauth_pending", adapter: "openai_compatible", base: "https://api.openai.com/v1", models: "/models", defaultModel: "", freeTier: false, unsupported: true,
    docs: ["https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus", "https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform"],
    blurb: "اشتراك ChatGPT (Plus أو Pro) لا يشمل الوصول البرمجي (API)، وOpenAI لا تتيح ربط الاشتراك بتطبيقات أخرى. لاستخدام نماذج OpenAI هنا اربط «OpenAI API» بمفتاح من منصة المطورين.",
    privacy: "لا يُربط اشتراك ChatGPT بمجتمع بلس؛ استخدم مفتاح OpenAI API من حسابك.", color: "#10A37F", mono: "GPT" },
  { id: "gemini", name: "Gemini", maker: "Google", auth: "api_key", adapter: "gemini", base: "https://generativelanguage.googleapis.com/v1beta", models: "/models", keyUrl: "https://aistudio.google.com/app/apikey", defaultModel: "gemini-4-hydrogen", freeTier: true,
    docs: ["https://aistudio.google.com/api-reference/models", "https://aistudio.google.com/api-reference/generate-content/generate-content", "https://aistudio.google.com/docs/api-errors", "https://aistudio.google.com/docs/troubleshooting", "https://aistudio.google.com/docs/models"],
    blurb: "مفتاح من Google AI Studio بدقيقة واحدة، وفيه طبقة مجانية بحدود يومية (حسب أهلية مشروعك لدى Google).",
    steps: ["افتح Google AI Studio وسجّل دخولك بحساب Google", "اضغط «Create API key»", "انسخ المفتاح والصقه هنا"],
    privacy: "في الطبقة المجانية قد تستخدم Google ما ترسله لتحسين منتجاتها. لا ترسل معلومات خاصة.", color: "#4285F4", mono: "G" },
  { id: "groq", name: "Groq", maker: "Groq", auth: "api_key", adapter: "openai_compatible", base: "https://api.groq.com/openai/v1", models: "/models", keyUrl: "https://console.groq.com/keys", defaultModel: "openai/gpt-oss-120b", freeTier: true,
    docs: ["https://console.groq.com/docs/api-reference", "https://console.groq.com/docs/errors", "https://console.groq.com/docs/models"],
    blurb: "سريع جداً. لدى Groq طبقة مجانية محدودة لبعض الحسابات، بشروطه وحدوده هو.",
    steps: ["افتح لوحة Groq وسجّل دخولك", "اضغط «Create API Key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى Groq لمعالجتها فقط.", color: "#F55036", mono: "Gq" },
  { id: "openai", name: "OpenAI API", maker: "OpenAI", auth: "api_key", adapter: "openai_compatible", base: "https://api.openai.com/v1", models: "/models", keyUrl: "https://platform.openai.com/api-keys", defaultModel: "gpt-6-luna", freeTier: false,
    docs: ["https://developers.openai.com/api/reference/resources/models/methods/list", "https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create", "https://developers.openai.com/api/docs/guides/error-codes", "https://developers.openai.com/api/docs/models"],
    blurb: "نماذج GPT عبر منصة مطوري OpenAI، بالدفع حسب الاستخدام من رصيدك. اشتراك ChatGPT لا يشمل هذا.",
    steps: ["افتح منصة OpenAI وسجّل دخولك", "اضغط «Create new secret key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى OpenAI وتُحتسب على رصيدك في المنصة.", color: "#0D0D0D", mono: "AI" },
  { id: "anthropic", name: "Claude", maker: "Anthropic", auth: "api_key", adapter: "anthropic", base: "https://api.anthropic.com/v1", models: "/models", keyUrl: "https://platform.claude.com/keys/api-keys", keyPrefix: /^sk-ant-[0-9A-Za-z_-]{20,}$/, defaultModel: "claude-haiku-5-5", freeTier: false,
    docs: ["https://platform.claude.com/docs/en/api/versioning", "https://docs.claude.com/en/api/models-list", "https://docs.claude.com/en/api/errors", "https://platform.claude.com/docs/en/manage-claude/api-keys", "https://platform.claude.com/docs/en/about-claude/models/overview"],
    blurb: "نماذج Claude من Anthropic، بالدفع حسب الاستخدام من رصيدك. اشتراك Claude Pro لا يشمل الـ API.",
    steps: ["افتح لوحة Claude (Console) وسجّل دخولك", "اضغط «Create Key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى Anthropic وتُحتسب على رصيدك.", color: "#D97757", mono: "C" },
  { id: "deepseek", name: "DeepSeek", maker: "DeepSeek", auth: "api_key", adapter: "openai_compatible", base: "https://api.deepseek.com", models: "/models", keyUrl: "https://platform.deepseek.com/api_keys", defaultModel: "deepseek-flash", freeTier: false,
    docs: ["https://api-docs.deepseek.com/api/list-models", "https://api-docs.deepseek.com/quick_start/error_codes", "https://api-docs.deepseek.com/quick_start/pricing"],
    blurb: "نماذج قوية، بالدفع حسب الاستخدام من رصيدك لدى DeepSeek.",
    steps: ["افتح منصة DeepSeek وسجّل دخولك", "اضغط «Create new API key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى DeepSeek وتُحتسب على رصيدك.", color: "#4D6BFE", mono: "DS" },
  { id: "mistral", name: "Mistral", maker: "Mistral AI", auth: "api_key", adapter: "openai_compatible", base: "https://api.mistral.ai/v1", models: "/models", keyUrl: "https://console.mistral.ai/api-keys", defaultModel: "mistral-small-latest", freeTier: false,
    docs: ["https://docs.mistral.ai/llms/api/endpoint/models/llms.txt", "https://docs.mistral.ai/llms/models/llms.txt"],
    blurb: "نماذج أوروبية سريعة. لدى Mistral خطة تجريبية بشروطها هي.",
    steps: ["افتح لوحة Mistral وسجّل دخولك", "اختر «API Keys» ثم «Create new key»", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى Mistral وتُحتسب على حسابك.", color: "#FA520F", mono: "M" },
  { id: "xai", name: "Grok", maker: "xAI", auth: "api_key", adapter: "openai_compatible", base: "https://api.x.ai/v1", models: "/models", keyUrl: "https://console.x.ai", defaultModel: "grok-4.3", freeTier: false,
    docs: ["https://docs.grok.com/developers/rest-api-reference/inference/models", "https://docs.grok.com/developers/debugging", "https://docs.grok.com/developers/models"],
    blurb: "نماذج Grok من xAI، بالدفع حسب الاستخدام.",
    steps: ["افتح لوحة xAI وسجّل دخولك", "أنشئ مفتاح API جديداً", "انسخ المفتاح والصقه هنا"],
    privacy: "تُرسل رسالتك إلى xAI وتُحتسب على رصيدك.", color: "#111111", mono: "X" }
];
for (const p of CATALOG) { p.verifiedAt = VERIFIED; p.realTested = false; }
const EN = {
  openrouter: { blurb: "One tap opens ChatGPT, Claude, Gemini, DeepSeek and more from your own OpenRouter account; usage is billed to your OpenRouter credit at each model's price." },
  chatgpt: { blurb: "A ChatGPT plan (Plus or Pro) does not include API access, and OpenAI offers no way to link it to other apps. To use OpenAI models here, link «OpenAI API» with a key from the developer platform." },
  gemini: { blurb: "A key from Google AI Studio in a minute, with a limited free tier (if Google deems your project eligible).", steps: ["Open Google AI Studio and sign in with your Google account", "Tap «Create API key»", "Copy the key and paste it here"] },
  groq: { blurb: "Very fast. Groq has a limited free tier for some accounts, on its own terms and limits.", steps: ["Open the Groq console and sign in", "Tap «Create API Key»", "Copy the key and paste it here"] },
  openai: { blurb: "GPT models through the OpenAI developer platform, paid per use from your credit. A ChatGPT plan does not include this.", steps: ["Open the OpenAI platform and sign in", "Tap «Create new secret key»", "Copy the key and paste it here"] },
  anthropic: { blurb: "Claude models from Anthropic, paid per use from your credit. A Claude Pro plan does not include the API.", steps: ["Open the Claude Console and sign in", "Tap «Create Key»", "Copy the key and paste it here"] },
  deepseek: { blurb: "Strong models, paid per use from your DeepSeek balance.", steps: ["Open the DeepSeek platform and sign in", "Tap «Create new API key»", "Copy the key and paste it here"] },
  mistral: { blurb: "Fast European models. Mistral has a trial plan on its own terms.", steps: ["Open the Mistral console and sign in", "Choose «API Keys», then «Create new key»", "Copy the key and paste it here"] },
  xai: { blurb: "Grok models from xAI, paid per use.", steps: ["Open the xAI console and sign in", "Create a new API key", "Copy the key and paste it here"] }
};
for (const p of CATALOG) if (EN[p.id]) p.en = EN[p.id];
/** capability rows of a seeded default model when no verified entry exists in models-curated.js (legacy, phase 1) */
const CAPS = ["chat", "json"];
/** shown to members: a consumer chat subscription is not API access (official pages in docs/AI-PROVIDERS.md) */
const CONSUMER_NOTE = ["اشتراكات المحادثة الاستهلاكية (ChatGPT Plus، Claude Pro، Google AI Pro / Gemini Advanced) لا تعطي وصولاً برمجياً (API). تحتاج مفتاح API من منصة المطورين لدى المزوّد، والاستخدام يُحتسب هناك. بعض الخطط العليا تمنح رصيد API شهرياً، لكنه يُستخدم أيضاً بمفتاح API من المنصة.",
  "Consumer chat plans (ChatGPT Plus, Claude Pro, Google AI Pro / Gemini Advanced) do not include API access. You need an API key from the provider's developer platform, billed there. Some higher plans grant monthly API credit, but it is still used with a developer-platform API key."];
/* v2.189.2 — cost responsibility, shown once where a member adds a connection or picks a model (owner brief 2026-12-11). No price,
 * no «free» promise: a provider's free tier (where one exists) is its own, for some accounts, on its own terms. */
const COST_NOTE = (name) => [`تربط حسابك أنت ومفتاح API الخاص بك لدى ${name}. قد يكون استخدام الـ API مدفوعاً حسب أسعار ${name}، وتدفع له مباشرة. اشتراك Plus Pro لا يشمل رصيد API ولا يدفع تكلفة النماذج، ومجتمع بلس لا يضمن أن أي نموذج أو خطة مجانية. راجع أسعار ${name} وحدوده قبل إرسال الطلبات.`,
  `You link your own ${name} account and API key. API use may be paid at ${name}'s prices, and you pay ${name} directly. Plus Pro does not include API credit or pay for model usage, and Mujtama+ does not guarantee that any model or plan is free. Check ${name}'s pricing and limits before sending requests.`];
module.exports = { CATALOG, CAPS, CONSUMER_NOTE, VERIFIED, COST_NOTE };
