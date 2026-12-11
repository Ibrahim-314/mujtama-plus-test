# Mujtama+ AI Core (v2.188 المرحلة الأولى · v2.189 المرحلة الثانية)

> **المرحلة الثانية (v2.189.0):** محوّلات حقيقية لكل مزوّد (Gemini وClaude أصليّان)، اختبار الاتصال، قوائم نماذج كل اتصال بقدرات موثّقة، الافتراضي للعضو، حالة التكامل للإدارة، أداة تدوير الخزنة. التفاصيل والمصادر الرسمية وخطوات الاختبار الحقيقي: [`docs/AI-PROVIDERS.md`](AI-PROVIDERS.md). كل ذلك مختبر بمحاكاة HTTP فقط — لا اختبار بمزوّد حقيقي بعد.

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
| `adapters/openai-compatible.js` | Chat completions + `GET /models` for the providers whose own docs define an OpenAI-style API (OpenAI, DeepSeek, Mistral, Groq, xAI, OpenRouter); `verify()` = free key check (OpenRouter `GET /key`); capabilities/prices read from the list only when the provider reports them. |
| `adapters/gemini.js` (v2.189) | Google's native Gemini API (`x-goog-api-key`, `/v1beta/models`, `:generateContent`). |
| `adapters/anthropic.js` (v2.189) | Anthropic's native Messages API (`x-api-key`, `anthropic-version: 2026-10-21`, `/v1/models` with `capabilities`, `/v1/messages`). |
| `adapters/errors.js` (v2.189) | One error vocabulary: `bad_key`, `quota`, `permission`, `model_not_found`, `rate`, `outage`, `timeout`, `bad_request`, `blocked`, `provider_error` (+ `expired`, `internal_error` in connections). |
| `models-curated.js` (v2.189) | Verified model facts (in/out modalities, features) with the official source URL and date, for providers whose list reports none. |
| `rotate.js` + `scripts/ai-vault-rotate.js` (v2.189) | Vault key rotation: plan / dry-run / backup / guarded apply / restore. Not run on production. |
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

Phase 2 (v2.189): `GET /api/ai-core/connections/:id` · `POST /api/ai-core/connections/:id/test {model?, live?, consent?}` · `GET /api/ai-core/connections/:id/checks` · `GET /api/ai-core/connections/:id/models?refresh=1` · `GET|PUT /api/ai-core/defaults {connectionId, model?}` · `PUT /api/ai-core/conversations/:id {connectionId?, model?, title?}` · `POST /api/ai-core/oauth/openrouter/start {connectionId}` (re-link). UI: `#/aihub/providers`, `#/aihub/connections`, `#/aihub/add/<provider>`, `#/aihub/connection/<id>`, `#/aihub/models/<id>`, `#/aihub/defaults`.

Admin: `GET /api/admin/ai-core` (vault status, providers + connection counts, today's totals, consumers — never a key, never a member's conversation) · `PUT /api/admin/ai-core/providers/:id {enabled}`.

Consumers of the core: `/api/aihub/{studio,brief,brief/ask,trend,search,messages,community}` and `/api/assistant/{write,replies,ask,chat,tool}`.

Removed (answer `410 gone` with `{ moved }`): translation (`/api/ai/translate*`, `/api/admin/activation/translate*`, the platform translate endpoint, studio/messages `translate` tool), the v2.77 hub API (`GET /api/aihub`, `/api/aihub/links/*`, `/api/aihub/prefs`, `/api/aihub/chat`, `/api/admin/aihub`), `POST /api/admin/assistant/reindex`. `GET /api/admin/ai/providers` now reports only the Plus sale state and whether `ai_hub` works (vault configured); there is no app-paid provider to test.

## 4. Tables (migration `100_ai_core`)

New: `ai_providers`, `ai_models`, `ai_model_capabilities`, `ai_provider_connections`, `ai_credentials` (ciphertext, iv, tag, key_id, key_version, masked_tail), `ai_oauth_states` (verifier encrypted), `ai_conversations`, `ai_messages`, `ai_usage_records`, `ai_audit_logs`, plus `ai_plan_features_legacy`.

Archived (renamed `*_legacy`, rows kept; `down()` restores them): `ai_links`, `ai_link_prefs`, `ai_link_usage`, `ai_oauth_states` (v2.77), `ai_usage`, `ai_period_stats`, `translations_cache`, `translate_prefs`. `ai_link_usage_legacy` counts are copied into `ai_usage_records` (`feature='legacy'`).

Plus plan: feature keys `translate` / `assistant` → `ai_hub` (old list archived in `ai_plan_features_legacy`). Kept as is: `ai_plans`, `ai_subscriptions`, `ai_payments` (Plus membership + Pi), `assistant_vectors`, `assistant_meta`, `provider_settings`, `ui_strings`.

Migration `101_ai_core_phase2` (v2.189, additive only): connection test/error/expiry columns on `ai_provider_connections`, `ai_oauth_states.connection_id` (re-link), `ai_conversations.provider_id`, new `ai_connection_models` (per-connection model list) and `ai_connection_checks` (test log, no secrets). Its `down()` drops only those.

`down()` (100) drops the ten new tables (connections, keys, conversations created after the upgrade are lost — export first).

Note: `verify-migrations --static` only captures statements issued before the migration's first `await`; migration 100 checks table existence first, so the static pass sees 0 statements for it. The two renames per archived table are listed as REVIEWED in `server/scripts/verify-migrations.js`. `--apply` (PostgreSQL) would report the archived tables as «disappeared» (they are renamed, not lost). The migration has been exercised on SQLite by the test suite and, in the v2.188.1 close-out, on a local throwaway PostgreSQL 17 (prior schema 001–099 + seeded legacy rows → up → AI Core use → down → up → down → up: archived rows byte-identical, plan features restored, indexes/FKs/constraints as designed; `verify-migrations --apply` now recognises `<t>` → `<t>_legacy` as an archive, not a loss).

## 5. Environment variables on Render

| Variable | Required | Meaning |
|---|---|---|
| `AI_VAULT_KEY` (or `AI_VAULT_KEY_FILE`) | **yes**, for AI to work | 32 random bytes, base64. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Without it: keys cannot be stored, every AI request answers `503 vault_not_configured`, and Plus is **not sold** (`409 ai_unavailable`). Never change it without a rotation (old ciphertexts would not open). |
| `AI_VAULT_KEY_VERSION` | no (default 1) | Integer stored with every ciphertext. Increase it when rotating. |
| `AI_VAULT_KEY_PREVIOUS` + `AI_VAULT_KEY_PREVIOUS_VERSION` | only during a rotation | The previous key (decrypt only) so existing keys keep working. |
| `PUBLIC_ORIGIN` | recommended | Public URL of the app: OAuth callback base and the OpenRouter `HTTP-Referer`. |
| `AIHUB_SEAL_KEY` / `PROVIDER_SEAL_KEY` (+ `_PREVIOUS`) | only for the one-time import | The v2.77 seal key, so the archived links can be re-encrypted into the vault. |

**No longer used for the assistant / tools / translation:** `OPENROUTER_API_KEY`, `ASSISTANT_API_KEY`, `AIHUB_FREE_KEY`, `AIHUB_FREE_DAILY`, `AI_MODEL_FAST`, `AI_MODEL_SMART`, `ASSISTANT_EMBED_MODEL`, `DEEPL_API_KEY`, `TRANSLATE_*`, `AI_TRANSLATE_*`, `AI_ASSISTANT_MONTHLY_*`. They can be removed from Render.

**No app key anywhere (v2.188.1):** `OPENAI_API_KEY` / `OPENAI_BASE_URL` / `OPENAI_MODEL` (`server/lib/llm.js` summaries), `A11Y_VISION_KEY` (image descriptions), `A11Y_ASR_KEY` / `WHISPER_API_KEY` (captions, voice transcripts) are ignored. Summaries use the built-in extractive provider (verbatim source sentences, no external call); alt text falls back to the post-text heuristic; transcription only with a self-hosted, keyless `WHISPER_URL` (operator infrastructure, no third-party AI account). `AUTOMOD_LLM` calls `ctx.llm.classify`, which does not exist — that path is inert. These return later as AI Core tools on the member's own connection, on the member's request only (never in a background job).

**Translation (future):** the removed machine translation is **not** restored. It is planned as an AI Core tool (`feature: "translate"`) that runs only when the member taps «ترجم», on the member's own connection and model, billed by their provider, with no shared app cache of member content.

## 6. How to add a provider

1. **OpenAI-compatible endpoint** (most providers): add an entry to `CATALOG` in `server/ai-core/catalog.js` — `id`, `name`, `maker`, `auth: "api_key"` (or `"oauth_pkce"`), `base`, `models: "/models"`, `keyUrl`, optional `keyPrefix` regex, `defaultModel`, `freeTier`, Arabic `blurb` / `steps` / `privacy`, `color`, `mono`, and English texts in `EN`. The registry seeds it at the next boot; no change to the router, routes or UI.
2. **Different wire format:** write an adapter returning `{ name, models(), chat(messages, { maxTokens, json, model }) → { text, model, usage: { in, out } } }` that throws `ProviderError(code)` with the stable codes, then `core.registry.registerAdapter("<name>", factory)` and use `adapter: "<name>"` in the provider entry (or `registerProvider()` at runtime).
3. **OAuth PKCE:** add `auth: "oauth_pkce"` and the provider's authorize / exchange URLs in `connections.js` (OpenRouter is the reference).
4. Add tests next to `server/test/ai-core-v2188.test.js`; `server/test/ai-core-stub.js` shows the pluggable path with a stub provider.

## 7. Tests

`server/test/ai-core-v2188.test.js` (vault, isolation, Plus gate, routing, masking, 410s, migration), `server/test/ai-core-stub.js` (boot options with a throwaway vault key + `linkStub(H, member, stub)`); API and e2e AI suites run through the same stub provider (`aiCoreOpts`).

## v2.189.2 — وضوح التكلفة وOpenRouter Auto
الموجّه يعيد `actualModel` (من حقل `model` في رد المزوّد، أو `null`) و`routed` و`reportedCost` (OpenRouter `usage.cost` بوحدة credits فقط إن وُجد). لا تقدير لموجّه OpenRouter Auto. التفاصيل والمصادر في `docs/AI-PROVIDERS.md` §4ب.

## v2.190.0 — المرحلة الثالثة: محرك المحادثة بالبث وطبقة القدرات

**البث (Streaming).** `POST /api/ai-core/conversations/:id/stream {content, requestId}` يرد بـ `text/event-stream`:
`start` (المزوّد، الاتصال، النموذج، routed، streamed) · `state` (`thinking` ثم `generating`) · `delta {t, replace?}` · `done {reply}` · `error {code, message, remedy, partial}`.
`POST /api/ai-core/streams/:requestId/cancel` هو زر «إيقاف». الرفض الذي لا يحتاج مزوّداً (Plus، الخزنة، الاتصال، النموذج) يُرد JSON قبل فتح البث.

| الملف | الدور |
|---|---|
| `adapters/errors.js` `sse()` | قارئ SSE واحد لكل المزوّدين (تعليقات `:`، أحداث متعددة الأسطر، مهلة أول بايت/سكون/5 دقائق، إيقاف، إغلاق الاتصال دائماً). |
| `adapters/*.js` `chatStream()` | البث بصيغة كل مزوّد الموثّقة (انظر `AI-PROVIDERS.md` §7). |
| `router.js` `prepare()` / `stream()` | نفس تحضير `complete()` (نفس الاتصال والنموذج، لا بديل)؛ لا يرمي بعد استدعاء المزوّد: يعيد `outcome` ويسجّل الاستخدام مرة واحدة. |
| `streams.js` | تشغيل الدور: طلب واحد لكل `requestId`، إعادة الوصل (attach / replay)، دور واحد لكل محادثة، الإيقاف، `interrupted` بعد إعادة تشغيل الخادم. |
| `capabilities.js` | قدرة الموصل (ما نفّذه مجتمع بلس) ≠ ما يعلنه النموذج؛ الحالات `supported` / `partial` / `later` / `unsupported`. |
| `usage.js` `recordOnce()` | صف استخدام واحد لكل `requestId` (فهرس فريد)، مع النتيجة والنموذج الفعلي والتكلفة فقط إن ذكرها رد المزوّد. |

**الضمانات:** طلب مزوّد واحد لكل نقرة (`requestId`) حتى مع النقر المزدوج أو إعادة الوصل؛ انقطاع الاتصال لا يوقف الرد (يُحفظ ويُستلم عند العودة)؛ الإيقاف الصريح فقط يقطع الطلب لدى المزوّد ويحفظ ما كُتب «موقوفاً»؛ لا تبديل نموذج أو مزوّد أو اتصال؛ المفتاح لا يغادر الخادم. التشغيل داخل عملية الخادم الواحدة (Render نسخة واحدة)؛ مع عدة نسخ يلزم توجيه ثابت أو مخزن مشترك — انظر المخاطر في تقرير المرحلة.

Migration `102_ai_core_phase3` (إضافية وقابلة للعكس): أعمدة `request_id`/`status`/`error_code` في `ai_messages`، و`request_id`/`outcome`/`streamed`/`actual_model`/`reported_cost`/`cost_unit` في `ai_usage_records`، وفهرسان فريدان.

## v2.191.0 — المرحلة الرابعة: مدخلات الصور والملفات + تفعيل Plus

- `files.js`: فحص النوع بالبايتات، الحدود (صور JPEG/PNG/WebP ≤ 5MB، PDF ≤ 10MB/100 صفحة، DOCX/XLSX ≤ 10MB، TXT/MD/CSV/JSON/شيفرة ≤ 2MB)، استخراج النص؛ يرفض البرامج والسكربتات والأرشيفات.
- `attachments.js`: رفع ← تخزين (لا إرسال) ← الإرسال مع الرسالة فقط لاتصال المحادثة ونموذجها إن كان يقبل المدخل؛ بناء الأجزاء بصيغة كل موصل (`AI-PROVIDERS.md` §8). مالك فقط، بادئة التخزين `aif/` مرفوضة في `/media`، حذف غير المرسل بعد 24 ساعة.
- المسارات: `POST /api/ai-core/attachments`، `DELETE /api/ai-core/attachments/:id`، `GET /api/ai-core/attachments/:id/content`، `GET /api/ai-core/attachments/limits`؛ الإرسال عبر `…/stream` أو `…/messages` مع `{attachments:[ids]}`.
- Migration `103_ai_core_phase4` (إضافية وقابلة للعكس): جدول `ai_attachments`.
- تفعيل Plus: الخطة تبقى «قريباً» ما لم يُضبط `AI_VAULT_KEY` على الخادم (Render)، لأنها تتضمن مركز الذكاء. لا تغيير في مدفوعات Pi أو السعر.
