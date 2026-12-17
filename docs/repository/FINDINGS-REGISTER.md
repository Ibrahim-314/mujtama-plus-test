# Repository findings register

This register collects defects and risks discovered during repository organization. It is intentionally separate from the cleanup work: findings are documented with evidence and proposed verification, but are not silently fixed during the mapping phase.

## Confirmed defects

### REPO-001 — E2E build freshness check omits copied source directories

- **Status:** Confirmed by source inspection; runtime reproduction still pending.
- **Priority:** Medium (test reliability; can allow stale test artifacts).
- **Location:** `tests/e2e/harness.js`, `ensureBuild()`, especially the recursive source walk around lines 17–20.
- **Evidence:** `tools/build.mjs` copies `nabd/engine/` into `dist/nabd/engine/` and copies `assets/explore/` into `dist/assets/explore/`. The E2E harness freshness walk currently watches root JS/CSS/HTML, `tools/build.mjs`, `public/`, `vendor/`, and `video/`, but not those two copied source directories.
- **Impact:** If an existing `dist/build.json` is newer than all watched paths, a later edit inside `nabd/engine/` or `assets/explore/` may not trigger a rebuild, so E2E can exercise stale copied assets.
- **Proposed fix:** Include recursive walks of both directories in `ensureBuild()`; update its source-list comment.
- **Required verification:** Add a focused harness/unit test that touching a file in each directory invalidates the build; run the affected E2E suites and the full build check.
- **Fix state:** Not applied.

## Confirmed structural constraints (not defects)

### MOVE-001 — E2E tests read frontend source files from repository root

- **Status:** Confirmed.
- **Locations:** `tests/e2e/market-m5-5-v2212.e2e.test.js` (root-level i18n and market source files); `tests/e2e/nabd-v2105.e2e.test.js` (public game asset URL contract); `tests/e2e/ops.e2e.test.js` (server UI source path).
- **Impact:** Moving source files without updating test filesystem paths or preserving public URLs can break tests or alter route contracts.
- **Required handling:** Include test paths and public URL assertions in every relevant move plan.

### MOVE-002 — Build parser depends on HTML attribute order and chunk metadata

- **Status:** Confirmed by source inspection; not classified as a defect by itself.
- **Location:** `tools/build.mjs`, script and stylesheet extraction regular expressions.
- **Impact:** A seemingly harmless HTML attribute reorder or unsupported path shape may change chunk discovery and generated output.
- **Required handling:** Preserve the accepted markup shape or replace the parser with a robust HTML parser in a separately tested change; add build assertions before large-scale moves.

### MOVE-003 — Gallery depends on raw source copies in dist

- **Status:** Confirmed.
- **Location:** `tools/build.mjs`, gallery copy rules.
- **Impact:** `gallery.html` and its raw CSS/JS dependencies are copied separately from the hashed application bundles.
- **Required handling:** Preserve and smoke-test the gallery when moving any related files.

## Open investigation items

- Exhaustive scan of all root JavaScript runtime URLs and dynamically constructed asset paths.
- Exhaustive scan of all E2E filesystem path assumptions across the test tree.
- Runtime browser network trace for representative routes (home, market, explore, admin, media, game).
- Full build and E2E baseline on the current code revision.
- Server static-route and SSR-handler inventory beyond the traced media and observability paths.

## Classification rules

- **Confirmed defect:** direct source evidence or a reproducible failing test.
- **Potential issue:** a credible risk that still needs runtime proof.
- **Structural constraint:** a dependency that must be preserved during reorganization, not necessarily a bug.
- **Improvement:** a quality enhancement without a demonstrated defect.

Do not treat this register as proof that the repository has been exhaustively audited. Update each item with fix commit and verification evidence only after a separately approved repair.

## Confirmed structural constraints — server bootstrap

### MOVE-004 — Server service registration is order-sensitive

- **Status:** Confirmed by source inspection; not a defect.
- **Location:** `server/server.js`, `createApp()` service initialization and request lifecycle.
- **Evidence:** Services are instantiated sequentially with a shared `ctx`; the WebSocket hub is created before chat/E2EE; scale wiring occurs after most service constructors; `minors` is explicitly the final service initializer because it wraps content/search routes. Request handling also relies on media and SSR short-circuit handlers before generic static/API routing.
- **Impact:** Alphabetical or filesystem-generated registration, moving middleware to generic routers, or changing initialization order can silently change routes, event subscriptions, access checks or wrapper behavior.
- **Required handling:** Preserve explicit order and add regression coverage for route counts/registration, media access, SSR, SPA fallback, CSRF/raw uploads, minors wrapping, worker roles, WebSocket and shutdown.

### MOVE-005 — Server lifecycle depends on migration and shared-context sequencing

- **Status:** Confirmed by source inspection; not a defect.
- **Location:** `server/server.js`, `createApp()` and process entrypoint.
- **Evidence:** Database connection and migrations precede shared infrastructure and service construction; background jobs and queue startup follow service initialization; server observability and WebSocket listeners are attached after HTTP server creation; shutdown stops jobs/transports before scale and DB closure.
- **Impact:** Extracting startup/shutdown code without preserving this sequence can cause missing schema, partially initialized services, jobs running in worker roles, or resources closing in the wrong order.
- **Required handling:** Treat the sequence in `SERVER-BOOTSTRAP-MAP.md` as an explicit acceptance checklist for any future extraction.

### REPO-002 — Explore album is an indirect shared dependency (initial orphan suspicion disproved)

- **Status:** Resolved as an investigation item; no defect found from this check.
- **Priority:** None for cleanup; preserve the module.
- **Location:** `server/services/explore-album.js`, imported by `explore-discover.js` and `explore-collections.js`.
- **Evidence:** Follow-up inspection found both services import `./explore-album`. The discover service uses its topic image map, picture extraction and story-title helpers; the collections service uses its text, picture and topic-image helpers. The module is therefore an active shared helper even though it is not independently registered by `server/server.js`.
- **Impact:** Treating the direct bootstrap list as a complete inventory would incorrectly label helper modules as unused. Deleting or moving this file without updating both consumers would break Explore behavior.
- **Disposition:** Retain the file. Include both import edges in any future Explore reorganization and test plan.
- **Fix state:** No source fix required; investigation completed by static source tracing. Runtime tests were not run.

### REPO-003 — Nested server test command runs only one test file

- **Status:** Confirmed script behavior; whether intentional is unknown.
- **Priority:** Medium (developer verification clarity).
- **Location:** `server/package.json` `scripts.test`; compare root `package.json` `scripts.test:api`.
- **Evidence:** The nested script is `node --test test/api.test.js`; the root script runs `server/test/*.test.js` sequentially. The tracked `server/test/` tree contains 188 files including helpers, so the two commands are clearly different in scope.
- **Impact:** A contributor running `npm test` from the `server/` package may believe the server test suite ran, when only the single API test file was selected.
- **Proposed resolution:** Confirm whether the nested command is intentionally a smoke test. If so, rename/document it as such and expose an explicit full-suite script; otherwise align it with the root glob.
- **Required verification:** Run both commands in CI and compare discovered test counts and outcomes after the script decision.
- **Fix state:** Not applied.

### IMPROVE-001 — Format check omits major source areas

- **Status:** Confirmed scope limitation; not a defect by itself.
- **Priority:** Low.
- **Location:** Root `package.json`, `format:check`.
- **Evidence:** The Prettier check currently includes `tools/**/*.mjs`, `tests/**/*.js`, and `server/lib/**/*.js`, but not root frontend JS/CSS or `server/services/**/*.js`.
- **Impact:** Formatting drift in omitted source areas is not detected by this script.
- **Proposed improvement:** Expand the checked paths gradually after recording the existing baseline; do not mass-format files as part of this repository-organization work.
- **Required verification:** Run the expanded check in CI and review any existing formatting debt separately.
- **Fix state:** Not applied.


## Confirmed operational risks — scripts and deployment assets

### REPO-004 — Demo seeding has no production-environment guard

- **Status:** Confirmed by source inspection; production execution has not been attempted.
- **Priority:** High (data integrity and account-safety risk).
- **Locations:** server/scripts/seed-demo.js; root package.json script seed.
- **Evidence:** The script connects using DATABASE_URL (or SQLITE_FILE), runs migrations, and inserts demo users/posts. It uses the shared demo password documented in the script. The npm script invokes it directly. No check rejects NODE_ENV=production, a production database URL, or an explicit unsafe override.
- **Impact:** An accidental invocation with production credentials can create synthetic content and accounts with a known shared password.
- **Proposed fix:** Require an explicit staging/test environment marker and deliberate confirmation; reject production by default, and consider unique random credentials or disabling login for seeded accounts.
- **Required verification:** Test default rejection, production rejection, explicit staging acceptance, and the demo-account authentication policy.
- **Fix state:** Not applied.

### REPO-005 — Migration verification apply mode does not enforce its scratch-database requirement

- **Status:** Confirmed by source inspection; no database was modified during this audit.
- **Priority:** High (potential unintended schema change).
- **Location:** server/scripts/verify-migrations.js, --apply entrypoint.
- **Evidence:** The usage comment says --apply must target a copy of the data and never production. The implementation connects directly to the configured DATABASE_URL (or default DB) and calls applyCheck(db), which runs M.up(db). There is no code-level validation that the target is a scratch/test database or that the operator supplied explicit confirmation.
- **Impact:** A mistaken command with production credentials can apply pending migrations to the live database, despite the documented restriction.
- **Proposed fix:** Keep --static as the safe default; require explicit acknowledgement and enforce a scratch/test target marker for --apply.
- **Required verification:** Prove production-like URLs are rejected, scratch targets require explicit acknowledgement, and static mode performs no DB connection.
- **Fix state:** Not applied.

### REPO-006 — Static migration verifier does not await asynchronous migration handlers

- **Status:** Confirmed by source inspection; runtime coverage still pending.
- **Priority:** Medium (can produce an incomplete safety report).
- **Location:** server/scripts/verify-migrations.js, staticCheck().
- **Evidence:** The function calls mod.up(fake, ...) without awaiting or returning the promise. The same file's comment for migration 100_ai_core.js explicitly notes that its asynchronous table-existence check means the static pass captures zero statements for that migration.
- **Impact:** Statements emitted after an asynchronous boundary may be absent from the static scan, so a successful result does not establish that every migration statement was inspected.
- **Proposed fix:** Make the static scan asynchronous, await every up(), and make the fake DB implement the methods needed by migration modules. Fail closed if a migration cannot be evaluated.
- **Required verification:** Add a fixture migration that emits a disallowed statement after an awaited operation and assert the scanner detects it; verify all migrations are enumerated.
- **Fix state:** Not applied.

### REPO-007 — Restore-test shell script can leave scratch databases behind after failure

- **Status:** Confirmed by source inspection; failure-path reproduction pending.
- **Priority:** Medium (operational cleanup and storage hygiene).
- **Location:** ops/backup/restore-test.sh.
- **Evidence:** The script creates a timestamped scratch database and later drops it, but uses set -eu without an EXIT cleanup trap. Any failure after createdb and before dropdb exits early and leaves the scratch database.
- **Impact:** Repeated failed restore drills can accumulate scratch databases and consume storage.
- **Proposed fix:** Add a guarded cleanup trap that drops only the exact scratch database created by this invocation, while preserving the original failure status and logs.
- **Required verification:** Simulate failures during decrypt/restore and sanity checks; confirm the scratch DB is removed and the script still exits non-zero.
- **Fix state:** Not applied.

## Confirmed deployment-documentation drift

### REPO-008 — Kubernetes examples retain obsolete release/runtime metadata

- **Status:** Confirmed as stale template metadata; no Kubernetes deployment is implied or observed.
- **Priority:** Low (operator confusion if templates are reused).
- **Locations:** deploy/k8s/kustomization.yaml and deploy/k8s/web.yaml.
- **Evidence:** The Kustomize comment describes the production runtime as a single Railway service, while the current operational target is Render. The sample image tag is 2.21.0 while the repository package version is 2.212.0; the image owner and ingress host are placeholders.
- **Impact:** Someone reusing the sample may assume it describes the current deployment or deploy an outdated image/template without replacing placeholders.
- **Proposed fix:** Label the manifests as an unvalidated future reference, remove claims about the current production host, and define a release-tag substitution process. Do not apply these manifests as part of repository cleanup.
- **Required verification:** Check rendered Kustomize output, image/tag substitution, required Secrets/ConfigMaps, and role-specific health checks in an isolated cluster before any use.
- **Fix state:** Not applied.


### REPO-009 — Legacy Railway build/deploy files remain alongside the Render Dockerfile

- **Status:** Potential cleanup item; active use has not been disproved.
- **Priority:** Low.
- **Locations:** Dockerfile.railway, railway.json, .railwayignore; compare Dockerfile and .dockerignore.
- **Evidence:** The repository has a generic Dockerfile and a Railway-specific Dockerfile with nearly identical build/runtime stages; the Railway variant omits the VOLUME declaration present in Dockerfile. The Railway JSON and ignore file remain tracked. The repository README describes the local Compose path as separate from Render, and the known deployed test service is configured in Render.
- **Impact:** Contributors may choose the wrong build configuration or assume Railway is still the intended deployment target. Deleting these files without checking old deploy hooks or fallback requirements could also break a still-used workflow.
- **Proposed handling:** Trace all references, repository secrets/webhooks and historical deployment requirements before deciding whether to archive or remove. Keep this as a mapping item until that evidence exists.
- **Required verification:** Search all workflow/config/docs references and inspect deployment history/settings before any deletion.
- **Fix state:** Not applied.


### REPO-010 — SQLite disaster-recovery drill does not compare the scratch path with SQLITE_FILE

- **Status:** Confirmed guard gap by source inspection; no drill was executed.
- **Priority:** High (possible overwrite of the source SQLite database).
- **Location:** server/scripts/dr-drill.js, assertSafeScratch() and drill().
- **Evidence:** The SQLite adapter in server/lib/db.js uses SQLITE_FILE when connect() receives no URL. The drill calls assertSafeScratch(scratch, process.env.DATABASE_URL), which checks only DATABASE_URL and does not compare an explicit sqlite: scratch path with SQLITE_FILE (or the adapter's default SQLite path). The drill then restores rows into the opened scratch database.
- **Impact:** In a SQLite environment, an operator could accidentally pass the source database file as --scratch. The intended scratch restore could then delete/reinsert table contents in the source database instead of an isolated copy.
- **Proposed fix:** Resolve and compare canonical SQLite source/scratch paths, including SQLITE_FILE and the default path, reject equality and symlink aliases, and require an explicit safe scratch location.
- **Required verification:** Test exact path equality, normalized relative paths, symlink aliases, default SQLITE_FILE and the safe temporary default; assert source DB bytes/rows remain unchanged.
- **Fix state:** Not applied.

### REPO-011 — Logical backup reads tables without a consistent database snapshot

- **Status:** Potential consistency issue; runtime reproduction pending.
- **Priority:** Medium (backup integrity under concurrent writes).
- **Location:** server/scripts/dr-drill.js, backup().
- **Evidence:** The backup loops through table names and runs separate SELECT queries (including paginated queries) without wrapping the complete export in a read transaction. The PostgreSQL adapter uses ordinary pooled queries; under READ COMMITTED each statement may observe a different committed snapshot.
- **Impact:** Writes occurring during the backup may cause related tables to represent different points in time. Row-count validation during a later restore cannot prove cross-table transactional consistency.
- **Proposed fix:** Export under a consistent read-only snapshot/transaction with an appropriate isolation level, or use a database-native snapshot/export mechanism. Document the consistency guarantee for SQLite separately.
- **Required verification:** Run a controlled concurrent-write backup test with related parent/child rows and verify the backup represents a single consistent snapshot.
- **Fix state:** Not applied.


## Potential issues requiring deeper verification

### POT-001 — Migration application may leave a partially applied migration after failure

- **Status:** Potential issue; no failure injection or database test performed.
- **Priority:** Medium (schema consistency and recovery).
- **Locations:** server/lib/migrations.js, up() and down(); server/scripts/migrate.js.
- **Evidence:** The migration runner calls each migration's up/down handler and then writes/deletes its schema_migrations row as separate operations. The runner does not wrap the migration handler and ledger update in one transaction. execAll() also executes split statements sequentially. A migration that performs multiple statements and fails midway could leave some DDL applied while its ID remains unrecorded.
- **Impact:** A later retry may encounter a partially changed schema. The exact risk depends on each migration's idempotence and the database dialect's DDL transaction behavior.
- **Proposed investigation/fix:** Inventory every migration's statements and idempotence first. Then define an explicit atomicity strategy per dialect (transaction where supported, or a documented resumable/idempotent migration contract) and ensure the migration ledger is consistent with the chosen strategy.
- **Required verification:** Inject failure after the first of multiple statements on both PostgreSQL and SQLite; inspect schema and ledger; rerun safely; verify no duplicate/lost data and correct recovery.
- **Fix state:** Not applied.


### IMPROVE-002 — E2E harness defaults to CSP bypass and a Pi SDK stub

- **Status:** Confirmed test-harness behavior; coverage gap, not a demonstrated application defect.
- **Priority:** Low (integration-test fidelity).
- **Location:** `tests/e2e/harness.js`, `browser.newContext()`.
- **Evidence:** The shared E2E harness fulfills every request to `https://sdk.minepi.com/**` with an empty JavaScript stub and creates contexts with `bypassCSP: true` by default. A caller can override the CSP setting through context options. The inspected `tests/e2e/nabd-v2105.e2e.test.js` and `tests/e2e/ops.e2e.test.js` explicitly set `bypassCSP: false`; the general default therefore does not exercise the production CSP unless a suite opts in. The inspected test files do not establish real Pi SDK integration coverage.
- **Impact:** Most E2E suites validate application behavior in a deliberately permissive browser context, not the complete production security-policy/browser integration. The SDK stub also means those suites cannot establish compatibility with the live Pi SDK.
- **Proposed improvement:** Keep the deterministic stub for ordinary tests, but add a small dedicated CSP-enforced smoke suite covering shell, lazy chunk loading, and key same-origin resources. Keep real Pi SDK verification separate and opt-in, with explicit handling for external-network availability; do not make the full suite depend on the live SDK.
- **Required verification:** Run the dedicated suite with `bypassCSP: false`; assert no CSP violations for the selected critical routes and confirm the test fails if a required script/style is blocked. Document that live Pi SDK compatibility is not established by stubbed E2E runs.
- **Fix state:** Not applied; improvement only.


### REPO-012 — Startup failure path does not close resources already opened

- **Status:** Confirmed by source inspection; failure-path reproduction is pending.
- **Priority:** Medium (resource leakage during failed startup/restarts).
- **Locations:** `server/server.js`, `createApp()` and process entrypoint; `server/lib/scale.js`, `createScale()`.
- **Evidence:** `createApp()` opens the database before migrations and before constructing the scale adapters and services. The normal `close()` function is only created and returned at the very end of `createApp()`. There is no encompassing startup `try/catch/finally` that closes the DB or already-created scale adapters if migrations, adapter wiring, a service factory, demo boot, or later initialization throws. The process entrypoint catches a rejected `createApp()` promise, logs it and exits, but does not have access to the partially constructed resources. Within `createScale()`, the NATS connection is created before `waitReady()`/ `flush()`; the closer is registered only after `flush()` succeeds, so a failure during that interval can also leave the connection without a registered closer. Redis is registered before `cache.listen()`, but a later error can still prevent the partially built scale object from being returned to the caller.
- **Impact:** Failed boots can leave database pools or Redis/NATS connections open until process termination; this is especially relevant to repeated in-process `createApp()` attempts in tests, tooling, or embedding. The production entrypoint exits on failure, which limits the lifetime there, but does not make the factory safe for reuse.
- **Proposed fix:** Make startup resource acquisition exception-safe: maintain a cleanup stack as each resource is acquired, register closers immediately after creation (before awaits that can fail), and unwind in reverse order on any startup error. Keep the existing successful shutdown ordering explicit and idempotent.
- **Required verification:** Inject failures after DB connect, after NATS connection, during Redis cache subscription, during a service factory, and during demo boot; assert every opened pool/socket is closed exactly once and that a subsequent `createApp()` attempt can succeed. Run the existing server tests after the separately approved repair.
- **Fix state:** Not applied; no failure injection or runtime test was run during this audit.


### POT-002 — Shutdown does not wait for in-flight background work before closing the database

- **Status:** Potential lifecycle race confirmed by source structure; runtime reproduction pending.
- **Priority:** Medium (background job completion and graceful shutdown reliability).
- **Locations:** `server/server.js`, background interval jobs and `close()`; `server/lib/queue.js`, `start()`, `pump()`, `runOne()` and `stop()`.
- **Evidence:** The interval-job callback awaits its function, but the bootstrap retains only interval handles and clears them during `close()`; it does not track or await callbacks already executing. The queue increments an internal `running` count and runs `runOne(job)` asynchronously, while `stop()` only sets `stopped = true` and clears the polling interval. The returned close path calls `ctx.queue.stop()`, then closes the HTTP server, scale adapters and database without awaiting the queue's `running` count or the interval jobs already in progress. The queue exposes `drain()`, but the server shutdown path does not call it.
- **Impact:** A background handler that is still using the DB when shutdown reaches `db.close()` may fail partway through its work or fail to update the job's final status. Clearing the timer prevents future polling but does not cancel or finish the current task. The exact impact depends on the active handler and shutdown timing.
- **Proposed investigation/fix:** Track active interval callbacks and queue work; introduce a bounded graceful-drain phase after stopping new scheduling/claims and before closing scale/DB resources. Define what happens when the drain deadline expires (for example, leave the durable job recoverable and log the forced shutdown).
- **Required verification:** Start a deliberately delayed queue handler and interval job that both perform DB work, initiate shutdown while they are active, and assert the DB remains available until completion or the documented timeout. Verify no new jobs are claimed after stop and that timeout behavior leaves jobs recoverable.
- **Fix state:** Not applied; no runtime race test was run during this audit.


### REPO-013 — Nightly PostgreSQL backup pipeline can mask pg_dump failure

- **Status:** Confirmed from POSIX shell pipeline semantics and source inspection; no live backup was run.
- **Priority:** High (backup integrity / recoverability).
- **Locations:** `ops/backup/backup.sh`, the `pg_dump | openssl enc` pipeline; `docker-compose.yml`, backup service entrypoint.
- **Evidence:** The script uses `#!/bin/sh` and `set -eu`, then runs `pg_dump --format=custom ... | openssl enc ... -out "$OUT"`. POSIX `sh` does not provide portable `pipefail`; the pipeline status is therefore the status of the final command. If `pg_dump` exits non-zero after writing partial output while OpenSSL successfully encrypts its stdin and exits zero, the script proceeds to write a SHA-256 sidecar, apply retention, and print `backup ok`. The Compose backup service invokes this script from its daily loop.
- **Impact:** A failed or incomplete database dump can be reported as a successful backup. The checksum only proves that the encrypted output has not changed since the checksum was written; it does not prove that the dump is complete or restorable.
- **Proposed fix:** Avoid relying on non-portable `pipefail`: write the custom dump to a protected temporary file first, check `pg_dump` exit status, then encrypt to a second temporary file, verify it with `pg_restore --list` (and preferably a restore drill), and atomically rename final artifact and checksum only after all checks pass. Ensure temporary files are removed on every exit and use restrictive permissions from creation.
- **Required verification:** Stub `pg_dump` to emit partial bytes then exit non-zero while OpenSSL succeeds; assert the script fails, does not publish a final backup or checksum, preserves the previous valid backup, and cleans temporary files. Also test a successful dump/encrypt/list path and an interrupted encryption path.
- **Fix state:** Not applied; no backup command was executed.


### REPO-014 — AI vault rotation accepts any existing file as its required backup

- **Status:** Confirmed by source inspection; no rotation was run.
- **Priority:** High (recovery protection for encrypted member provider credentials).
- **Locations:** `server/scripts/ai-vault-rotate.js`, `apply` command; `server/ai-core/rotate.js`, `backup()` and `apply()`.
- **Evidence:** The CLI's `apply` branch checks only that the supplied `--backup=FILE` path exists, then checks the explicit confirmation flag and calls `R.apply(db, vault)`. It never reads, parses, hashes, or compares the supplied backup file before modifying rows. `R.backup()` emits a JSON document with kind `ai_credentials_encrypted_backup` and the encrypted credential columns, plus a SHA-256 value returned separately by the function; the CLI writes the JSON file and prints the hash, but the apply path does not validate either the backup format or that it contains the current credential rows. An empty, unrelated, stale, or malformed file therefore satisfies the CLI's backup precondition.
- **Impact:** The operator can rotate encrypted credentials without a usable recovery snapshot. If the new key/configuration is later found defective, the expected rollback path may be unavailable or incomplete.
- **Proposed fix:** Before any write, parse and validate the backup document, verify a recorded checksum (store it in a sidecar or authenticated manifest), and compare its credential identities/count and pre-rotation encrypted fields with the current rows that will be changed. Refuse apply on missing, malformed, stale, incomplete, or mismatched backup. Consider generating the backup atomically as part of the same guarded command and reporting its path/hash before confirmation.
- **Required verification:** Test missing, empty, malformed, stale, wrong-kind, checksum-mismatched, incomplete, and exact-current backups. Every invalid case must fail before the first UPDATE; a valid backup must permit apply and restore all rotated rows to their original encrypted fields.
- **Fix state:** Not applied; no vault key or credential row was changed during this audit.


### POT-003 — Database storage total-cap check is not atomic with the blob write

- **Status:** Race condition evident from source structure; concurrent reproduction not run.
- **Priority:** Medium (storage quota enforcement / database capacity protection).
- **Locations:** `server/lib/storage.js`, `createDbStorage()`, `guard()`, `put()`, and `putIfAbsent()`.
- **Evidence:** `guard()` reads `SUM(size)` from `blobs`, calculates the proposed total, then returns. The caller performs the INSERT/UPSERT in a separate database operation. There is no shared transaction, lock, reservation row, or database constraint covering the aggregate. Two concurrent writes can both observe sufficient remaining capacity and both pass the guard, after which both writes can commit and take usage above `STORAGE_DB_MAX_TOTAL_MB`. The same check-then-write structure exists in the read-through adoption path.
- **Impact:** The advertised total storage cap is a best-effort guard under concurrent traffic, not a strict upper bound. Multiple app instances make the race more likely and an overrun can consume more database space than configured.
- **Proposed fix:** Enforce capacity atomically across app instances, for example with a transactional reservation/usage ledger and row-level locking, or a database-side accounting mechanism. Reconcile reservations on failed writes and overwrites; retain the per-file guard. Do not rely on a process-local mutex alone.
- **Required verification:** Run parallel writes whose combined sizes exceed the remaining quota, including two app/storage instances and concurrent overwrites. Assert committed blob usage never exceeds the cap and failed writes leave no reservation or partial row.
- **Fix state:** Not applied; no concurrent storage stress test was run.


### REPO-016 — AI attachment bytes can become untracked storage orphans if metadata insertion fails

- **Status:** Confirmed failure window from source inspection; no fault injection performed.
- **Priority:** Medium (unaccounted storage consumption / orphaned member files).
- **Locations:** `server/ai-core/attachments.js`, `upload()`; `server/services/media.js`, admin `storageFiles()` / `storageReport()` / `cleanOrphans()`.
- **Evidence:** For image/PDF attachments with stored bytes, `upload()` calls `storage.put(aif/<id>_<random>, ...)` before inserting the corresponding `ai_attachments` row. If the later INSERT fails, no attachment row exists to identify or delete the stored object. The existing AI attachment sweep only selects old unsent rows from `ai_attachments`; it cannot find an object with no row. The media orphan report recognizes media keys matching `md_<id>...` and does not enumerate `aif/` keys, so the existing admin cleanup does not discover these AI attachment orphans either.
- **Impact:** A failed attachment metadata write can leave inaccessible bytes consuming DB/S3 storage indefinitely, with no current report/cleanup path for them.
- **Proposed fix:** On metadata INSERT failure, best-effort delete the just-written key and rethrow the original error. Add a bounded reconciliation report for `aif/` storage keys without matching `ai_attachments.storage_key`, with a conservative age threshold and explicit dry-run/confirmation before deletion.
- **Required verification:** Inject a failure into the attachment-row INSERT after a successful storage write; assert the object is removed or reported as an orphan, and verify the normal upload/remove/conversation-delete flows remain correct for DB and S3/local drivers.
- **Fix state:** Not applied; no attachment data was uploaded or deleted during this audit.


### REPO-017 — Resumable upload chunks remain on ephemeral local disk although their session registry is durable

- **Status:** Confirmed documented architecture behavior; deployment impact depends on storage topology.
- **Priority:** Medium (interrupted-upload continuity during deploy/restart).
- **Locations:** `server/services/media.js`, chunk session setup; `server/lib/chunked-upload.js`; `server/migrations/072_upload_sessions.js`; `docs/MEDIA-STORAGE.md`.
- **Evidence:** Migration 072 stores the upload-session registry in the database, but the chunk-store implementation writes `manifest.json` and each `.part` file under `<STORAGE_DIR>/tmp/uploads/<id>/`. The service comment explicitly notes that a database session row whose files are gone after redeploy reads as 404. The DB media-storage driver persists completed media blobs, but it does not move in-progress chunk bytes into the database or object storage.
- **Impact:** A deploy or host restart that wipes `STORAGE_DIR` destroys every in-progress chunked upload. The durable registry does not make those partial uploads resumable after the disk is lost; members must restart the upload.
- **Proposed fix:** For hosts with ephemeral filesystems, either place the chunk directory on a persistent disk shared by the serving instance, or store chunks in a durable object store with lifecycle cleanup. If the product intentionally accepts restart loss, surface that limitation in user-facing upload behavior and deployment documentation.
- **Required verification:** Begin an upload, store multiple chunks, restart with an empty storage directory while retaining the database, and verify the selected durable design can resume (or clearly reports that the upload must restart). Also verify expiry removes both registry and bytes.
- **Fix state:** Not applied; no live upload or deployment was performed.


### REPO-018 — Account erasure can be marked completed even when individual deletion steps fail

- **Status:** Confirmed from control flow; failure injection not run.
- **Priority:** High (data-subject deletion correctness and audit integrity).
- **Locations:** `server/services/compliance.js`, `eraseUser()` and `processDueDeletions()`.
- **Evidence:** The local helper `run(label, sql, params)` catches every database error, stores an `"error: ..."` string in the steps report, and does not rethrow. After `eraseUser()` returns, `processDueDeletions()` unconditionally changes the DSR request to `completed`, even if one or more required erasure steps recorded an error. The catch/retry branch in `processDueDeletions()` is therefore bypassed for those per-step failures.
- **Impact:** A deletion request can be reported as completed while personal data remains in one or more tables. The audit log and member-facing request status can overstate erasure completion.
- **Proposed fix:** Classify steps as required vs intentionally retained/optional. Let required-step failures fail the erasure transaction or return a structured incomplete result that keeps the request in a retryable failed/processing state. Only mark completed when all required steps succeeded; expose a safe summary without leaking SQL details.
- **Required verification:** Inject a failure into each required table deletion/update in turn. Assert the DSR is not marked completed, retry is safe/idempotent, and a subsequent successful run completes only after all required data is erased/anonymised.
- **Fix state:** Not applied; no deletion requests or database operations were executed during this audit.


### REPO-019 — AI attachment rows and stored bytes are missing from the account-erasure data map

- **Status:** Confirmed from source and migration inspection; no account erasure executed.
- **Priority:** High (member data retention and privacy request completeness).
- **Locations:** `server/lib/compliance-lib.js` `DATA_MAP` AI Core section; `server/services/compliance.js` `eraseUser()`; `server/migrations/103_ai_core_phase4.js`; `server/ai-core/attachments.js`.
- **Evidence:** The compliance `DATA_MAP` includes `ai_provider_connections`, `ai_credentials`, `ai_oauth_states`, `ai_conversations`, `ai_messages` and usage records, but contains no `ai_attachments` entry. Migration 103 creates `ai_attachments` with `user_id` and `storage_key`, and the attachment service provides `removeUser(uid)` to delete both stored bytes and metadata rows. The account erasure path iterates only `DATA_MAP` plus a small fixed list of extra tables; it does not call `ctx.services.aiCore.attachments.removeUser` (or equivalent), and the attachment table has no foreign-key cascade in migration 103. Thus the attachment metadata, extracted text, and any `aif/` objects can survive account anonymisation.
- **Impact:** A completed account-erasure request may leave AI image/PDF attachments, filenames, extracted document text, and stored bytes associated with the old user ID in the database/object store.
- **Proposed fix:** Add `ai_attachments` to the personal-data map with the correct owner selector and delete policy, and explicitly remove its storage objects before deleting rows (or wire a dedicated service cleanup into the erasure orchestrator). Ensure errors are treated as required erasure failures under REPO-018. Decide and document whether any audit metadata is retained separately.
- **Required verification:** Create unsent and sent AI attachments for a test account, run the erasure workflow against an isolated test database and storage adapter, then assert no `ai_attachments` rows or `aif/` objects remain and the DSR is completed only after successful cleanup. Also verify DB and S3-compatible storage paths.
- **Fix state:** Not applied; no member data was changed or deleted.
