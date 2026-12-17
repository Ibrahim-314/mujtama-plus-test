# Server bootstrap and dependency map

**Scope:** static source inspection of `server/server.js`, `server/package.json`, and the tracked `server/` tree on the repository-organization branch. This is a dependency/ordering map, not a runtime audit. No server source files were moved or modified.

## 1. Server tree inventory

At the inspected revision, `server/` contains 527 tracked files, including:

| Area | Files | Responsibility |
|---|---:|---|
| `server/services/` | 116 | Route registration, domain workflows, event subscriptions and service APIs |
| `server/lib/` | 65 | Shared infrastructure, adapters, policy, storage, security and domain helpers |
| `server/migrations/` | 107 | Ordered database schema/data migrations |
| `server/test/` | 180 | Server-side automated tests and fixtures |
| `server/ai-core/` | 25 | BYOK AI connections, vault, model routing, usage, permissions and adapters |
| `server/repos/` | 2 | Repository/data-access modules |
| `server/scripts/` | 8 | Operational and maintenance scripts |
| `server/config/` | 1 | Application defaults |

The counts are a point-in-time inventory of this branch, not a promise that each area is internally homogeneous.

## 2. Startup sequence observed in `server/server.js`

The current bootstrap is a single `createApp(overrides)` function. Its observed sequence is:

1. **Module imports and process configuration:** Node HTTP/path, core helpers, scale adapter, HTTP/router primitives, DB, schema/migrations, logging and secrets.
2. **Configuration object:** version read from `server/package.json`; port/host; web root; storage path/driver; cookie mode; Pi/translation/WebAuthn settings; proxy trust and request logging.
3. **Database readiness:** connect to the configured DB, then run migrations before service construction.
4. **Shared infrastructure:** production guard, scale adapter, realtime hub, router, request context, policy, storage, queue, analytics, scheduler, role/session adapters, LLM, mailer, audit chain and community permissions.
5. **Domain service construction:** 116 service files exist in the tree; `server.js` constructs them sequentially and stores instances on `ctx.services`. The service functions receive the shared `ctx` and may register routes or subscriptions during construction.
6. **Cross-service wiring and late wrappers:** `Scale.wireScale(ctx)`, then auto-rules and owner services, then `minors` as the final service initializer. The source comment explicitly says minors must remain last because it wraps content/search routes.
7. **Demo-only boot:** optional seed service, demo messages initialization and boot, guarded by role/config.
8. **Request pipeline:** top-level safety wrapper → request ID/IP/cookies → role gate → media access gates → SSR/ICS handlers → static file serving and SPA fallback → API router match → CSRF/auth/body parsing → organization act-as → route handler → response/error logging.
9. **Background and transport lifecycle:** interval jobs, queue startup, HTTP server, observability attachment, WebSocket upgrade handler, graceful close and process signal handling.

## 3. Ordering-sensitive contracts

These are important constraints for any future extraction of bootstrap code into modules:

- DB connection and migrations happen before services are created.
- Shared `ctx` infrastructure is assembled before service factories run.
- Service registration order is explicit in `server.js`; do not sort it alphabetically or build it from filesystem enumeration.
- The WebSocket hub is created before chat/E2EE services.
- Several services are used directly by the request pipeline (media, paid, creation, marketV6, community space, events, compliance, developer API, observability, Pi activation, finance, Hijri, certificates, mentors, professional profiles).
- `Scale.wireScale(ctx)` currently occurs after a large set of service constructors but before auto-rules/owner/minors.
- `minors` is deliberately last among service initializers because it wraps routes registered by earlier services.
- Demo seed/messages are conditional and role-sensitive.
- Background jobs and queue startup happen after service initialization.
- Observability attaches to the HTTP server after it is created; WebSocket upgrades are registered after attachment.
- Shutdown order stops intervals, WebSockets, queue and scheduler before closing scale resources and DB.

## 4. Request pipeline and cross-cutting route contracts

The request handler has several non-generic branches that must not be moved behind the ordinary static/API routing without preserving behavior:

- `/media/*` is intercepted before SSR/static/API handling; it checks paid-content access, private-community access and the media service.
- GET SSR/ICS handlers are tried in a fixed short-circuit chain before static serving.
- Non-API GETs attempt the configured web root and then `/index.html` SPA fallback.
- API routes are matched before request bodies are read; CSRF and session resolution occur before ordinary body processing.
- Raw upload routes have separate authentication and size-limit rules and are read only after the appropriate auth gate.
- Organization act-as is applied before route execution; post-action handling follows the handler.
- Stream responses bypass the ordinary JSON response.
- Worker roles are gated before route execution and WebSocket upgrades.

## 5. Safe future extraction plan (not performed)

A future refactor should be split into small, reviewable steps:

1. **Inventory-only baseline:** capture exact registration order, route counts, service keys and startup/shutdown behavior.
2. **Pure configuration extraction:** move configuration parsing to a module only if import-time behavior remains identical; retain a single version source and test overrides.
3. **Infrastructure factory extraction:** extract construction of DB-backed/shared context in a way that preserves migration-before-service order.
4. **Service registry extraction:** move the explicit ordered assignments into a registry module with an explicit ordered list; do not infer order from filenames.
5. **Late middleware/wrapper isolation:** keep `minors` last and test that its wrapping behavior remains intact.
6. **HTTP lifecycle extraction:** only after request-pipeline regression tests cover media, SSR, static fallback, CSRF, raw uploads, streaming, worker role and WebSocket upgrades.
7. **Background lifecycle extraction:** preserve job intervals, role checks, queue behavior and shutdown ordering.

Each step needs a before/after test baseline and a focused regression test. No extraction should be combined with bug fixes or service behavior changes.

## 6. Verification limits

- This map is based on source/tree inspection, not a live boot.
- The full server test suite, migration suite, startup against PostgreSQL and request-level E2E tests were not run in this mapping pass.
- Direct dynamic imports, runtime service-to-service calls and all route registrations have not yet been exhaustively graphed.
- The current code has not been reorganized; this document does not claim that bootstrap refactoring is ready to execute.

## 7. Related register

See [`FINDINGS-REGISTER.md`](./FINDINGS-REGISTER.md) for confirmed defects, potential issues and move constraints. Structural ordering constraints in this document should be carried into the implementation checklist before any server refactor begins.

## 8. Service registration count cross-check

A static comparison of the tracked tree and `server/server.js` found 116 service source files, 114 direct `ctx.services.*` assignments and 115 unique service-module require references in the bootstrap. One require is the conditional `seed` module (not assigned to `ctx.services`). The remaining service file not referenced directly by `server.js` is `services/explore-album.js`; follow-up inspection confirmed it is imported by both `explore-discover.js` and `explore-collections.js` as a shared helper. It is not orphaned and must be retained. See the resolved REPO-002 entry in the findings register. This confirms why direct bootstrap references alone are not a complete dependency graph.


## Migration execution boundary

server/lib/migrations.js discovers migration files dynamically, sorts them lexically, executes each handler, and only then records the migration ID in schema_migrations. The runner does not itself wrap the migration handler plus ledger update in a single transaction; execAll() executes rendered statements sequentially. This is recorded as POT-001, not a confirmed data-loss defect: actual impact depends on each migration's idempotence and dialect-specific DDL behavior. Do not reorder or batch migration files as a filesystem cleanup.


## 9. Startup failure cleanup gap (REPO-012)

The normal shutdown function is constructed only at the end of `createApp()`. Before that point, the factory may already have opened the database, NATS/Redis adapters, timers/subscriptions or service-owned resources. If migration, scale wiring, a service factory, or demo boot throws, the factory rejects without unwinding the resources acquired so far. The process entrypoint logs the startup error and exits, but a caller using `createApp()` directly has no returned `close()` handle. In `Scale.createScale()`, the NATS closer is added only after `waitReady()` and `flush()` both succeed, leaving a failure window before registration.

**Audit classification:** REPO-012, confirmed by source inspection; runtime failure injection remains pending. Any future lifecycle extraction or repair should use an exception-safe cleanup stack, register each closer immediately after resource acquisition, unwind in reverse order on startup failure, and keep normal shutdown idempotent. Do not treat this static finding as proof that every service factory opens external resources.


## 10. In-flight work during shutdown (POT-002)

The shutdown path clears interval handles and calls `ctx.queue.stop()`, but does not await callbacks that were already running. The queue tracks a `running` count and exposes `drain()`, yet the server close function does not use it; the interval-job wrapper also does not retain active promises. Shutdown can therefore proceed to close scale adapters and the DB while background work is still active. This is recorded as POT-002 pending a delayed-task runtime test. A repair should stop new scheduling/claims, wait for active work within a documented deadline, then close adapters and DB; on timeout, durable queue work must remain recoverable.
