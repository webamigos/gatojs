# ADR-91: Object storage is its own module, and `uploads` is the organization file feature built on it

**Status:** Proposed
**Date:** 2026-12-09
**Decided by:** an agent with Patryk Omiotek (spec accepted 2026-12-05, owner decisions of 2026-12-08; ADR number fixed by the owner)

## Context

The object store (providers `local` and `s3`, the nine `STORAGE_*` and `S3_*` variables) lived inside `uploads`, a feature with a table, purposes, validation and a UI. A module that only needs to keep files (exports, reports, avatars) had to install `uploads`, or write its own provider. The provider also took raw key strings, so nothing refused a key that pointed into another organization, and the `uploads` orphan job listed the whole `orgs/<id>/` prefix and so deleted objects written by any other module.

## Decision

- **D1. A module `storage`** (`gato/modules/storage.json`, `src/features/storage/`), stability `experimental`, no Prisma, routes, UI, events or commands.
- **D2. `uploads` requires `storage`**; `storage` requires nothing and never imports `uploads`. Other modules that use it list `storage` in their `requires`.
- **D3. Ownership.** `storage` owns the providers, the env schema, the provider cache, the key rules, `downloadHeaders` and the Compose and CI fragments (renamed from `uploads`). `uploads` keeps the `Upload` table, purposes, validation, the routes, the commands, the jobs and the UI.
- **D4. One importable surface:** `@/features/storage/api` (and `@/features/storage/testing` for tests). Everything else is internal.
- **D5. A scoped API.** Every object call carries a `StorageScope` (`organization` or `global`); `assertKeyInScope` throws `StorageScopeError` before the provider is called. Cross-scope access only through `withoutStorageScope(reason, fn)`.
- **D6. Key layout** `orgs/<organizationId>/<namespace>/<path>` and `global/<namespace>/<path>`, byte-identical to the keys `uploads` already wrote, so no data moves. A namespace matches `^[a-z][a-z0-9-]{0,62}$`; a module writes only under a namespace equal to its own module key.
- **D7. Server-side only, and authorization stays with the caller.** No route, no `"use server"`, no client import. A command that writes organization data follows the service-mode contract.
- **D8. The orphan job lists only declared purposes** (`orgs/<id>/<purpose>/`), not the whole organization prefix. An upload purpose key must be a valid namespace and must not equal an installed module key; an invalid purpose is logged and skipped at run time and fails the registry test in `npm run verify`.
- **D9. Shared `downloadHeaders`:** `nosniff`, a sandbox CSP, `attachment` and `private, no-store` by default.
- **D10. Env names, defaults and example values are unchanged** (volume `uploads`, `/app/volumes/uploads` stay), so a project's `.env` needs no edit.
- **D11. `gato update` installs modules newly required by installed modules** (amends ADR-47).
- **D12. Testing helper** `@/features/storage/testing` (in-memory provider, `useInMemoryStorage`), gated to `NODE_ENV=test`, and a storage-only fixture module for CI.
- **D13. One integration branch, one merge to `main`**, so no release carries the raw API or the CLI change alone (ADR-87).

## Amendment of 2026-12-25: streams, links and one route

D1 and D7 said that the module has no route, and streams were deferred. Both changed when large files were added.

- **Streams.** `putObjectStream` writes a `ReadableStream` with a known `contentLength`; an incomplete write leaves no object. `openObject` returns a stream and the length. Memory no longer grows with the size of the file.
- **Answers to a caller.** A route answers with `streamToCaller(stored, signal)`. An object of 1 MiB or less is read whole first, so a slow caller does not hold a connection to the storage. A larger one, or one of unknown length, streams, and its source is cancelled when the caller leaves or takes no byte for 60 seconds.
- **Connections.** `s3` has separate clients for stream reads, stream writes and short calls. The two stream clients have 500 connections each.
- **Links.** `createReadLink` and `createWriteLink` give a service access to one object for 15 minutes by default and 6 hours at most. They check the scope like every other call. A link cannot be revoked. A write link does not overwrite an existing object.
- **One route.** `src/app/api/storage/links/[token]/route.ts` serves the links of the `local` provider. The token holds the direction, the key, the expiry and, for a write, the type and the size limit; it is signed with a key derived from `BETTER_AUTH_SECRET`. With `s3` the bucket signs its own links, and the route answers `404`. There is still no `"use server"` and no client import.
- **Import surface.** `link-route.ts` is a second entry, only for that route. Every other file imports `@/features/storage/api`.
- **Limit of `s3`.** A link of `s3` does not enforce `maxBytes`, so the job that gave out the link checks `objectSize`.

## Rejected alternatives

- Keep storage inside `uploads` and expose it later: every consumer would still install a feature with a table and a UI.
- Raw key strings as the API: the isolation is real only if a mismatched key is refused.
- A compatibility shim at `@/features/uploads/services/storage`: it is not an extension point, and a raw-key shim would reopen the hole.
- Two releases (`storage` first as an unused copy, `requires` later): ships a duplicate API and a manual `gato add` step.
- `signedUrl` and streaming bodies (added later, see the amendment), a startup write check and a `storage` job that purges deleted organizations: deferred (see the follow-up list in the plan).

## Consequences

- A module that stores files imports `@/features/storage/api`, passes a scope with every call and writes under its own key as namespace.
- Objects under a purpose that no module declares any more are no longer collected by the orphan job.
- Projects whose modules declare a purpose key outside the namespace rule (for example `profile_image`) rename the key and migrate stored objects, `Upload.key` and `Upload.purpose` themselves.
- `gato update` can add a module the project did not list; ADR-47's "no `requires` on a module new in the same release" consequence is retired.

## Enforcement

`src/features/storage/__tests__/public-surface.project.test.ts` (one import surface, `link-route.ts` only for its route, no `"use server"`, no client import, `testing` only in tests); the scope and key tests next to `src/features/storage/services/`; the purpose registry test in `uploads`; the isolation and hazard integration tests; `packages/gato-cli` tests for `update` installing required modules; the CI assemble matrix combos `storage`, `uploads` and `all`. `src/features/storage/services/` is on the `critical` mutation list.

## Sources

- `docs/specs/2026-12-04-storage-module.md`, `docs/plans/2026-12-04-storage-module.md` (T1..T9).
- Amendment: `docs/specs/2026-12-24-apps-with-an-existing-backend.md` (D1 to D3), `docs/plans/2026-12-24-apps-with-an-existing-backend.md` (T1 to T3).
- [ADR-44](44-uploads-use-purposes-public-or-organization-visibility-with-cache-control-and-revert-the-object-on-a-failed-record-write.md), [ADR-47](47-update-moves-the-whole-project-to-one-kit-version-with-a-three-way-merge-and-conflicts-in-files.md), [ADR-49](49-uploads-storage-provider-is-local-or-s3-and-defaults-to-local.md), [ADR-87](87-a-plan-may-name-an-integration-branch-tasks-merge-into-it-without-a-version-bump-and-the-version-is-bumped-once-in-the-final-pull-request.md).
