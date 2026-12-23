# Runtime File Dependency Map

## Purpose

This map records the high-risk path dependencies that must be updated together when reorganizing the repository. It is based on inspection of `main` at `8019d2cfb9cd0fd5d605963bc8729e30c63b0025`. It is a navigation aid, not a claim that every indirect reference has been exhaustively enumerated.

## Confirmed entry points and path contracts

| Area | Current contract | Reorganization implication |
|---|---|---|
| Browser entry | Root `index.html` | Keep at root until static hosting and all relative URLs are migrated together. |
| Core browser boot | `platform.js`, `pi-adapter.js`, `store.js`, `feed.js`, `app.js`, `registry.js`, `v12.js`, `sync.js`, `ui.js`, `nav.js` are loaded by script tags in `index.html`. | These are runtime entry dependencies, not safe standalone moves. |
| UI modules | Many `*-ui.js` modules are loaded by script tags and/or the route chunk loader. | Trace direct script tags, route registries, dynamic loading, and module order before moving. |
| CSS | Root `index.html` links many root CSS files directly with `data-chunk` and `data-parent`. | Preserve exact relative URLs or update all links and chunk relationships atomically. |
| Chunk routing | Root `chunks.js` defines `ROUTES`, dynamic chunk loading, and special injected routes such as `/ops-ui.js`. | Route-to-file relationships and load order must be migrated together. |
| Registries | Root `registry.js` exposes extension registries consumed by route logic. | Do not split or move registries without tracing global registration order. |
| Service worker | Root `sw.js` caches the app shell and applies URL-based caching rules. | Any asset path changes require service-worker cache and offline-path verification. |
| Root package | Root `package.json` scripts use root paths such as `server/server.js`, `tools/**/*.mjs`, `tests/**/*.js`, and `server/lib/**/*.js`. | Update scripts and test discovery patterns in the same change as file moves. |
| Server package | `server/package.json` starts `node server.js` relative to the server directory and runs migrations from `scripts/migrate.js`. | Preserve server working-directory assumptions. |
| Docker | Root `Dockerfile` copies root package files, `server/`, and selected root JS files (`richtext.js`, `protection-core.js`, `minors-core.js`, `store.js`, `v12.js`). | Docker build context and COPY paths are hard dependencies. |
| Compose | Root `docker-compose.yml` references operational scripts and secrets under `ops/`. | Keep provider/ops paths stable until container and backup contracts are migrated. |

## High-risk browser references

The following are confirmed in root `index.html`:
- Relative stylesheets including `theme.css`, `communities.css`, `creation.css`, `composer.css`, `discovery.css`, `explore.css`, `homehub.css`, `market.css`, and many feature-specific stylesheets.
- Direct script tags for core boot files and many feature modules.
- Nested paths already exist for `video/player/`, `video/clips/`, and `nabd/`; the project is not a fully flat frontend, so future grouping should respect existing feature boundaries.

## First safe grouping candidates

These are candidates for a later move after link and tooling checks, not moves approved by this document:
1. Topic documentation under `docs/`, after checking Markdown links and external references.
2. Standalone maintenance scripts under `tools/`, after checking root package scripts and operational docs.
3. Hosting/container manifests under `infrastructure/`, only after updating all deployment-provider expectations and local operator instructions.
4. Browser feature modules in small cohesive groups, only after updating `index.html`, `chunks.js`, service-worker behavior, tests, and CSS asset URLs in the same PR.

## Files intentionally left in place for now

- `index.html`, root `package.json`, root lockfile, `Dockerfile`, `docker-compose.yml`, `server/`, `tests/`, `tools/`.
- Browser modules and CSS loaded from root.
- Service worker and manifests.

## Required checks before any file move

1. Search the whole repository for the old path and basename.
2. Inspect static HTML, script tags, stylesheet links, `ROUTES`, dynamic script creation, CSS `url(...)`, service-worker code, Docker COPY, package scripts, test globs, and docs.
3. Update every consumer in the same commit.
4. Run build, lint, typecheck, repo checks, relevant unit/integration/E2E tests, and Docker build if the moved path is part of the image.
5. Verify all routes, language/theme combinations, offline shell behavior, and static media URLs.
6. Compare the old and new file inventories; no source file may disappear unintentionally.

## Not yet verified

- Complete set of dynamic asset paths constructed at runtime.
- All CSS `url(...)` references.
- All Markdown links and external consumers of root file URLs.
- Full service-worker cache coverage for every nested asset.
- All deployment provider assumptions outside the root Dockerfile and Compose files.

These checks must be completed before phase 3 moves browser files.
