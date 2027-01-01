# ADR-44: Uploads: a file store, upload purposes, `public`/`organization` visibility with `Cache-Control`, and the object is reverted on a failed record write

**Status:** Accepted
**Date:** 2026-10-29 (`no-store` for organization files 2026-10-30)
**Decided by:** Jakub (plan 3 spec, §7, "Settled": purposes, type validation by content, the record, roles, service mode, download with `Cache-Control` depending on visibility, MinIO locally; 2026-10-30: `private, no-store` for organization files, commit `2e557c3`); the author of the plan 3 spec ("My decisions": reverting the object, deleting the record despite a store error, no exception to `getOrgContext()`); fixes from the review of PR #8 (commits `0b5c91d`, `19d18d6`, `2e557c3`)

## Context

Projects need thumbnails, images in editors and attachments. A private organization file must not leak to another organization or stay in the browser's memory after sign-out, and a user's file must not run a script from the app's domain.

## Decision

- Files live in a store chosen by `STORAGE_PROVIDER` ([ADR-49](49-uploads-storage-provider-is-local-or-s3-and-defaults-to-local.md)): by default a directory on the server disk (`local`), with `s3` an S3-compatible store (locally MinIO from the Compose profile `s3` in `docker/uploads.compose.yml`, in production a Railway Bucket or R2). Until 2026-11-04 (`uploads` `0.1.0`) S3 was the only store.
- An upload purpose is declared by a module in `uploadPurposes` ([ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md)): allowed types, a size limit, visibility and an optional image resize. GatoJS ships the purpose `editor-image` (JPEG, PNG, WebP, up to 5 MB, `public`, width up to 1200 px).
- `POST /api/uploads` (`src/app/api/uploads/route.ts`) first requires a `Content-Length` header (else 411) no larger than the largest purpose limit plus 64 KB of form overhead (else 413). The route checks the session and organization after the `Content-Length` check and before reading the body. A specific purpose's limit is checked after the file is read. The file type is determined from the content (`file-type`), not from `file.type`, and the extension from the type. In service mode the route requires a confirmation like a command ([ADR-22](22-service-mode-confirms-in-a-dialog-and-again-in-the-command.md)). The object key: `orgs/<organizationId>/<purpose>/<uuid>.<extension>`.
- When writing the `Upload` record to the database fails, the object is deleted from the store (a cleanup error only in the log). Deleting a file deletes the record even when the object cannot be removed from the store.
- `GET /api/uploads/<id>`: a `public` file with no sign-in and `Cache-Control: public, max-age=31536000, immutable`; an `organization` file only when the active organization from `getOrgContext()` is the file's organization, with `Cache-Control: private, no-store`, and otherwise 404 without revealing the file exists. A file response has `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`.

## Rejected alternatives

- File type from the browser's `file.type` or the extension from the name (an anti-goal, plan 3 spec, §2).
- Access checked by object path instead of by record (plan 3 spec, §7).
- An exception to `getOrgContext()` for a member of several organizations with another active organization (plan 3 spec, §7: a file needed more widely gets a `public` purpose).
- Caching organization files (the browser would give a file back after sign-out; commit `2e557c3`).

## Consequences

- A `public` file is available to anyone who knows the address and stays in the cache of browsers and intermediaries for up to a year. Private data is not uploaded to a `public` purpose.
- A member of several organizations sees an `organization` file only after switching to its organization.
- `wa remove uploads` and deleting a record with a store error leave objects in the store (files in the `STORAGE_LOCAL_PATH` directory or objects in the bucket); cleaning orphaned objects was to come with the `worker` module.
- SVG, HTML and XML cannot be an upload purpose ([ADR-39](39-modules-plug-in-through-declarations-and-core-entry-points.md)).

## Enforcement

- A code guard: the routes `src/app/api/uploads/route.ts` and `src/app/api/uploads/[id]/route.ts` with the services in `src/features/uploads/services/`.
- `src/features/uploads/services/__tests__/read-upload.test.ts` and `read-upload.integration.test.ts`, `validate-upload.test.ts`, `uploads-isolation.integration.test.ts`, `src/features/uploads/services/commands/__tests__/create-upload.test.ts` (it deletes the object with the same key and returns 500 when the record write fails), `upload-commands.test.ts`, `storage.integration.test.ts` on a real MinIO (the `integration` job in `.github/workflows/ci.yml` with the steps from [ADR-45](45-the-wa-ci-integration-region-and-the-ci-steps-manifest-field.md)).
- Mutation gate: `src/features/uploads/services/` on the `critical` list ([ADR-26](26-mutation-testing-and-a-gate-for-critical-files.md)).

## Sources

- [Plan 3 spec](../specs/2026-10-28-wa-kit-plan-3-modules-design.md) §2 and §7; [plan 3](../plans/2026-10-29-wa-kit-plan-3-modules.md), "Review Focus" items 1 and 2; commits `c6c26c4`, `2199cea`, `19d18d6`, `0b5c91d`, `2e557c3`.

## Amendment (key layout and orphan cleanup, 2026-12-09)

Recorded in [ADR-91](91-object-storage-is-its-own-module-and-uploads-is-the-organization-file-feature-built-on-it.md). The key `orgs/<organizationId>/<purpose>/<uuid>.<ext>` is built by `storage` (`storageKey(scope, namespace, path)`), byte-identical to before. The orphan cleanup lists only `orgs/<id>/<purpose>/` for purposes declared by modules, never the whole organization prefix, so it cannot delete another module's objects.

## Amendment (files that only the server gives out, 2026-12-31)

A third visibility, `server` (`UploadVisibility.SERVER`), for files with their own rule of access: issued documents, results, payslips. `GET /api/uploads/<id>` answers 404 for everybody, both upload routes refuse the purpose as unknown, and the list, `uploads.delete` and the MCP tools do not see such a file. Code on the server reaches it with `saveUpload`, `openUpload` and `deleteUpload`, and the feature gives it out through its own route after its own check.

- The value is saved with the file. A file stays closed when its purpose disappears or its module is off; a purpose changed to `server` later does not close the files saved before.
- Not chosen: a function `canRead(context, upload)` in the purpose. Manifests are plain data, and the route would have to know every module.
- Tests: `server-only-files.integration.test.ts`, `server-only-files.test.ts`, `server-only-purposes.test.ts`, `list-server-only-files.integration.test.ts` in `src/features/uploads/`, and `src/app/api/uploads/raw/__tests__/server-only-purpose.test.ts`.
