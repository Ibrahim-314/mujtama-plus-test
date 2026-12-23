# Repository Structure & Migration Plan

## Status

Phase 1 — inventory and safe structure baseline.
This document is a plan, not permission to move runtime files blindly. No application code, runtime paths, database schema, deployment settings, or user data are changed by this phase.

## Goals

- Make the repository understandable and maintainable.
- Separate browser application, server application, database assets, integrations, infrastructure, tests, and documentation.
- Keep the current application deployable while restructuring.
- Make a later move to a managed PostgreSQL database and a stronger hosting provider predictable.
- Preserve every existing feature and all public/runtime behavior.

## Current repository observations

- The repository has a large flat root containing browser JavaScript, CSS, HTML, build configuration, documentation, and deployment files.
- The browser entry point is currently `index.html`; it references assets by paths that are sensitive to file moves.
- The root `package.json`, lockfile, Docker files, Render/Railway-related configuration, and server package files are part of the current build/deploy contract.
- The backend already has separate service, repository, library, configuration, migration, and test areas. These should be preserved and clarified rather than rewritten.
- Some files are loaded dynamically or by service-worker/precache/build scripts. A filename search alone is not sufficient to prove a move is safe.

## Target logical layout

This is the intended destination layout. It is not a single bulk-move instruction.

```text
/
├── apps/
│   ├── web/                 # Browser application: entry point, UI modules, styles, assets
│   └── api/                 # Server application (only after runtime compatibility is proven)
├── packages/
│   └── shared/              # Shared contracts/utilities only where genuine reuse exists
├── database/
│   ├── migrations/          # Canonical migration ownership (avoid duplicate migration copies)
│   ├── schema/
│   ├── seeds/
│   └── scripts/
├── integrations/
│   ├── pi/
│   ├── ai/
│   └── external-services/
├── infrastructure/
│   ├── containers/
│   ├── hosting/
│   ├── storage/
│   └── observability/
├── tests/
│   ├── unit/
│   ├── integration/
│   ├── e2e/
│   ├── security/
│   └── fixtures/
├── tools/
├── docs/
│   ├── architecture/
│   ├── development/
│   ├── operations/
│   ├── security/
│   └── decisions/
├── index.html               # Keep at root until hosting/build contract is migrated
├── package.json             # Keep root scripts and lockfile stable during early phases
└── server/                  # Keep current server path until deployment contract is migrated
```

## Classification rules

1. Browser-only modules and styles belong to the web application area.
2. HTTP handlers, domain services, repositories, and server-only libraries belong to the API application.
3. SQL migrations have exactly one authoritative location; do not duplicate migration history.
4. Pi, AI providers, and other third-party adapters are isolated behind integration boundaries.
5. Environment examples contain placeholders only. Secrets and real environment values never enter Git.
6. Tests remain close to their existing runners until configuration and import paths are migrated safely.
7. Build/deploy manifests stay where the current platform expects them until the hosting migration is separately approved.
8. Do not move generated files, lockfiles, service-worker assets, or files referenced by runtime URL without tracing every consumer.

## Phased execution

### Phase 1 — inventory and baseline (current)
- Record the main branch SHA and the current top-level layout.
- Identify entry points, build scripts, static asset references, dynamic imports, service-worker/precache lists, Docker COPY instructions, server start commands, and test discovery patterns.
- Establish a file ownership map and a move dependency graph.
- No runtime file moves in this phase.

### Phase 2 — safe documentation and tooling grouping
- Group documentation by topic only after checking inbound links.
- Group standalone maintenance scripts only after checking package scripts and CI/test runner references.
- Preserve redirects or compatibility notes where paths are externally referenced.
- Run repository checks after each small batch.

### Phase 3 — browser application layout
- Move a small, coherent UI group at a time.
- Update HTML references, dynamic loaders, CSS URLs, service-worker precache rules, build manifests, tests, and documentation in the same change.
- Verify every page, language, theme, and supported viewport.
- Do not rename modules as part of a move unless necessary.

### Phase 4 — backend and database boundaries
- Keep server runtime entry points stable while gradually clarifying module ownership.
- Separate integration adapters from domain services without changing their contracts.
- Keep migration history authoritative and ordered.
- Add PostgreSQL compatibility checks and migration verification without connecting to production.

### Phase 5 — hosting portability
- Separate provider-specific deployment manifests from application configuration.
- Document required environment variables by purpose, without values.
- Document persistent database, object storage, queue/cache, backup, restore, health-check, and observability requirements.
- Do not provision or modify hosting resources as part of repository organization.

### Phase 6 — final verification
- Clean install from lockfiles.
- Build, lint, typecheck, repository checks, unit/integration/E2E tests.
- Verify Docker build and startup where available.
- Verify service-worker asset resolution and all static paths.
- Compare route inventory and feature inventory before/after.
- Confirm no unintended database, payment, Pi, MJT, permissions, or UI behavior changes.

## Mandatory safety gates for every move

A file may move only after all consumers are identified, including:
- static HTML references;
- JavaScript imports and dynamic imports;
- string-based loaders and registries;
- CSS `url(...)` references;
- service-worker and precache manifests;
- package scripts and test globs;
- Docker COPY/WORKDIR/ENTRYPOINT commands;
- host build/start commands;
- documentation links and operational scripts.

Each move batch must include the path map, changed references, checks run, and evidence that runtime behavior is unchanged.

## Out of scope

- Rewriting the app or changing its architecture wholesale.
- Changing business logic, UI design, API contracts, database schema, or data.
- Changing Pi payments, MJT economy, memberships, permissions, or authentication behavior.
- Changing Render settings, auto-deploy, production secrets, or provisioning infrastructure.
- Merging or deploying without the user's explicit approval and the established deployment agent.

## Current baseline

- Repository: `Ibrahim-314/mujtama-plus-test`
- Base branch: `main`
- Base commit at phase start: `8019d2cfb9cd0fd5d605963bc8729e30c63b0025`
- Working branch: `chore/repository-structure-phase1`
