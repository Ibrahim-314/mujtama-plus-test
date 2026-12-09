/* v2.186 — one server key switches every AI feature on: OPENROUTER_API_KEY (or OPENROUTER_API_KEY_FILE, lib/secrets.js).
 * When it is set and the feature's OWN env vars are absent, this fills the defaults the existing adapters already read:
 *   • assistant  (lib/assistant-lib.js)  ASSISTANT_API_KEY / ASSISTANT_BASE_URL / ASSISTANT_MODEL / ASSISTANT_MODEL_SMART / ASSISTANT_EMBED_MODEL
 *   • translate  (lib/translate.js)      provider «openrouter» (OpenAI-compatible chat path) — after deepl / openai, before libre
 *   • aihub free (services/aihub.js)     AIHUB_FREE_KEY + AIHUB_FREE_PROVIDER=openrouter + AIHUB_FREE_MODEL
 * Specific env vars always win (ASSISTANT_API_KEY, OPENAI_API_KEY, DEEPL_API_KEY, AIHUB_FREE_KEY, TRANSLATE_MODEL …).
 * Models: AI_MODEL_FAST (writing, replies, translation, the hub's free chat) and AI_MODEL_SMART (cited Q&A; defaults to FAST).
 * Slugs verified against https://openrouter.ai/api/v1/models and /api/v1/embeddings/models on 2026-12-09
 * (google/gemini-2.5-flash is no longer listed there; google/gemini-3.1-flash-lite is). Nothing here is a secret. */
const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
const DEFAULT_FAST = "google/gemini-3.1-flash-lite";
const DEFAULT_EMBED = "openai/text-embedding-3-small";
const APP_TITLE = "Mujtama Plus";
const DEFAULT_ORIGIN = "https://mujtama.plus";

const has = (v) => typeof v === "string" && v.trim() !== "";
/** the app URL OpenRouter shows as the referer (PUBLIC_ORIGIN, PUBLIC_URL, or the default) */
const appOrigin = (env) => (has(env.PUBLIC_ORIGIN) ? env.PUBLIC_ORIGIN : has(env.PUBLIC_URL) ? env.PUBLIC_URL : DEFAULT_ORIGIN).replace(/\/+$/, "");
/** OpenRouter's recommended attribution headers */
const openrouterHeaders = (env) => ({ "HTTP-Referer": appOrigin(env || {}), "X-Title": APP_TITLE });

/**
 * @param {Record<string,string|undefined>} env the env the service reads (process.env or a test env)
 * @param {(k: string) => string|null|undefined} [sec] secret reader (lib/secrets.secret in production; env lookup in tests)
 * @returns {Record<string,string|undefined>} a NEW object (never mutates env) with the OpenRouter defaults filled in
 */
function aiEnv(env, sec) {
  const read = sec || ((k) => env[k]);
  const key = read("OPENROUTER_API_KEY");
  if (!has(key)) return env;
  /** @type {Record<string,string|undefined>} */
  const out = { ...env, OPENROUTER_API_KEY: key };
  const fast = has(env.AI_MODEL_FAST) ? env.AI_MODEL_FAST : DEFAULT_FAST;
  const smart = has(env.AI_MODEL_SMART) ? env.AI_MODEL_SMART : fast;
  out.AI_MODEL_FAST = fast; out.AI_MODEL_SMART = smart;
  if (!has(read("ASSISTANT_API_KEY")) && !has(read("OPENAI_API_KEY"))) {
    out.ASSISTANT_API_KEY = key; out.ASSISTANT_VIA = "openrouter";
    if (!has(env.ASSISTANT_BASE_URL)) out.ASSISTANT_BASE_URL = OPENROUTER_BASE;
    if (!has(env.ASSISTANT_MODEL)) out.ASSISTANT_MODEL = fast;
    if (!has(env.ASSISTANT_MODEL_SMART)) out.ASSISTANT_MODEL_SMART = smart;
    if (!has(env.ASSISTANT_EMBED_MODEL)) out.ASSISTANT_EMBED_MODEL = DEFAULT_EMBED;
  }
  if (!has(read("AIHUB_FREE_KEY"))) { out.AIHUB_FREE_KEY = key; out.AIHUB_FREE_PROVIDER = "openrouter"; if (!has(env.AIHUB_FREE_MODEL)) out.AIHUB_FREE_MODEL = fast; }
  return out;
}

/* ---------- admin «اختبر الآن»: one tiny request, timed; never the text, never the key ---------- */
const CODES = { 400: "bad_request", 401: "bad_key", 403: "bad_key", 402: "quota", 404: "model_not_found", 429: "rate" };
/** an error → a stable code (aihub ProviderError .code, an HTTP .status, "provider 401" messages, timeouts) */
function errCode(e) {
  if (!e) return "provider_error";
  if (e.name === "TimeoutError" || e.name === "AbortError" || e.code === "timeout") return "timeout";
  if (typeof e.code === "string" && /^[a-z_]{3,40}$/.test(e.code)) return e.code;
  const st = Number(e.status) || Number((/\b([45]\d\d)\b/.exec(String(e.message || "")) || [])[1]) || 0;
  return CODES[st] || "provider_error";
}
/** one timed call → { ok, ms, code? }
 * @param {() => Promise<any>} fn @param {() => number} [now] */
async function probe(fn, now = Date.now) {
  const t0 = now();
  try { await fn(); return { ok: true, ms: Math.max(0, Math.round(now() - t0)) }; }
  catch (e) { return { ok: false, ms: Math.max(0, Math.round(now() - t0)), code: errCode(e) }; }
}

module.exports = { aiEnv, probe, errCode, appOrigin, openrouterHeaders, OPENROUTER_BASE, DEFAULT_FAST, DEFAULT_EMBED, APP_TITLE };
