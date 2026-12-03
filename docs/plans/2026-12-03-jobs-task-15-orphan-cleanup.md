# Jobs Task 15: `ObjectStorage.list` and orphan cleanup (`uploads` module)

Source: `docs/plans/2026-11-28-jobs-module.md` (Task 15) and `docs/specs/2026-11-28-jobs-module.md` §10.2.
Task mode: strict. Branch `feat/uploads-orphan-cleanup`. Version: `uploads` minor (0.7.1 → 0.8.0).

## Design

### Storage (`src/features/uploads/contracts/storage.types.ts`, `local-storage.ts`, `s3-storage.ts`, `storage.ts`)

`ObjectStorage` gains two methods:

```ts
export interface StoredObjectInfo { key: string; lastModified: Date }
export interface ObjectPage { items: StoredObjectInfo[]; cursor?: string }
export interface PrefixPage { prefixes: string[]; cursor?: string }

list(prefix: string, cursor?: string): Promise<ObjectPage>;
listPrefixes(prefix: string, cursor?: string): Promise<PrefixPage>;
```

- `list` returns every object whose key starts with `prefix` (recursively), at most 1 000 per page, sorted by key;
  `cursor` is absent on the last page.
- `listPrefixes` returns the direct child "directories" of `prefix` as full prefixes ending in `/`
  (`listPrefixes("orgs/")` → `["orgs/abc/", "orgs/def/"]`), at most 1 000 per page, sorted.
- S3: `ListObjectsV2` (`Prefix`, `ContinuationToken`, `MaxKeys: 1000`; `listPrefixes` adds `Delimiter: "/"` and returns
  `CommonPrefixes`). `lastModified` from `LastModified`.
- Local: directory walk under `STORAGE_LOCAL_PATH`; `lastModified` = file `mtime`; the cursor is the last returned key
  (next page = keys greater than it). The prefix is checked like a key: `..` segments, an absolute path or `\0` throw
  `InvalidStorageKeyError`; the resolved directory must be inside the root (`path-inside.ts`). A missing directory
  returns an empty page. Symlinks are not followed out of the root.
- `storage.ts` exports `listObjects(prefix, cursor?)` and `listObjectPrefixes(prefix, cursor?)` next to `putObject` etc.

### Jobs (`src/features/uploads/jobs.ts`, `src/features/uploads/services/jobs/`)

Same shape as `src/features/audit-logs/jobs.ts`.

```ts
const orphanSettings = z.object({
  graceHours: z.number().int().min(1).max(8760),
  maxObjectsPerRun: z.number().int().min(1),
  maxOrganizationsPerRun: z.number().int().min(1),
  purgeDeletedOrganizations: z.boolean(),
});
```

- `uploads.orphans` (scope `organization`, payload `{ graceHours, maxObjectsPerRun }`, attempts 3,
  globalConcurrency 1) → `deleteOrphanedUploads(payload, ctx)` in `services/jobs/delete-orphaned-uploads.ts`.
- `uploads.orphans-dispatch` (scope `system`, payload `orphanSettings`, attempts 3, globalConcurrency 1) →
  `dispatchOrphanCleanup(payload, ctx)` in `services/jobs/dispatch-orphan-cleanup.ts`.
- Schedule `uploads.orphans-daily`: job `uploads.orphans-dispatch`, cron `30 3 * * *`, `enabledByDefault: true`,
  settings `orphanSettings`, defaults `{ graceHours: 24, maxObjectsPerRun: 10000, maxOrganizationsPerRun: 20,
  purgeDeletedOrganizations: true }`.

`deleteOrphanedUploads`:
1. Needs `ctx.organizationId` (throws otherwise, like `pruneAuditLogs`).
2. Cutoff = `ctx.enqueuedAt − graceHours h`. An object is a candidate when `lastModified < cutoff` (strictly older).
3. Lists `orgs/<organizationId>/` (trailing slash: `orgs/abc` never matches `orgs/abcd/...`) page by page; for each
   page, finds the `Upload` rows with `organizationId` = ctx org and `key in <candidate keys>`; candidates without a row
   are planned deletions.
4. Collects all planned deletions first. If their count `> maxObjectsPerRun` → deletes nothing, `logger.error` with
   `{ organizationId, planned, limit }`, throws `JobFailure(…, { retryable: false })`. Exactly `maxObjectsPerRun` → runs.
5. Otherwise deletes each planned key; `logger.info` with the count when > 0.

`dispatchOrphanCleanup`:
1. Enqueues `uploads.orphans` `{ graceHours, maxObjectsPerRun }` for every organization (ordered by `createdAt`,
   `ctx.signal.throwIfAborted()` between), like `dispatchAuditLogPruning`.
2. If `purgeDeletedOrganizations` is false → stop.
3. Lists all prefixes under `orgs/` (`listPrefixes`, all pages), extracts the id, keeps only ids matching
   `^[a-z0-9]{20,32}$`.
4. If the `Organization` table is empty → purges nothing.
5. Reads which of those ids exist **after** listing (`organization.findMany({ where: { id: { in: ids } } })`), so an
   organization created during the run is never purged. Absent ids are the prefixes to purge.
6. If their count `> maxOrganizationsPerRun` → deletes nothing, `logger.error` with `{ planned, limit }`, throws
   `JobFailure(…, { retryable: false })`. Exactly the limit → runs.
7. For each prefix: lists all objects (`list`, all pages) and deletes each. `logger.info` with the counts.

Out of scope: rows whose object is missing; rows nothing references.

`src/features/uploads/services/jobs/` is proposed as critical in `mutation-gate.json` (Patryk adds entries).

## Behaviors

Storage (`list`, `listPrefixes`), local provider (unit, temp dir) and S3 provider (integration on MinIO):

- put `orgs/a/x/1.txt`, `orgs/a/y/2.txt`, `orgs/b/3.txt`; `list("orgs/a/")` → keys `["orgs/a/x/1.txt",
  "orgs/a/y/2.txt"]`, each `lastModified` a `Date`; no cursor.
- `list("orgs/missing/")` → `{ items: [] }`.
- 1 001 objects under one prefix (local unit test) → first page 1 000 items with a cursor, second page 1 item without.
- `listPrefixes("orgs/")` with objects under `orgs/a/…` and `orgs/b/…` → `["orgs/a/", "orgs/b/"]`.
- local: `list("../")`, `list("orgs/../../")`, `list("/etc/")`, `listPrefixes("../")` → throw `InvalidStorageKeyError`;
  a symlink inside the root that points outside it is not listed through.
- local: `lastModified` equals the file's mtime (set with `utimes` to `2026-01-01T00:00:00Z`).

`deleteOrphanedUploads` (unit with an in-memory storage fake and mocked Prisma calls only as I/O, plus integration on
Postgres + local storage):

- `enqueuedAt` `2026-06-02T12:00:00Z`, grace 24 h: object last modified `2026-06-01T11:00:00Z` (25 h) without a row →
  deleted; `2026-06-01T13:00:00Z` (23 h) → kept; `2026-06-01T12:00:00Z` (exactly 24 h) → kept; 25 h old with an
  `Upload` row → kept.
- 25 h old object whose key has an `Upload` row in **another** organization → deleted (the row check filters by the
  job's organization).
- `maxObjectsPerRun: 2`, 3 orphans → nothing deleted, throws a non-retryable `JobFailure`, `logger.error` called with
  `planned: 3, limit: 2`; 2 orphans → both deleted.
- isolation (integration): orgs A and B each have an orphan and a kept object; the job for A deletes only A's orphan;
  B's objects all remain; storage `list` is never called with a prefix other than `orgs/<A>/`.
- no organization in the context → throws.

`dispatchOrphanCleanup`:

- three organizations → three `uploads.orphans` jobs enqueued with `{ graceHours, maxObjectsPerRun }` from the payload
  (literal values, e.g. 48 and 500).
- prefixes `orgs/<existing id>/`, `orgs/<deleted id>/` (both 25 chars `[a-z0-9]`), `orgs/not-an-id/`,
  `orgs/ABCDEFGHIJKLMNOPQRSTUVWXY/` → only the deleted id's objects are removed; `not-an-id` and the upper-case one stay.
- ids of 19 and 33 characters are ignored; 20 and 32 are considered.
- `purgeDeletedOrganizations: false` → the deleted organization's objects stay (jobs are still enqueued).
- empty `Organization` table → nothing purged.
- `maxOrganizationsPerRun: 2` with 3 deleted prefixes → nothing deleted, non-retryable `JobFailure`, `logger.error`
  with `planned: 3, limit: 2`; with 2 → both purged.
- an organization created after the prefixes were listed is not purged (existence read after listing; unit test:
  the existence query is called after `listPrefixes`).

Registration:

- `jobs.ts` declares `uploads.orphans` (organization), `uploads.orphans-dispatch` (system) and schedule
  `uploads.orphans-daily` with cron `30 3 * * *`, `enabledByDefault: true` and the default settings literal above.
- the schedule's settings reject `graceHours: 0` and a missing `purgeDeletedOrganizations`.

## Mutations to kill

- grace comparison inverted or `<` → `<=`;
- breaker `>` at the wrong boundary (`>=`), for both objects and organizations;
- `Upload` existence check removed, or not filtered by `organizationId`;
- trailing `/` dropped from the organization prefix;
- `path-inside` / `..` check skipped in local `list`/`listPrefixes`;
- empty-`Organization` guard removed;
- `purgeDeletedOrganizations` ignored;
- id regex loosened (length bounds, upper case).
