# Frontend Dependency Map — Phase 4 Baseline

**Repository:** `Ibrahim-314/mujtama-plus-test`  
**Reference baseline:** `chore/phase3-documentation-v2212`  
**Application version at baseline:** `2.212.0`  
**Status:** Mapping only. No application files were moved, renamed, or rewritten.

## 1. Executive finding

The frontend is not a simple flat collection of independent files. It is a classic-script SPA whose production build derives eager bundles, lazy JS/CSS chunks, nested sub-chunks, hashed asset names, and a versioned service worker from HTML attributes in `index.html`. Runtime route-to-chunk relationships are also maintained separately in `chunks.js`.

**Therefore, moving frontend files before completing the dependency inventory and adding path-aware checks is unsafe.** Phase 4 starts with mapping only; physical reorganization is a later gated step.

## 2. Measured HTML entry-point inventory

Parsed directly from `index.html` on the Phase 3 baseline:

| Item | Count | Meaning |
|---|---:|---|
| Script tags | 145 | Includes the external Pi SDK |
| Script tags marked `data-chunk` | 123 | Inputs to lazy JS chunk generation |
| Stylesheet links | 55 | Includes the eager theme stylesheet |
| Stylesheet links marked `data-chunk` | 54 | Inputs to CSS chunk generation |
| Eager local script tags | 21 | Loaded in the core sequence by the current build parser |
| Eager stylesheet links | 1 | `theme.css` |

These counts describe tags, not unique modules or runtime network requests. Multiple tags can be grouped into one chunk; a chunk may contain several files.

## 3. Runtime loading graph

### Entry point and eager sequence

`index.html` defines the app shell and ordered script list. The eager local sequence begins with:

- `platform.js`
- `pi-adapter.js`
- `store.js`, `feed.js`, `app.js`
- `registry.js`, `v12.js`, `sync.js`, `ui.js`, `nav.js`
- Shared security, identity, rich-text, video-player, content and notification modules
- `chunks.js`, which initializes the on-demand loader

The external Pi SDK is separately referenced from `https://sdk.minepi.com/pi-sdk.js`.

### Lazy JS/CSS chunks

The HTML uses `data-chunk` to identify grouped assets. `data-parent` creates nested sub-chunk relationships. The inspected examples include:

- `discovery` → `explore` → `galaxy`, `collections`, `trust`, `pulse`, `doors`
- `discovery` → `post`
- `market` → the market sub-versions `mk2` through `mk55`
- Feature areas including communities, creator studio, work, teams, courses, knowledge, MJT, AI hub and clips

The runtime loader in `chunks.js` maps route names to chunk names, applies prerequisite ordering (for example, shared feature styles, work before teams/reviews, communities before community admin, and composer core before composer UI), and injects hashed script and stylesheet URLs. This mapping is a separate dependency source and must be updated together with any future path move.

## 4. Production build behavior (`tools/build.mjs`)

The inspected build script:

1. Reads `index.html` and extracts eager scripts, grouped lazy scripts, eager styles, grouped lazy styles and nested sub-chunks using HTML-attribute regexes.
2. Concatenates eager scripts in HTML order and bundles/minifies them with esbuild.
3. Builds lazy JS and CSS chunks with content-derived hashed names and registers them in `window.__CHUNKS` / `window.__CSS`.
4. Removes the source script/style tags from the generated HTML and inserts the generated core bundles.
5. Rewrites the service-worker cache version using a content hash and replaces `__APP_VERSION__`.
6. Copies additional runtime assets, including `vendor/`, the Godot engine export under `nabd/engine/`, `assets/explore/` when present, `public/`, and `gallery.html` when present.
7. Copies raw `theme.css`, `ui.js`, and CSS chunk source files for pages such as the gallery.
8. Generates Brotli/gzip siblings and `build.json`.

**Important constraint:** the build currently expects source paths in the root and in named subdirectories. A future move must update the HTML, build copy rules, runtime URL references, and tests as one coherent change.

## 5. Service worker and offline/cache dependencies (`sw.js`)

The service worker:

- Is registered at the root URL `/sw.js` by `platform.js`.
- Uses a content-hash cache version injected by the production build.
- Pre-caches `/`, `/index.html`, `/manifest.json`, and `/icons/icon-192.png`.
- Uses hashed-asset URL matching for cache-first behavior.
- Treats API, media, navigation, offline drafts and share-target requests through separate strategies.
- Explicitly bypasses the service-worker media cache for `/nabd/engine/`.

Moving or renaming static files therefore also requires checking service-worker shell paths, cache matching rules, manifest paths, server static-file handling and offline behavior.

## 6. Files and path families that must be mapped before any move

| Family | Current evidence | Required follow-up |
|---|---|---|
| Root JS modules | Ordered references in `index.html`; dynamic route loading in `chunks.js` | Identify imports/requires, globals, registration order and runtime string paths |
| Root CSS modules | 54 chunk-tagged stylesheet references plus `theme.css` | Parse every `url()`, `@import`, font and image reference |
| Nested video modules | `video/player/` and `video/clips/` references | Preserve concatenation order and any relative asset URLs |
| Game export | `nabd/engine/` special build/copy path | Keep its copy/decompression and no-SW-cache behavior intact |
| Public/PWA assets | `public/`, `manifest.json`, icons, validation file | Verify install, share target, icons and root URL semantics |
| Explore media | `assets/explore/` conditional copy | Verify all CSS/JS image and font URLs |
| Build outputs | `dist/`, hashed bundles, preload/build manifests | Ensure clean rebuild and no stale references |
| Tests and tooling | Build, budget, E2E and repo-integrity scripts | Find assumptions about root paths and fixtures |

## 7. Safety gates before the first physical move

No frontend file should be moved until all of the following are complete:

1. Enumerate every HTML script/style reference and verify each local source exists.
2. Enumerate dynamic JS imports, script injection, fetch paths, worker registrations and string-built asset URLs.
3. Parse CSS references (`url()`, `@import`, fonts, images) recursively and verify targets.
4. Inventory manifest, service-worker, public, vendor, game and copied static assets.
5. Search test files, build scripts, server static routes, deployment config and documentation for path assumptions.
6. Establish a clean baseline build and record output files/hashes and all relevant test results.
7. Add a path-integrity check that understands the proposed new layout.
8. Move one small, isolated family at a time; update all references in the same commit and prove build/tests before proceeding.

## 8. Known limitations of this mapping

This is a first dependency-map report, not a complete proof that every runtime path has been discovered. The current pass inspected `index.html`, `tools/build.mjs`, `chunks.js`, `platform.js`, `sw.js`, and the root package manifests. It has **not yet** recursively parsed every JS/CSS source, every test, server static-file route, generated runtime URL, or browser network trace. No full build, browser E2E suite, or visual regression suite was run during this mapping pass.

## 9. Decision

**Phase 4 mapping baseline created; no file moves approved or performed.** The next sub-step is a source-wide reference inventory and path validation report. Only after that report is reviewed should a minimal pilot move be proposed. This work does not authorize merging earlier draft PRs, changing `main`, deploying to Render, or modifying any database.

## 10. Repository tree inventory (same Phase 3 baseline)

A recursive Git tree query returned **1,367 entries** with `truncated=false`: 940 JavaScript-family files (`.js/.mjs/.cjs`), 55 CSS files, 5 HTML files, and 447 entries under `tests/`. This is a file inventory, not a claim that all 940 JS files or 447 test files have been semantically audited. The source-wide reference scan remains outstanding.

## 11. Entry-point source-path validation (completed)

A structural cross-check compared the HTML entry-point tags against the recursive Git tree on the same baseline:

- 145 script tags exist in HTML; 144 local scripts are recognized by the build parser (the remaining tag is the external Pi SDK).
- All 144 local script source paths exist in the repository tree.
- All 55 stylesheet source paths are recognized by the build parser and exist in the repository tree.
- 34 declared `data-parent` relationships were found across JS/CSS entries; every referenced parent chunk has a matching chunk declaration.
- No missing local script or stylesheet source paths and no unresolved parent-chunk references were found in this entry-point check.

This closes only the HTML-to-source existence check. It does not prove that CSS `url()` targets, runtime-generated URLs, dynamic fetch paths, test fixtures, or server static paths are all valid.

## 12. CSS asset-reference scan (completed)

All **55 CSS files** in the baseline Git tree were inspected for `url(...)` and `@import` references:

- No CSS `@import` directives were found.
- No relative CSS asset URLs were found.
- Two stylesheets contain root-absolute icon references: `gate.css` and `theme.css`, pointing to `/icons/logo-mark-128.png` and `/icons/logo-mark-240.png` (theme repeats the 128px reference).
- Both referenced icon files exist under `public/icons/`; `tools/build.mjs` copies the contents of `public/` into the `dist/` root, preserving the requested `/icons/...` URLs.

This closes the CSS URL/import inventory for the 55 tracked stylesheets. It does not inspect CSS strings assembled at runtime in JavaScript, image/font paths in HTML or JS, or browser request behavior.

## 13. Runtime-generated script loading and server-owned UI asset

The runtime script loader was inspected in `chunks.js`:

- Lazy JS chunks are loaded by creating a `script` element and assigning the hashed URL from `window.__CHUNKS[name]`.
- Lazy CSS chunks are loaded by creating a `link` element and assigning the URL from `window.__CSS[name]`.
- The route-to-chunk registry, prerequisite order and late-loading route groups are hard-coded in `chunks.js`; this file is part of the eager core sequence and must move only with its registry and build mapping kept consistent.
- The admin operations UI is a separate runtime asset: `chunks.js` requests `/ops-ui.js` for the admin hub. Its source is `server/ui/ops-ui.js`, not a root frontend file and not a normal `index.html` chunk.

The special asset route was traced end-to-end:

1. `server/services/observability.js` reads `server/ui/ops-ui.js`, compresses it and serves it at `GET /ops-ui.js` with ETag and `no-cache` headers.
2. `server/server.js` calls the observability service's SSR handler before its ordinary static-file fallback.
3. The operations UI calls admin-only API endpoints; the JavaScript asset itself contains the UI code but does not expose operations data.

**Move constraint:** do not relocate `server/ui/ops-ui.js` as part of frontend root-file moves. Any future change must update the observability service path and verify `GET /ops-ui.js`, compression/ETag behavior and admin-only API authorization.

## 14. Static serving and build output relationship

The inspected request path confirms that non-API GET requests are handled in this order: special SSR/service handlers (including observability), then `serveStatic(config.webRoot, ...)`, then SPA fallback to `/index.html`. `WEB_ROOT` defaults to the repository root in development; production build documentation states `WEB_ROOT=dist`.

The static server refuses sensitive/internal top-level directories and selected file extensions/names, applies MIME/cache/security headers, serves precompressed siblings when available, and treats hashed assets as immutable. `sw.js` is served with no-cache and root service-worker scope. These rules mean a file move must preserve public URL paths or explicitly update server/build/client references; merely moving a source file into a new folder can change what is publicly served.

## 15. Remaining source-wide work

The current pass has traced the central chunk loader and the exceptional `/ops-ui.js` route. It has **not** completed an exhaustive scan of all 121 root JS files, every JS asset URL/fetch string, all 447 test-tree entries, all server service SSR/static paths, or browser network traces. No file move should begin until those remaining references are inventoried and a reproducible build/test baseline is recorded.

## 16. Root-level JavaScript runtime asset scan (completed)

All **121 root-level JavaScript files** in the baseline tree were inspected for common runtime-loading patterns: script/link element creation, `.src` assignment, dynamic `import()`, Web Workers, service-worker registration, direct navigation assignments, and literal fetch paths.

The material non-API asset/path findings were:

| Runtime reference | Source file(s) | Target / handling | Validation |
|---|---|---|---|
| Dynamic feature script + stylesheet | `chunks.js` | Hashed `window.__CHUNKS` / `window.__CSS` maps emitted by `tools/build.mjs` | Already covered by chunk graph and HTML source-path validation |
| Admin operations UI | `chunks.js`, `pi-ui.js` | `/ops-ui.js` | Served by `server/services/observability.js` from `server/ui/ops-ui.js` |
| QR code helper | `comms-ui.js`, `community-ui.js`, `gate-ui.js`, `secx-ui.js` | `vendor/qrcode.js` (relative in three modules, root-absolute in one) | File exists; build copies `vendor/` into `dist/vendor/` |
| Pi SDK | `pi-adapter.js` (also external script reference in the HTML shell) | `https://sdk.minepi.com/pi-sdk.js` | External dependency; not a repository file to relocate |
| What's New data | `pwa-ui.js` | `/whatsnew.json` | Exists at `public/whatsnew.json`; build copies `public/` to `dist/` |
| Printable professional profile | `work-ui.js` | `/cv/{handle}` | Handled by the server-side professional-profile service before static fallback |

No `new Worker(...)` or dynamic `import(...)` pattern was found in these 121 root-level JS files. This is a bounded source scan, not a whole-repository proof: nested JS under `server/`, `video/`, `nabd/`, `tools/` and test fixtures were not included in this specific pass.

**Move constraint:** preserve `vendor/` at the public URL `/vendor/` unless all four QR-loader call sites and the build copy rule are changed together. Preserve `public/whatsnew.json`, the server-owned `/ops-ui.js` route and the SSR `/cv/{handle}` route independently of any client source organization.

## 17. Existing browser-test coverage relevant to reorganization

Two focused E2E suites were inspected (not executed in this mapping pass):

- `tests/e2e/chunk-once-v281.e2e.test.js` exercises first-load behavior for lazy chunks, including the clips viewer and a lazy v1.2 route. It asserts that route/chunk arrival does not mount the screen repeatedly and that no page errors occur.
- `tests/e2e/pwa.e2e.test.js` explicitly runs against the real server and production build with the service worker enabled. It checks the manifest and an icon URL, SW control, arrival of the lazy PWA module, offline feed caching, queued offline drafts, the share target, and the app screen.

These tests provide useful regression anchors for the loader and PWA paths, but they are not a complete visual or route-by-route test of all 79 top-level JS chunk groups and 25 top-level CSS chunk groups. A future move must run these suites plus the full required build, unit, server and E2E checks. No tests were run as part of this documentation-only pass.

## 16. Additional runtime URL and media findings

Further source inspection traced these non-chunk runtime paths:

- `nabd/nabd-ui.js` mounts the Godot export in a same-origin iframe at `/nabd/engine/index.html?v=...`. The build explicitly copies `nabd/engine/` into `dist/nabd/engine/`, reconstructing the compressed WASM/PCK files from numbered gzip parts. The service worker deliberately bypasses `/nabd/engine/` so the large engine remains in the browser HTTP cache rather than the SW cache. Keep the game export, bridge URL, build-copy logic and SW exclusion aligned; this is not a normal lazy JS chunk.
- The explore album is copied separately from `assets/explore/` into `dist/assets/explore/`; its images/fonts are fetched by the explore feature. It must not be treated as disposable or moved without tracing the feature's URL references and the build copy rule.
- `public/` is copied verbatim into the dist root. The manifest's icon URLs therefore resolve under `/icons/` from the copied public assets.
- `gallery.html` is copied separately, and the build also preserves raw `theme.css`, `ui.js`, and lazy CSS files for the gallery/design preview. These raw files are distinct from the minified application bundle and have a build-time purpose.
- Media URLs use `/media/<basename>`; the media service may serve from durable DB storage and applies private-community and paid-content access gates before streaming. The server's main request handler intercepts `/media/` before static serving. Do not move or replace this route with ordinary static hosting; it is a protected dynamic media endpoint.
- The service worker caches eligible image-like `/media/` responses but avoids caching video/audio streams and respects private/no-store response headers. Any media route refactor must preserve those response headers and the current cache policy.

## 17. Build and runtime path constraints confirmed

The production builder parses script and stylesheet tags from `index.html`, groups lazy chunks by `data-chunk`, builds nested `data-parent` subchunks, injects hashed URL maps into the parent/core bundles, and emits hashed app shell files under `/assets/`. It also creates `preload.json`, stamps the service worker version, copies vendor assets, reconstructs the Godot export, copies explore assets and public files, and preserves the gallery's raw dependencies.

This confirms that moving a frontend file can require coordinated edits to: HTML tags and attribute order, chunk/parent registries, build copy rules, hashed asset maps, raw gallery dependencies, service-worker cache rules, and server routes. A simple filesystem reorganization is unsafe.

**Scope limitation remains:** this is a targeted trace of the central loader, build output, Godot, explore assets, gallery dependencies, media and observability UI. It is not yet a complete scan of every root JS file, every runtime URL in every feature, every E2E path assertion, or a live browser network trace. No files have been moved and no runtime tests have been run in this pass.

## 18. Confirmed E2E build-freshness dependency gap

The E2E harness in `tests/e2e/harness.js` uses `ensureBuild()` to decide whether the shared production `dist/` output is fresh. Its timestamp walk includes root-level JS/CSS/HTML files and recursively scans `public/`, `vendor/`, and `video/`, plus `tools/build.mjs`.

However, `tools/build.mjs` also copies two independently changing source trees into `dist/`:

- `nabd/engine/` (including Godot HTML, WASM/PCK and supporting assets)
- `assets/explore/` (explore album images and fonts)

Those two trees are not included in the current `ensureBuild()` freshness walk. Therefore, if a file under either tree changes while an existing `dist/build.json` remains newer than all currently watched paths, E2E may reuse stale built assets rather than rebuilding. This is a concrete test-harness invalidation gap, not proof that current production assets are stale.

**Recommended isolated correction:** include recursive timestamp walks for `nabd/engine/` and `assets/explore/` in `ensureBuild()`, and update its source-list comment. Add a focused unit test or harness-level check that touching a file under each copied tree invalidates the build. This correction has not yet been applied in this documentation-only phase.

## 19. E2E tests that bind directly to repository-root filenames

Targeted inspection of the E2E suites found direct filesystem dependencies that would be missed by a browser-only URL scan:

- `tests/e2e/market-m5-5-v2212.e2e.test.js` resolves the repository root from `__dirname` and reads five root-level English catalogues (`i18n-en.js`, `i18n-enplus.js`, `i18n-enextra.js`, `i18n-enstock.js`, `i18n-enorders.js`) plus `market-m55-ui.js` and `market-ui.js`. Moving these files requires updating this test's source paths or introducing a stable source-path helper.
- `tests/e2e/nabd-v2105.e2e.test.js` asserts public URLs for the game export's WASM, PCK and HTML files. The URL contract must remain unchanged even if the source export is reorganized.
- `tests/e2e/ops.e2e.test.js` reads `server/ui/ops-ui.js` directly and verifies the built core does not contain the operations UI implementation. The server-side UI location is therefore also a test contract.
- `tests/e2e/explore-album-v2171.e2e.test.js` sets `SEED_ROOT` from the repository root and loads accessibility tooling from the installed package. Preserve the root-resolution contract and package dependency when restructuring tests or tools.

## 20. Build parser and source-path contracts

The inspected build script parses HTML script and stylesheet tags with regular expressions that expect specific attribute ordering and constrained relative path shapes. It also derives chunk/subchunk registries from `data-chunk` and `data-parent`, then reads source files by paths extracted from those tags. Therefore, future HTML formatting or attribute-order changes can affect chunk discovery even if the browser would otherwise accept the markup.

The builder separately preserves raw gallery dependencies (`theme.css`, `ui.js`, and lazy CSS source files) in addition to emitting hashed bundles. These raw copies must be included in any move plan and verified by a gallery smoke test.

**Practical rule for the upcoming move phase:** every move proposal must include an explicit update matrix for (1) HTML tags, (2) chunk registry and parent links, (3) build parser/copy rules, (4) E2E filesystem reads, (5) public URL contracts, and (6) service-worker cache behavior. No file move is authorized by this report alone.

## 21. Findings register

The central defect and move-constraint log is maintained in [`FINDINGS-REGISTER.md`](./FINDINGS-REGISTER.md). The current confirmed item is REPO-001 (E2E build freshness omits two copied source trees); MOVE-001 through MOVE-003 document source-path and build contracts that must be preserved during reorganization. Findings remain separate from fixes and are not considered closed until a repair has its own verification evidence.


## 22. Current chunk-parent graph verification

A fresh static parse of the current Phase 4 branch's index.html found 98 distinct chunk names across 177 JS/CSS references. Of those references, 34 are nested child declarations. All declared parent names exist, no child name is assigned conflicting parents, and the parent graph has no cycle. The deepest current nesting is two edges (discovery → explore → album subchunks, and market → individual market subchunks).

This is a static structural check only; it does not prove browser load order, CSS readiness, or runtime route behavior. It does provide a useful invariant for future moves: every data-parent must resolve to a registered chunk and the graph must remain acyclic.


## 23. E2E browser-context fidelity and security-policy coverage

The shared harness in `tests/e2e/harness.js` creates browser contexts with `bypassCSP: true` by default and intercepts `https://sdk.minepi.com/**` with an empty JavaScript stub. The context wrapper spreads caller options after the default, so an individual suite can explicitly enforce the server's policy with `bypassCSP: false`.

A targeted review confirmed that both `tests/e2e/nabd-v2105.e2e.test.js` and `tests/e2e/ops.e2e.test.js` opt into CSP enforcement. The PWA and chunk-once suites inspected in this pass use the shared default context. This is a deliberate deterministic test setup, not evidence that the production app violates CSP. It does mean broad E2E success alone should not be reported as proof of production CSP compatibility or live Pi SDK compatibility.

**Recommended coverage improvement:** add a small dedicated CSP-enforced smoke suite for the app shell, one representative lazy chunk, and same-origin runtime assets. Keep ordinary tests on the stable Pi SDK stub. Treat live Pi SDK compatibility as a separate, explicitly network-dependent check rather than making the entire E2E suite depend on an external SDK.

No application source was changed and no browser test was executed during this inspection. See `IMPROVE-002` in the findings register.
