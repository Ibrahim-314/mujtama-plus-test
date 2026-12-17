# Test suite and verification entry-point map

**Scope:** static inventory of tracked test paths and package scripts on the repository-organization branch. No tests were executed in this mapping pass.

## 1. Test inventory

| Path | Tracked files | Role |
|---|---:|---|
| `server/test/` | 188 | Server/API/domain test files and test helpers |
| `tests/e2e/` | 209 | Browser and end-to-end flows |
| `tests/unit/` | 40 | Isolated client/shared logic tests |
| `tests/visual/` | 5 | Visual baseline images |
| **Total** | **442** | Includes helpers and image baselines, not just executable test files |

## 2. Root package scripts — canonical project entry points

- `npm test` runs `test:api` then `test:unit`.
- `npm run test:api` invokes Node's test runner over `server/test/*.test.js`, sequentially.
- `npm run test:unit` invokes Node's test runner over `tests/unit/*.test.js`.
- `npm run test:e2e` invokes Node's test runner over `tests/e2e/*.test.js`, sequentially.
- `npm run build` runs `tools/build.mjs`.
- `npm run lint` runs ESLint across the repository.
- `npm run typecheck` runs the configured TypeScript project.
- `npm run format:check` checks only `tools/**/*.mjs`, `tests/**/*.js`, and `server/lib/**/*.js`.
- `npm run budget` runs bundle-budget and design-lint checks.

For repository-wide verification, use the root package scripts as the source of truth unless a documented task explicitly targets a narrower suite.

## 3. Server package script distinction

The nested `server/package.json` currently defines `test` as `node --test test/api.test.js`, which runs only that single API test file. The root `test:api` script instead globs `server/test/*.test.js`. These commands are not equivalent.

This distinction is recorded as REPO-003 in the findings register. It may be intentional for a narrow server-package smoke test, but the script name `test` can mislead contributors into assuming it runs the full server suite. Until clarified, use root `npm run test:api` for the full server test glob.

## 4. E2E harness and path contracts

- `tests/e2e/harness.js` owns build freshness checks, creates a temporary SQLite-backed server, points the web root at `dist`, and launches Playwright/Chromium.
- The harness uses repository-root-relative paths; source moves must update the harness and any individual tests that read source files directly.
- Some E2E tests assert public URLs and/or inspect source files on disk. See `FRONTEND-DEPENDENCY-MAP.md` for examples and the E2E build freshness finding REPO-001.
- E2E execution depends on the browser/runtime prerequisites documented by the package and CI workflow; the presence of test files does not prove they pass.

## 5. Coverage gaps and cautions

- `format:check` does not currently include the root-level frontend JS/CSS files or `server/services/**/*.js`; this is a scope limitation, not necessarily a formatting defect.
- The nested server `test` script is narrower than the root server test glob.
- The test inventory includes helper files and visual assets; counts must not be reported as counts of runnable tests.
- No test/build/lint/typecheck command was run as part of this static map.

## 6. Safe future improvements (not performed)

1. Decide and document whether `server/package.json`'s `test` is intentionally a smoke test or should mirror the full server suite.
2. Consider expanding `format:check` in stages after establishing the current formatting baseline; do not mass-format source as part of repository organization.
3. Ensure CI invokes root canonical scripts and reports each suite separately.
4. Add focused harness tests for source freshness and path assumptions before moving source directories.
5. Keep visual baselines versioned and review image diffs when UI changes; do not delete baselines based only on age.

## 7. Verification limits

This is a static map only. It does not claim that any suite passes, that coverage is complete, or that every test is currently maintained. Runtime verification must be performed on a stable local/CI environment after the CI workflow is available from the default branch.


## 8. CI workflow status and branch scope

- The proposed workflow at .github/workflows/quality.yml currently exists on the Phase 2 branch used by PR #62; it is not present on main or on the Phase 4 branch used by PR #64.
- PR #62 targets the Phase 1 branch. PR #63 also targets Phase 1, while PR #64 is stacked on Phase 3. Therefore the Phase 4 documentation branch does not contain the Phase 2 workflow; do not assume that this PR has CI coverage.
- The latest observed push run for the Phase 2 head commit (run 50091354880) is marked failed but returned no jobs. The associated pull_request event has no workflow run. The earlier temporary diagnostic run also returned no jobs. No lint/test/build/E2E step has therefore been demonstrated as executed by this workflow.
- The workflow file's existence on a feature branch, or its enabled state in the Actions API, is not evidence that its jobs ran successfully.
- Required next verification: resolve why GitHub is creating zero jobs; then trigger a valid run and confirm both quality and e2e jobs, their step results, and artifacts/logs. Do not mark CI as operational until that evidence exists.


## 9. Refreshed inventory and build-freshness evidence

On the Phase 4 branch tree, the current inventory is 209 files under tests/e2e/, 40 under tests/unit/, and 5 under tests/visual/ (254 entries total, including harness/helper files and visual assets; these are not 254 runnable test cases). The current JS/MJS source counts are 208 E2E files and 40 unit files.

A targeted static comparison confirmed that tools/build.mjs recursively copies nabd/engine/ and assets/explore/ into dist, while tests/e2e/harness.js ensureBuild() does not include either tree in its recursive freshness scan. This is recorded as REPO-012 in FINDINGS-REGISTER.md. REPO-001 is the same underlying build-freshness gap; the new finding gives it a dedicated test-harness location and verification recipe. No fix or runtime reproduction was performed.
