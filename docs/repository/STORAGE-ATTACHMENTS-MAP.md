# Storage, media and attachment dependency map

## Scope and evidence limits

This is a source-inspection map for the Phase 4 repository revision. It documents media storage, resumable uploads, AI attachments, import/cleanup paths and the boundaries that must be preserved during any future reorganization. No uploads, deletions, imports, migrations, storage-provider calls, database mutations or deploys were run for this pass.

## Storage layers

| Layer | Code / data | Purpose | Durability boundary |
|---|---|---|---|
| Local media working directory | `STORAGE_DIR`, `server/services/media.js`, `LocalStorage` | ffmpeg input/output and local-mode media | Ephemeral unless the host attaches persistent disk |
| DB blob store | `server/lib/storage.js`, migration `013_blobs` | Durable media bytes in PostgreSQL BYTEA / SQLite BLOB | Follows the database's persistence and backup policy |
| S3-compatible store | `server/lib/storage.js` | Object PUT/GET/DELETE with SigV4 | Depends on bucket lifecycle, versioning, backup and provider policy |
| Chunk staging | `server/lib/chunked-upload.js`, `STORAGE_DIR/tmp/uploads` | Temporary manifest and numbered `.part` files | Local disk only; DB session row does not persist chunk bytes |
| AI attachment objects | `server/ai-core/attachments.js`, keys under `aif/` | Stored image/PDF bytes referenced by `ai_attachments.storage_key` | Same configured storage adapter |
| AI extracted text | `ai_attachments.extracted` | Extracted document text | Stored in the application database; source document bytes may not be retained for DOCX/XLSX/text |

## Main media upload flow

1. `POST /api/media` enters `upload()`, checks the per-user upload rate limit, then calls the shared `ingest()` path.
2. `ingest()` checks file signatures (not just filename extension), enforces kind limits, sanitizes images, and creates a media ID/key.
3. Bytes are written through the configured storage adapter before the `media` metadata row is inserted.
4. Audio/video work is queued; generated HLS, MP4, poster, preview, captions and storyboard outputs are written to local working storage and copied to DB storage by the persistence path.
5. `/media/<key>` serves public media; chat blobs use a separate authenticated endpoint and are not served through the public media route.

Important boundaries:
- Keep the storage adapter, media metadata table, chat blob authorization and public media URL handling separate.
- Preserve the ffmpeg local working copy even when the durable copy is DB or S3.
- A media storage change must account for generated outputs, not only original uploads.
- Media cleanup currently uses an explicit admin dry-run/report then confirmation flow; do not bypass it.

## Resumable upload flow

- Routes: `POST /api/media/uploads`, `PUT /api/media/uploads/:id/chunk`, `GET /api/media/uploads/:id`, and `POST /api/media/uploads/:id/complete`.
- The registry is in `upload_sessions` (migration 072): owner, filename, MIME, kind, declared size, chunk geometry, received indexes, status, media ID and expiry.
- The bytes and manifest remain under `<STORAGE_DIR>/tmp/uploads/<id>/`; they are not stored in the `blobs` table.
- The default TTL is 24 hours since the last received chunk; the service sweeps on boot and every 30 minutes.
- A successful complete assembles bytes and calls the same `ingest()` path as a normal upload.

Durability caveat: on a host whose deploy/restart wipes `STORAGE_DIR`, in-progress chunks are lost even if the database and `upload_sessions` row survive. The service then treats the missing chunk files as a missing session. A persistent database-backed media driver does not change this temporary-chunk boundary.

## AI attachment flow

- `server/ai-core/files.js` validates content signatures, extension agreement, image dimensions, document structure, archive expansion limits, text encoding and file sizes.
- Images and PDFs are stored through the configured storage adapter under `aif/`; DOCX/XLSX/plain text are extracted and represented by database text without retaining their original bytes.
- `ai_attachments` metadata is owner-scoped. Image preview requires the owner; bytes are read only when the member sends the attachment to a compatible provider/model.
- Unsent rows are swept after 24 hours when that member next uploads. Sent attachments are retained with the message/conversation and removed through the conversation/user cleanup paths.
- The provider handoff path builds image/PDF payloads only after permission, ownership, model capability and per-message limits are checked.

## Import, backup and cleanup

- `server/scripts/import-media.js` imports a directory or tar archive, maps regular files to keys, skips existing keys, verifies inserted size and SHA-256, and does not delete source files.
- `server/services/media.js` admin storage report enumerates disk and DB blob keys; orphan candidates are based primarily on `md_...` media IDs and references in text/JSON columns.
- The AI attachment lifecycle has its own row-based sweep and delete paths. Its `aif/` object namespace is not included in the current media orphan report (REPO-016).
- DB blobs and AI attachment objects are only as recoverable as the database/object-store backup policy. The local working directory is not an off-site backup.

## Findings and follow-up

- REPO-016: AI attachment bytes can be left orphaned if storage succeeds but the metadata INSERT fails; the current row sweep/report cannot discover the unreferenced `aif/` key.
- REPO-017: resumable chunk bytes are local temporary files even though session metadata is in the DB; an ephemeral-disk deploy loses in-progress uploads.
- POT-003: the DB blob total-cap check is separate from the write and can race under concurrent writes; stress verification is pending.
- REPO-013: the separate nightly `pg_dump | openssl` pipeline can mask a dump failure; see the central findings register.
- No application files were moved or rewritten. Findings are documented only; no repair is applied here.

## Safe future organization rules

1. Do not merge `server/lib/storage.js` with `server/services/media.js`: one is a storage adapter, the other is media-domain orchestration.
2. Keep resumable upload staging distinct from durable completed-media storage.
3. Keep AI attachment validation/extraction separate from storage-provider mechanics and provider request formatting.
4. Before moving files, trace routes, service registration, tests, Docker COPY rules, build paths and migration references.
5. Before changing storage topology, verify database/object-store backups and restore procedures, not just successful upload/download tests.
