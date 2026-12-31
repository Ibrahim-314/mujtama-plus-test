/* Mujtama+ AI Core (v2.188 phase 1 · v2.189 phase 2: native Gemini/Anthropic adapters, connection tests, per-connection model
 * lists with verified capabilities, member defaults, admin integration status, vault re-encryption tool — docs/AI-PROVIDERS.md) — one BYOK AI engine for the whole app. Docs: docs/AI-CORE.md.
 *   vault.js         Secure Credential Vault (AES-256-GCM, AI_VAULT_KEY, key_id/version for rotation, no fallback key)
 *   registry.js      Provider Manager + Model Registry (pluggable adapters / providers)
 *   connections.js   Provider Connections (API key or OAuth PKCE; many per provider per member; masked tail only)
 *   router.js        Model Router (feature → connection → model → adapter; usage; status)
 *   permissions.js   auth, active Plus via the current membership, ownership, vault state
 *   conversations.js Conversation Manager · usage.js Usage Tracker · audit.js Audit Logger · consumers.js world hooks
 *   streams.js       (v2.190) streamed chat turns: SSE, stop, reconnect without a second request, usage logged once per send id
 *   capabilities.js  (v2.190) connector capability (what Mujtama+ implements) ≠ model capability (what a model advertises)
 *   files.js · attachments.js (v2.191) image / document input: real-type checks, limits, text extraction, per-connector wire format
 *   background.js    (v2.233) «خلفية من وصفك»: an AI wallpaper from the member's description (image generation, BYOK)
 *   legacy-import.js re-encrypts the archived v2.77 links into the vault (idempotent)
 *   routes.js        /api/ai-core/* and /api/admin/ai-core
 * Every member uses their OWN provider account; the app pays nothing, buys no credits and keeps no app AI key. */
"use strict";
const { id: newId } = require("../lib/core");
const { createVault } = require("./vault");

/** @param {any} ctx @param {{ env?: Record<string,string|undefined>, fetch?: typeof fetch, now?: () => Date, isPlus?: (uid: string) => any, legacyImport?: boolean }} [opts] */
module.exports = function createAICore(ctx, opts = {}) {
  const { db } = ctx;
  const env = opts.env || process.env;
  const secret = opts.env ? (k) => env[k] ?? null : (k) => require("../lib/secrets").secret(k);
  const clock = () => (opts.now ? opts.now() : new Date()).getTime();
  const now = () => new Date(clock()).toISOString();
  const fetchImpl = opts.fetch || fetch;
  const logger = (() => { try { return require("../lib/log").log; } catch { return console; } })();
  const vault = createVault({ env, secret });
  const audit = require("./audit")({ db, now, newId, appAudit: ctx.audit, logger });
  const registry = require("./registry")({ db, now, audit });
  const perms = require("./permissions")({ db, vault, membership: () => ctx.services?.membership, isPlusOverride: opts.isPlus });
  const publicOrigin = (req) => env.PUBLIC_ORIGIN || `${req?.headers?.["x-forwarded-proto"] && ctx.config?.trustProxy ? String(req.headers["x-forwarded-proto"]).split(",")[0] : "http"}://${req?.headers?.host || "localhost"}`;
  const connections = require("./connections")({ db, vault, registry, perms, audit, now, newId, fetchImpl, clock, publicOrigin });
  const usage = require("./usage")({ db, now, newId });
  const isMinor = async (uid) => { try { return !!(await ctx.services?.minors?.isMinorUser?.(uid)); } catch { return false; } };
  // v2.191 (phase 4): image / file input — stored in the app's existing storage, sent only with the member's own send
  const attachments = require("./attachments")({ db, storage: ctx.storage, perms, now, newId, logger, guard: ctx.erasureGuard });
  const router = require("./router")({ db, registry, connections, perms, usage, isMinor, fetchImpl, referer: env.PUBLIC_ORIGIN, clock, attachments });
  const conversations = require("./conversations")({ db, router, perms, now, newId, connections, attachments });
  const consumers = require("./consumers")();
  // v2.190 (phase 3): streamed chat turns (one provider request per send id, cancellable, logged once) + the capability layer
  const streams = require("./streams")({ db, router, perms, conversations, connections, now, newId, logger, attachments });
  const capabilities = require("./capabilities")({ registry });
  // v2.233 «خلفية من وصفك»: one wallpaper from the member's description on their own image-capable connection, stored under the member
  const background = require("./background")({ db, registry, connections, perms, router, usage, storage: ctx.storage, guard: ctx.erasureGuard, now, logger, fetchImpl, referer: env.PUBLIC_ORIGIN });
  const core = { vault, registry, perms, connections, router, usage, conversations, audit, consumers, streams, capabilities, attachments, background, now };

  /** member-facing state: what works right now for this member (no secrets) */
  core.state = async (user) => {
    const plus = user ? await perms.isPlus(user.id) : false;
    const conns = user ? await connections.list(user.id) : [];
    return { vault: { configured: vault.configured() }, plus: { active: plus, href: "#/membership" }, connections: conns.length,
      ready: vault.configured() && plus && conns.some((c) => c.status === "active" && c.hasCredential),
      ...(vault.configured() ? {} : { note: perms.MSG.vault }) };
  };
  /** the member's default connection + model (phase 2): what answers when nothing more specific is chosen */
  core.defaults = async (user) => {
    const c = await db.get("SELECT * FROM ai_provider_connections WHERE user_id=$1 AND is_default=1", [user.id]);
    return { connectionId: c?.id || null, provider: c?.provider_id || null, model: c ? c.default_model || registry.def(c.provider_id)?.defaultModel || null : null };
  };
  core.setDefaults = async (user, b = {}) => {
    if (typeof b.connectionId !== "string") throw perms.fail(400, "bad_request", "اختر اتصالاً");
    const body = { isDefault: true, ...(b.model !== undefined ? { defaultModel: b.model } : {}) };
    await connections.update(user, b.connectionId, body);
    return core.defaults(user);
  };
  /** for other services: one AI call on the member's own connection (throws plus_required / no_connection / vault_not_configured) */
  core.complete = (user, o) => router.complete(user, o);

  // boot: seed the registry, then import the archived v2.77 links once the vault is configured
  core.ready = registry.ensure().then(async () => {
    if (opts.legacyImport === false) return;
    try { const r = await require("./legacy-import")({ db, vault, registry, connections, audit, now, newId, secret, logger }); if (r.imported || r.relink) logger.info?.("ai-core legacy import", r); }
    catch (e) { logger.warn?.("ai-core legacy import failed", { err: e?.message }); }
  }).catch((e) => logger.warn?.("ai-core registry seed failed", { err: e?.message }));

  ctx.bus?.on?.("USER_ANONYMISED", async (e) => {
    if (!e?.user) return;
    try { // the member's secrets go; conversations are the member's data and follow the app's anonymisation policy (removed with the account's private data)
      for (const t of ["ai_credentials", "ai_oauth_states"]) await db.run(`DELETE FROM ${t} WHERE user_id=$1`, [e.user]);
      await attachments.removeUser(e.user); // v2.191: uploaded files and their extracted text go with the account's private data
      await db.run("UPDATE ai_provider_connections SET status='revoked', updated_at=$1 WHERE user_id=$2", [now(), e.user]);
      await audit.log("anonymised", { actor: null, subject: e.user, targetType: "user", targetId: e.user });
    } catch (err) { logger.warn?.("ai-core anonymise failed", { err: err.message }); }
  });

  require("./routes")(ctx, core);
  return core;
};
