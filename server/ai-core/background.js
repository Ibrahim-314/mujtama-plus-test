/* AI Core — «خلفية من وصفك» (v2.233): one portrait phone wallpaper generated from the member's own description, on the member's OWN
 * AI connection (BYOK — the app pays nothing and holds no app key), saved in the app's existing storage under the member, and offered
 * as the custom background of «المظهر والتخصيص».
 *   • connection: the same choice as every AI request (router.pick: the connection routed to this feature → the member's default → the
 *     member's only connection). Several and no default → 409 choose_default. None → 409 no_ai_connection. Never another provider.
 *   • provider: only connectors whose adapter implements image() (capabilities.js «image_generation»: OpenAI, Gemini, xAI, OpenRouter) — any other
 *     → 409 image_unsupported naming the providers that work. Vault + active Plus are checked first, like every AI use (perms.requireUse).
 *   • prompt: the member's description (3..300 characters) wrapped in a fixed brief: portrait phone wallpaper, calm, no text / logos /
 *     watermark. Neither the description nor the image is ever logged; the key travels only in the adapter's request headers.
 *   • limit: DAILY_LIMIT successful images per member per UTC day, counted from ai_usage_records (feature «background», so it survives
 *     restarts and holds across nodes) + one generation at a time per member + the `ai_background` burst limit (lib/core.js LIMITS).
 *   • file: re-encoded by lib/images.wallpaper (ffmpeg: 720×1280 centre crop, metadata stripped, WebP ≤ MAX_BYTES) and stored as
 *     pf-<uid>-aibg-<12 hex>.webp — the profile-image prefix, so account erasure (compliance.js), the deleted-account media gate
 *     (media.js) and the erasure guard already cover it, and it is served by /media/ like profile images.
 *   • recent: the member's last RECENT_MAX images in user_prefs (namespace «aibg», reserved: only this module writes it). Older files
 *     are deleted unless the member still uses one as a background (ui.bgCustom / ui.chatBgCustom).
 * docs/AI-PROVIDERS.md «توليد الصور» lists the verified endpoints and model names. */
"use strict";
const crypto = require("node:crypto");
const IMG = require("../lib/images");

const DAILY_LIMIT = 10; // successful AI backgrounds per member per day — the ONE place this limit is set
const RECENT_MAX = 6, PROMPT_MIN = 3, PROMPT_MAX = 300, MAX_BYTES = 350 * 1024, MAX_INPUT = 25 * 1024 * 1024;
const FEATURE = "background";
/* v2.233.2 — Gemini backgrounds use Nano Banana 3, which has no free tier (https://aistudio.google.com/docs/models/gemini-nano-banana-3) */
const GEMINI_PAID_HINT = "خلفيات Gemini تستخدم Nano Banana 3، وهو متاح بمفتاح Gemini مدفوع فقط (مشروع مفعّل فيه الفوترة). مفتاحك على الطبقة المجانية أو رصيده غير كافٍ.";
const GEMINI_PAID_REMEDY = "فعّل الفوترة لمشروعك في Google AI Studio ‹Billing› ثم جرّب ثانية، أو اجعل مزوّداً آخر يولّد الصور اتصالك الافتراضي.";
const NS = "aibg";
const keyRe = (uid) => new RegExp(`^pf-${String(uid).replace(/[^a-z0-9_]/gi, "")}-aibg-[0-9a-f]{12}\\.webp$`);
/** the provider brief around the member's description (English instructions read best by every image model; the description stays as written) */
const brief = (text) => "Create a vertical portrait (9:16) phone wallpaper to sit behind an app's interface. Calm and soft: gentle light, smooth gradients, " +
  "an uncluttered composition with quiet areas, no busy detail in the middle. Absolutely no text, letters, numbers, words, captions, logos, " +
  "signatures, frames, borders, user-interface elements or watermarks. Scene described by the member (it may be in Arabic): " + text;

/** @param {{ db: any, registry: any, connections: any, perms: any, router: any, usage: any, storage: any, guard?: any, now: () => string, logger?: any, fetchImpl?: any, referer?: string }} d */
module.exports = function createBackground({ db, registry, connections, perms, router, usage, storage, guard, now, logger = console, fetchImpl, referer }) {
  const { fail } = perms;
  const busy = new Set();
  /** connectors that implement image generation (read from the adapters themselves — no network) */
  const providers = () => registry.ids().filter((id) => {
    const def = registry.def(id); if (!def || def.unsupported || def.auth === "oauth_pending") return false;
    try { return typeof registry.adapter(id, "capability-probe-no-network").image === "function"; } catch { return false; }
  }).map((id) => ({ id, name: registry.def(id).name }));
  const providerNames = () => providers().map((p) => p.name).join(" أو ");
  const today = () => now().slice(0, 10);
  async function used(uid) {
    const r = await db.get("SELECT COUNT(*) AS n FROM ai_usage_records WHERE user_id=$1 AND feature=$2 AND day=$3 AND status='ok'", [uid, FEATURE, today()]);
    return Number(r?.n) || 0;
  }
  async function readPref(uid, ns, key) {
    const r = await db.get("SELECT value FROM user_prefs WHERE user_id=$1 AND ns=$2 AND key=$3", [uid, ns, key]);
    try { return r ? JSON.parse(r.value) : null; } catch { return null; }
  }
  async function recent(uid) {
    const list = await readPref(uid, NS, "recent"), re = keyRe(uid);
    return (Array.isArray(list) ? list : []).filter((x) => x && typeof x.key === "string" && re.test(x.key)).slice(0, RECENT_MAX)
      .map((x) => ({ url: storage.publicUrl(x.key), at: typeof x.at === "string" ? x.at : null }));
  }
  /** the member's own stored AI background? (prefs validation: no external or foreign url can become a background) */
  async function ownUrl(uid, url) {
    if (typeof url !== "string" || url.length > 400) return false;
    const k = url.slice(url.lastIndexOf("/") + 1);
    if (!keyRe(uid).test(k) || storage.publicUrl(k) !== url) return false;
    try { return typeof storage.has === "function" ? !!(await storage.has(k)) : !!(await storage.get(k)); } catch { return false; }
  }
  /** older files out: everything under pf-<uid>-aibg- that is neither in the recent list nor a background the member uses now */
  async function sweep(uid, keep) {
    if (typeof storage.list !== "function") return;
    const ui = await Promise.all(["bgCustom", "chatBgCustom"].map((k) => readPref(uid, "ui", k)));
    const inUse = new Set(ui.filter((u) => typeof u === "string" && u).map((u) => u.slice(u.lastIndexOf("/") + 1)));
    for (const f of await storage.list(`pf-${uid}-aibg-`).catch(() => [])) {
      if (keep.has(f.key) || inUse.has(f.key)) continue;
      try { await storage.del(f.key); } catch (e) { logger.warn?.("ai background: old file not deleted", { code: e?.code || e?.status || "storage" }); }
    }
  }
  async function state(user) {
    const conn = await router.pick(user, FEATURE, null).catch(() => null);
    return { limit: DAILY_LIMIT, used: await used(user.id), recent: await recent(user.id), providers: providers(),
      connection: conn ? { provider: conn.provider_id, name: registry.def(conn.provider_id)?.name || conn.provider_id, images: providers().some((p) => p.id === conn.provider_id) } : null };
  }
  function cleanPrompt(v) {
    if (typeof v !== "string") throw fail(400, "bad_prompt", "اكتب وصفاً للخلفية");
    // eslint-disable-next-line no-control-regex
    const t = v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
    const n = [...t].length;
    if (n < PROMPT_MIN) throw fail(400, "bad_prompt", `اكتب وصفاً من ${PROMPT_MIN} أحرف على الأقل`);
    if (n > PROMPT_MAX) throw fail(400, "bad_prompt", `الوصف أطول من ${PROMPT_MAX} حرف`);
    return t;
  }
  async function generate(user, body = {}) {
    const text = cleanPrompt(body.prompt);
    await perms.requireUse(user);
    const c = await router.pick(user, FEATURE, null);
    if (!c) throw fail(409, "no_ai_connection", "اربط حساب مزوّد ذكاء أولاً من مركز الذكاء، ثم ولّد خلفيتك.", { href: "#/aihub", providers: providers() });
    const list = providers();
    if (!list.some((p) => p.id === c.provider_id)) {
      throw fail(409, "image_unsupported", `اتصالك الحالي (${registry.def(c.provider_id)?.name || c.provider_id}) لا يولّد صوراً. الخلفيات بالذكاء تعمل مع ${providerNames()} — اجعل أحدها اتصالك الافتراضي في مركز الذكاء.`, { href: "#/aihub", providers: list });
    }
    const p = await registry.provider(c.provider_id);
    if (!p || !Number(p.row.enabled)) throw fail(403, "provider_disabled", "هذا المزوّد موقوف مؤقتاً من الإدارة");
    if (c.status === "needs_relink" || c.status === "revoked") throw fail(409, "needs_relink", "أعد ربط حسابك لدى هذا المزوّد من مركز الذكاء", { href: "#/aihub/connection/" + c.id });
    const n = await used(user.id);
    if (n >= DAILY_LIMIT) throw fail(429, "image_limit", `وصلت حد اليوم (${DAILY_LIMIT} خلفيات). جرّب بكرة.`, { limit: DAILY_LIMIT, used: n });
    if (busy.has(user.id)) throw fail(409, "image_busy", "خلفيتك السابقة قيد التوليد، انتظر لحظات.");
    busy.add(user.id);
    try {
      const key = await connections.secretOf(user.id, c.id);
      if (!key) { await connections.setStatus(user.id, c.id, "needs_relink"); throw fail(409, "needs_relink", "أعد ربط حسابك لدى هذا المزوّد من مركز الذكاء", { href: "#/aihub/connection/" + c.id }); }
      const ad = registry.adapter(c.provider_id, key, { fetchImpl, referer });
      let out;
      try { out = await ad.image({ prompt: brief(text), size: "portrait" }); }
      catch (e) {
        const code = e instanceof registry.ProviderError ? e.code : "provider_error";
        if (code === "bad_key") await connections.markBadCredential(user.id, c.id, c.method);
        // v2.234.1: an image refusal is recorded but never changes the connection status — an image model can be paid-only while
        // chat on the same key still works. A really exhausted account is marked by the chat path and by «test connection».
        await connections.noteError(user.id, c.id, code);
        await usage.record(user.id, { connectionId: c.id, providerId: c.provider_id, model: ad.imageModel || null, feature: FEATURE, ok: false, code }).catch(() => { });
        // v2.233.2: Nano Banana 3 (gemini-nano-banana-3) is Paid Tier only — a free-tier Gemini key lands here as `quota`
        if (code === "quota" && c.provider_id === "gemini") throw fail(402, "quota", GEMINI_PAID_HINT, { remedy: GEMINI_PAID_REMEDY, href: "https://aistudio.google.com/billing" });
        throw e instanceof registry.ProviderError ? connections.mapErr(e) : fail(502, "provider_error", connections.MSG.provider_error); // never the provider's raw text
      }
      await connections.touch(user.id, c.id);
      const raw = Buffer.from(String(out?.data || ""), "base64");
      let webp = null;
      if (raw.length && raw.length <= MAX_INPUT && IMG.sniff(raw)) { try { webp = await IMG.wallpaper(raw, { maxBytes: MAX_BYTES }); } catch { webp = null; } }
      // the provider answered (and billed the member's account): logged as one request whatever happens to the file
      await usage.record(user.id, { connectionId: c.id, providerId: c.provider_id, model: out?.model || ad.imageModel || null, feature: FEATURE, ok: !!webp, code: webp ? null : "image_invalid" });
      if (!webp) throw fail(502, "image_invalid", "وصلت صورة لا نقدر نستخدمها. جرّب ثانية.");
      const k = `pf-${user.id}-aibg-${crypto.randomBytes(6).toString("hex")}.webp`;
      await (guard || { write: (_u, fn) => fn() }).write(user.id, async () => {
        await storage.put(k, webp, "image/webp");
        const prev = (await readPref(user.id, NS, "recent")) || [];
        const next = [{ key: k, at: now() }, ...(Array.isArray(prev) ? prev : []).filter((x) => x && typeof x.key === "string" && keyRe(user.id).test(x.key) && x.key !== k)].slice(0, RECENT_MAX);
        await db.run("INSERT INTO user_prefs(user_id,ns,key,value,updated_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT (user_id, ns, key) DO UPDATE SET value=$4, updated_at=$5", [user.id, NS, "recent", JSON.stringify(next), now()]);
        return next;
      }, async () => { await storage.del(k).catch(() => { }); });
      const rec = await recent(user.id);
      await sweep(user.id, new Set(rec.map((x) => x.url.slice(x.url.lastIndexOf("/") + 1)))).catch(() => { });
      return { url: storage.publicUrl(k), recent: rec, used: n + 1, limit: DAILY_LIMIT, provider: c.provider_id };
    } finally { busy.delete(user.id); }
  }
  return { generate, state, ownUrl, providers, brief, DAILY_LIMIT, RECENT_MAX, PROMPT_MIN, PROMPT_MAX, MAX_BYTES, NS };
};
module.exports.DAILY_LIMIT = DAILY_LIMIT;
