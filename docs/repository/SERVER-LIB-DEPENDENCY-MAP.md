# Shared server library dependency map

**Scope:** inventory and targeted source inspection of `server/lib/` on the repository-organization branch. This document records responsibilities and confirmed direct relative imports only. It is not a full runtime call graph and does not authorize file moves.

## 1. Inventory by responsibility

The directory contains 65 JavaScript modules. For planning purposes they group as follows (grouping is based on filenames and inspected module exports; a module may serve more than one responsibility):

| Area | Modules |
|---|---|
| Core runtime and HTTP | `core.js`, `http.js`, `log.js`, `otel.js`, `prom.js` |
| Database and schema | `db.js`, `schema.js`, `migrations.js`, `shard.js` |
| Secrets and identity security | `secrets.js`, `prod-guard.js`, `totp.js`, `webauthn.js`, `dkim.js` |
| Storage and media | `storage.js`, `images.js`, `imgmeta.js`, `imgscan.js`, `chunked-upload.js` |
| Distributed infrastructure | `scale.js`, `redis-lite.js`, `nats-lite.js`, `queue.js`, `scheduler.js`, `ws.js` |
| Access, moderation and compliance | `policy.js`, `cperm.js`, `msg-safety.js`, `toxicity.js`, `automod-rules.js`, `compliance-lib.js`, `compliance-policies.js`, `compliance-policies-en.js`, `linkscan.js` |
| Search and discovery | `meili.js`, `search-analyzer.js`, `search-embed.js`, `search-lexicon.js`, `search-ops.js`, `search-phonetic.js`, `graph.js`, `geo.js`, `geohash.js` |
| Finance and rewards | `ledger.js`, `mjt-ledger.js` |
| AI, assistants and speech | `llm.js`, `providers.js`, `assistant-lib.js`, `plus-assistant.js`, `asr.js`, `ar-classify.js` |
| Messaging and notifications | `mailer.js`, `email-templates.js`, `notify-lib.js`, `webpush.js` |
| Localization and content helpers | `arabic.js`, `hijri.js`, `quran-meta.js`, `help-center.js`, `member-badges.js`, `community-settings.js`, `prefs-lib.js`, `store-accent.js`, `analytics.js` |

## 2. Direct relative-import relationships confirmed

The following relationships were observed directly in source:

- `schema.js → migrations.js`: schema entry point delegates migration/status/down operations to the migration module.
- `http.js → core.js, scale.js`: HTTP primitives use core errors and scale/realtime integration.
- `policy.js → ../../protection-core.js`: policy delegates Arabic-aware word matching to a root-level protection module.
- `storage.js → secrets.js, http.js, core.js`: storage signing/configuration uses secrets and shared HTTP/core helpers.
- `scale.js → core.js, nats-lite.js, redis-lite.js`: optional distributed adapters wrap the in-process primitives and lightweight protocol clients.
- `queue.js → core.js`: queue behavior uses shared core utilities.
- `ledger.js → core.js`: ledger exports shared unit/conversion and ledger construction helpers.

These are direct imports only; modules may be called by services without importing other library modules.

## 3. Important boundaries and risks

- `migrations.js` discovers migration files dynamically from `server/migrations/` using a filename pattern and lexical ordering. Keep the migration directory relationship and ordering intact.
- `policy.js` imports a root-level module outside `server/`; a move of either side must update the path and test coverage.
- `storage.js` depends on shared HTTP helpers and secret retrieval; separating storage from security/configuration needs explicit dependency injection or preserved interfaces.
- `http.js` is not a pure utility file: it includes router, body parsing, static serving, security headers and realtime facilities. Splitting it requires separate contract tests for each exported responsibility.
- `scale.js` composes local and optional Redis/NATS implementations. Keep local fallback behavior and opt-in environment semantics stable.
- `ledger.js` and `mjt-ledger.js` are financially sensitive domain primitives. Do not merge, rename or relocate them as generic utilities without tracing every consumer and running ledger invariants.
- Search-related modules are a family of analyzer/lexicon/phonetic/embedding/operations helpers; do not flatten or combine them based only on similar filenames.
- The directory mixes infrastructure, product-domain helpers, policy and content utilities. A future reorganization should group by stable responsibility, not by filename alphabetically.

## 4. Safe reorganization proposal (not performed)

A possible target layout, subject to consumer tracing, is:

- `server/lib/runtime/`: core, logging, HTTP, telemetry.
- `server/lib/data/`: DB, schema, migrations, sharding.
- `server/lib/security/`: secrets, production guard, authentication primitives, policy.
- `server/lib/storage/`: object storage, images and upload helpers.
- `server/lib/infra/`: queue, scheduler, scale, Redis/NATS clients, WebSocket hub.
- `server/lib/search/`: search analysis and adapters.
- `server/lib/domain/`: ledger, compliance, Arabic/content/community helpers.
- `server/lib/ai/`: LLM, provider, assistant and speech helpers.
- `server/lib/notifications/`: mailer, templates and web push.

This is only a candidate taxonomy. No directory or source file was created, moved, renamed or deleted as part of this map.

## 5. Required checks before any move

1. Build a complete import/require graph from all tracked `server/**/*.js`, tests and scripts, including computed/dynamic imports.
2. Identify consumers of each exported symbol, not just file-level imports.
3. Inventory direct filesystem paths such as migration discovery and template/static file reads.
4. Capture module initialization side effects and circular dependency behavior.
5. Add/confirm tests for DB migrations, HTTP routing/body limits/headers, secrets/production guards, storage signing, Redis/NATS fallback, queue retry/lease semantics, ledger invariants and policy enforcement.
6. Move one cohesive group at a time; update imports and tests in the same isolated change.
7. Compare test/build results before and after each group.

## 6. Verification limits

- This is not an exhaustive scan of all 65 modules' exports, callers or runtime side effects.
- No server tests, integration tests, migration runs or runtime boot were executed in this pass.
- No module was changed, moved or deleted.
- The inventory is specific to the branch revision inspected; re-check it before implementation.
