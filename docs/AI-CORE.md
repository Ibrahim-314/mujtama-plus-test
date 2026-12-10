# Mujtama+ AI Core (v2.188, المرحلة الأولى)

> **الخلاصة:** محرك ذكاء واحد للتطبيق كله. كل عضو يستخدم **حسابه الخاص** لدى مزوّد الذكاء (BYOK). التطبيق لا يدفع شيئاً، لا يبيع رصيداً، ولا يحتفظ بمفتاح ذكاء خاص به للمساعد أو الأدوات. المفاتيح تُشفَّر على الخادم ولا تعود إلى المتصفح أبداً. الاستخدام لأعضاء Plus النشطين عبر نظام العضوية الحالي.

## 1. Architecture

```
client (#/aihub, ✨, studio, brief, messages, search, community)
   │  HTTPS (session cookie)                         no key ever goes to / comes from the browser
   ▼
server/ai-core/routes.js     /api/ai-core/*  ·  /api/admin/ai-core
server/services/aihub.js     /api/aihub/* (app AI tools)     ─┐
server/services/assistant.js /api/assistant/* (Plus Assistant) ├─► ctx.aiCore.complete(user, { feature, messages, … })
                                                               ┘
ctx.aiCore (server/ai-core/index.js)
   permissions ─► router ─► connections.secretOf (vault.decrypt) ─► registry.adapter(provider, key) ─► provider HTTPS API
                    └─► usage.record (counts + tokens, never text)        audit.log (sensitive ops, redacted)
```

`ctx.aiCore` is created in `server/server.js` (`require("./ai-core")(ctx, config.aiCoreOpts)`). `core.ready` resolves once the registry is seeded and the one-time legacy import has run.

## 2. Modules (`server/ai-core/`)

| File | Role |
|---|---|
| `index.js` | Wires everything; `core.state(user)`, `core.complete(user, o)`; anonymisation hook (`USER_ANONYMISED` → credentials and OAuth states deleted, connections revoked). |
| `vault.js` | Secure Credential Vault: AES-256-GCM, 12-byte IV, auth tag, AAD bound to `<purpose>\|<user>\|<row>`, `key_id` + `key_version` per row, rotation through `AI_VAULT_KEY_PREVIOUS`. **No fallback key** — without `AI_VAULT_KEY` it refuses (`vault_not_configured`). `mask()` → `••••ab12`. |
| `catalog.js` | Static provider catalogue (OpenRouter OAuth PKCE; Gemini, Groq, OpenAI, Claude, DeepSeek, Mistral, Grok by API key; ChatGPT `oauth_pending`), Arabic + English texts, key prefixes, default models. |
| `registry.js` | Provider Manager + Model Registry: seeds `ai_providers` / `ai_models` / `ai_model_capabilities` at boot (keeps the admin's `enabled` switch), `registerAdapter()`, `registerProvider()`, `publicView()` (client-safe). |
| `adapters/openai-compatible.js` | Chat completions + `GET /models` for every OpenAI-compatible endpoint; maps errors to stable codes (`bad_key`, `quota`, `rate`, `model_not_found`, `bad_request`, `timeout`, `provider_error`). |
| `connections.js` | A member's connections (many per provider): create with key (checked live with the provider, then encrypted), replace key, label / default model / default connection / feature routing, delete, live model list, OAuth PKCE start/finish (verifier sealed by the vault, single-use state). |
| `router.js` | Model Router: permissions → connection (explicit → routed for the feature → default → first active) → model (explicit → connection default → registry default) → adapter. Marks a connection `invalid` / `quota` on provider errors. Stricter system line for minors. |
| `permissions.js` | Signed-in, **active Plus through the current membership engine** (`402 plus_required`), vault configured (`503 vault_not_configured`), ownership checks (`AND user_id=$me`, other ids → 404), admin role. Removing one's own keys / conversations works without Plus. |
| `conversations.js` | Conversation Manager (stored for the member only; deletable). |
| `usage.js` | Usage Tracker (`ai_usage_records`: requests, tokens, status, day — never message text); member summary + operator totals. |
| `audit.js` | Audit Logger (`ai_audit_logs`, redacted meta via `redact.js`), mirrored to the app audit. |
| `redact.js` | Strips anything key-like from metadata before it is logged. |
| `consumers.js` | Integration hooks for future «worlds» (developers, creators, investors, knowledge, business & jobs, files, community). Phase 1: declared, **no implementation** (`invoke()` → `not_implemented`). |
| `legacy-import.js` | One-time, idempotent re-encryption of the archived v2.77 links (`ai_links_legacy`) into the vault; unreadable secrets become `needs_relink` connections. |
| `routes.js` | HTTP routes below. |

## 3. HTTP API

Member (signed in): `GET /api/ai-core/state` · `GET /api/ai-core/providers` · `GET|POST /api/ai-core/connections` · `PUT|DELETE /api/ai-core/connections/:id` · `PUT /api/ai-core/connections/:id/key` · `GET /api/ai-core/connections/:id/models` · `POST /api/ai-core/oauth/:provider/start` · `GET /api/ai-core/oauth/:provider/callback` (302 → `#/aihub?linked=…`) · `GET|POST /api/ai-core/conversations` · `GET|DELETE /api/ai-core/conversations/:id` · `POST /api/ai-core/conversations/:id/messages` · `GET /api/ai-core/usage` · `GET /api/ai-core/audit` · `GET /api/ai-core/consumers`.

Admin: `GET /api/admin/ai-core` (vault status, providers + connection counts, today's totals, consumers — never a key, never a member's conversation) · `PUT /api/admin/ai-core/providers/:id {enabled}`.

Consumers of the core: `/api/aihub/{studio,brief,brief/ask,trend,search,messages,community}` and `/api/assistant/{write,replies,ask,chat,tool}`.

Removed (answer `410 gone` with `{ moved }`): translation (`/api/ai/translate*`, `/api/admin/activation/translate*`, the platform translate endpoint, studio/messages `translate` tool), the v2.77 hub API (`GET /api/aihub`, `/api/aihub/links/*`, `/api/aihub/prefs`, `/api/aihub/chat`, `/api/admin/aihub`), `POST /api/admin/assistant/reindex`. `GET /api/admin/ai/providers` now reports only the Plus sale state and whether `ai_hub` works (vault configured); there is no app-paid provider to test.

## 4. Tables (migration `100_ai_core`)

New: `ai_providers`, `ai_models`, `ai_model_capabilities`, `ai_provider_connections`, `ai_credentials` (ciphertext, iv, tag, key_id, key_version, masked_tail), `ai_oauth_states` (verifier encrypted), `ai_conversations`, `ai_messages`, `ai_usage_records`, `ai_audit_logs`, plus `ai_plan_features_legacy`.

Archived (renamed `*_legacy`, rows kept; `down()` restores them): `ai_links`, `ai_link_prefs`, `ai_link_usage`, `ai_oauth_states` (v2.77), `ai_usage`, `ai_period_stats`, `translations_cache`, `translate_prefs`. `ai_link_usage_legacy` counts are copied into `ai_usage_records` (`feature='legacy'`).

Plus plan: feature keys `translate` / `assistant` → `ai_hub` (old list archived in `ai_plan_features_legacy`). Kept as is: `ai_plans`, `ai_subscriptions`, `ai_payments` (Plus membership + Pi), `assistant_vectors`, `assistant_meta`, `provider_settings`, `ui_strings`.

`down()` drops the ten new tables (connections, keys, conversations created after the upgrade are lost — export first).

Note: `verify-migrations --static` only captures statements issued before the migration's first `await`; migration 100 checks table existence first, so the static pass sees 0 statements for it. The two renames per archived table are listed as REVIEWED in `server/scripts/verify-migrations.js`. `--apply` (PostgreSQL) would report the archived tables as «disappeared» (they are renamed, not lost). The migration has been exercised on SQLite by the test suite; **PostgreSQL has not been tested yet.**

## 5. Environment variables on Render

| Variable | Required | Meaning |
|---|---|---|
| `AI_VAULT_KEY` (or `AI_VAULT_KEY_FILE`) | **yes**, for AI to work | 32 random bytes, base64. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Without it: keys cannot be stored, every AI request answers `503 vault_not_configured`, and Plus is **not sold** (`409 ai_unavailable`). Never change it without a rotation (old ciphertexts would not open). |
| `AI_VAULT_KEY_VERSION` | no (default 1) | Integer stored with every ciphertext. Increase it when rotating. |
| `AI_VAULT_KEY_PREVIOUS` + `AI_VAULT_KEY_PREVIOUS_VERSION` | only during a rotation | The previous key (decrypt only) so existing keys keep working. |
| `PUBLIC_ORIGIN` | recommended | Public URL of the app: OAuth callback base and the OpenRouter `HTTP-Referer`. |
| `AIHUB_SEAL_KEY` / `PROVIDER_SEAL_KEY` (+ `_PREVIOUS`) | only for the one-time import | The v2.77 seal key, so the archived links can be re-encrypted into the vault. |

**No longer used for the assistant / tools / translation:** `OPENROUTER_API_KEY`, `ASSISTANT_API_KEY`, `AIHUB_FREE_KEY`, `AIHUB_FREE_DAILY`, `AI_MODEL_FAST`, `AI_MODEL_SMART`, `ASSISTANT_EMBED_MODEL`, `DEEPL_API_KEY`, `TRANSLATE_*`, `AI_TRANSLATE_*`, `AI_ASSISTANT_MONTHLY_*`. They can be removed from Render.

**Still on an app key (owner decision pending):** `ctx.llm` (`server/lib/llm.js`: summaries, automod) and `OPENAI_API_KEY` for visual description / ASR.

## 6. How to add a provider

1. **OpenAI-compatible endpoint** (most providers): add an entry to `CATALOG` in `server/ai-core/catalog.js` — `id`, `name`, `maker`, `auth: "api_key"` (or `"oauth_pkce"`), `base`, `models: "/models"`, `keyUrl`, optional `keyPrefix` regex, `defaultModel`, `freeTier`, Arabic `blurb` / `steps` / `privacy`, `color`, `mono`, and English texts in `EN`. The registry seeds it at the next boot; no change to the router, routes or UI.
2. **Different wire format:** write an adapter returning `{ name, models(), chat(messages, { maxTokens, json, model }) → { text, model, usage: { in, out } } }` that throws `ProviderError(code)` with the stable codes, then `core.registry.registerAdapter("<name>", factory)` and use `adapter: "<name>"` in the provider entry (or `registerProvider()` at runtime).
3. **OAuth PKCE:** add `auth: "oauth_pkce"` and the provider's authorize / exchange URLs in `connections.js` (OpenRouter is the reference).
4. Add tests next to `server/test/ai-core-v2188.test.js`; `server/test/ai-core-stub.js` shows the pluggable path with a stub provider.

## 7. Tests

`server/test/ai-core-v2188.test.js` (vault, isolation, Plus gate, routing, masking, 410s, migration), `server/test/ai-core-stub.js` (boot options with a throwaway vault key + `linkStub(H, member, stub)`); API and e2e AI suites run through the same stub provider (`aiCoreOpts`).
