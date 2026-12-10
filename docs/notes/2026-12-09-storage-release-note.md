# Release note: the `storage` module (squash body for `feat(storage)`, `feat(gato-cli)`, `refactor(uploads)`)

GatoJS releases are cut by semantic-release from the squash commits (ADR-54), so this text is the body of the squash merge of `feat/storage-module` and the source for the GitHub release.

## What changed

- New module `storage` (`0.1.0`, `experimental`): object storage with the providers `local` and `s3`, extracted from `uploads`. `uploads` now requires it.
- `gato update` installs modules newly required by installed modules (ADR-47 amended). Run `gato update <version>` as usual; `storage` is added in the same run.
- Env names, defaults and example values are unchanged. `.env` needs no change. The volume `uploads` and `/app/volumes/uploads` keep their names.
- The storage API takes a scope on every call: `import { organizationScope, storageKey, putObject, getObject, deleteObject, listObjects, downloadHeaders } from "@/features/storage/api"`. A key that disagrees with its scope throws `StorageScopeError`. Test helper: `@/features/storage/testing`.
- The `uploads` orphan job lists only declared purposes, so it no longer deletes other modules' objects.

## Moved paths

Update `mutation-gate.project.json` entries and imports that name these:

- `src/features/uploads/env.ts`, `contracts/storage.types.ts`, `services/{storage-env,local-storage,s3-storage,path-inside,content-disposition,storage}.ts` and their tests, moved to `src/features/storage/`.
- `docker/uploads.compose.yml`, `docker/uploads.selfhost.compose.yml` and `ci/uploads.integration-steps.yml`, renamed to `storage.*`.
- `@/features/uploads/services/storage` is gone (no shim); import `@/features/storage/api`.

## Upgrade warnings

- A moved file you edited locally ends in `gato update` as `needs decision`: resolve it by re-applying your change on the file at its new path.
- A module that declares an upload purpose key outside `^[a-z][a-z0-9-]{0,62}$` (for example `profile_image`) must rename the key in its own module, then run a project-owned data migration that renames the stored objects (`orgs/<id>/<old>/...` to `orgs/<id>/<new>/...`) and rewrites `Upload.key` and `Upload.purpose` to match. Until then: uploads with that purpose fail with the unknown-purpose 400 (other purposes keep working; the error is logged), downloads of existing files answer 404, the orphan job skips them, and `npm run verify` fails on the registry test.
