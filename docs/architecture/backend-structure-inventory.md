# Backend Structure Inventory — Phase 2

## Status and scope

Phase 2 begins with a read-only inventory of the current backend layout. This document records observable repository structure and runtime contracts; it does not authorize or perform runtime-file moves, code rewrites, database changes, hosting changes, or behavior changes.

- Repository: `Ibrahim-314/mujtama-plus-test`
- Base branch: `main`
- Base commit: `92a72d90c6764f3eaaaab3029f79c01cacd51931`
- Working branch: `chore/backend-structure-phase2`
- Inventory source: GitHub repository tree at the base commit.

## Current backend layout

The backend is rooted at `server/` and currently contains these areas:

| Path | Files | Directories | Observed role |
|---|---:|---:|---|
| `server/server.js` | 1 | — | Main HTTP/server entry point |
| `server/worker.js` | 1 | — | Worker entry point |
| `server/services/` | 116 | 0 | Domain and application services |
| `server/lib/` | 69 | 0 | Shared server libraries and infrastructure helpers |
| `server/repos/` | 2 | 0 | Repository/data-access modules |
| `server/migrations/` | 111 | 0 | Ordered database migration files |
| `server/test/` | 196 | 1 | Backend tests and fixtures |
| `server/scripts/` | 8 | 0 | Migration, seed, maintenance and verification scripts |
| `server/config/` | 1 | 0 | Runtime defaults/configuration |
| `server/ai-core/` | 20 | 1 | AI subsystem and adapters |
| `server/models/` | 0 | 1 | Model assets/subdirectories |
| `server/ui/` | 1 | 0 | Server-served operational UI assets |

The root package starts the server with `node server/server.js`. The nested `server/package.json` starts `node server.js` relative to the server directory and exposes migration/test scripts. Both package manifests are part of the current runtime contract and must not be relocated in this phase.

## Confirmed structural observations

1. The backend already has distinct service, library, repository, migration, test, script, configuration and AI-core areas. The next work should clarify boundaries and ownership rather than invent a replacement architecture.
2. The services directory is a large flat collection of domain modules. File names suggest several domains have multiple generations or adjacent modules (for example market, MJT, explore, AI and community). Similar names alone do not prove duplication or safe consolidation.
3. The repositories directory currently contains only a small number of modules compared with the service layer. This is an inventory observation, not proof that data access is improperly implemented; imports and SQL usage must be traced before any conclusion.
4. Database migrations are maintained under `server/migrations/` and form a numbered sequence. Preserve their order and identity. Do not rename, squash, duplicate, or relocate migration files during backend organization.
5. Backend tests are colocated under `server/test/`, while root-level unit and E2E tests are discovered by root package scripts. Test placement and glob patterns are therefore path-sensitive.
6. `server/ai-core/` already forms a distinct subsystem and contains adapters plus core modules. Treat it as an existing boundary; do not split it without tracing its public exports and consumers.
7. Root and nested package manifests have different working-directory assumptions. Any future script or directory change must verify both invocation contexts.

## Runtime-sensitive contracts to trace before moving anything

- Root `package.json` start/test/build scripts and nested `server/package.json` scripts.
- Server entry point imports, route registration and service initialization order.
- Worker entry point imports and startup behavior.
- Relative `require()` paths, dynamic module loading, registries and filesystem path construction.
- Database initialization, migration discovery/order and seed script paths.
- Test discovery patterns, fixtures, stubs and helper imports.
- Docker build context, COPY paths, WORKDIR and startup command.
- Render/Railway build and start expectations, without changing provider settings.
- Any path-based UI/static asset serving from the server.

## Phase 2 execution gates

Before a runtime file can be moved or consolidated, the proposed change must include:

1. A complete inbound-reference search for the exact path and basename.
2. A traced dependency map covering static and dynamic imports, runtime filesystem access, scripts, tests and container configuration.
3. A minimal move batch with no business-logic changes.
4. A before/after file inventory and an explicit old-path to new-path map.
5. Relevant backend tests plus repository checks, build and lint.
6. Evidence that server startup, health endpoint, worker startup where applicable, migrations discovery and route registration remain unchanged.
7. A rollback path.

## Not established by this inventory

This inventory does not establish that any service is duplicated, unused, unsafe, or defective. It does not measure runtime performance, production database correctness, horizontal scalability, or deployment reliability. Those require separate code-path analysis and reproducible tests.

## Next investigation batch

The next batch should map backend entry-point wiring and service ownership without moving files:

- Extract the import/require graph from `server/server.js` and `server/worker.js`.
- Identify route registration groups and the services each route imports.
- Identify direct database access outside repository modules.
- Identify dynamic loading and filesystem path dependencies.
- Compare service exports and imports to find candidates for clearer ownership (not automatic deletion or consolidation).

No runtime source files are changed by this phase-start inventory.
