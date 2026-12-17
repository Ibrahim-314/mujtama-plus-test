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

### REPO-002 — Explore album service is not referenced by the server bootstrap

- **Status:** Potential issue; requires a repository-wide dynamic-reference and route-ownership check before classifying as dead code.
- **Priority:** Low to Medium.
- **Location:** `server/services/explore-album.js`; bootstrap inventory in `server/server.js`.
- **Evidence:** The inspected tree contains 116 files in `server/services/`. A static comparison found 114 direct `ctx.services.* = require("./services/...")` assignments and 115 unique service-module require references in `server/server.js` (the extra require is the conditional seed service). `explore-album.js` is the only service file not referenced by that bootstrap file.
- **Impact:** The module may be legacy/unreachable code, or it may be loaded indirectly through another module or a dynamic path. Removing it without tracing route ownership, tests and runtime imports could remove functionality or test fixtures.
- **Next verification:** Search all tracked server and test sources for its exported API, route names and indirect imports; inspect Explore service route ownership; confirm whether its endpoints are registered elsewhere; then run focused Explore tests. Do not delete or archive until this is resolved.
- **Fix state:** Not applied; no deletion or source change.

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
