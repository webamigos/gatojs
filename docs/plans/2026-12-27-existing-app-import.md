# Import of an existing app and related features: plan

Spec: [2026-12-27-existing-app-import.md](../specs/2026-12-27-existing-app-import.md). Base: main at `ad88c1ffa` (GatoJS 0.147.1). Task mode: strict. Status: accepted.

Integration branch: none. Each task is one pull request to `main` and useful alone.

## The plan in short

- **Storage first.** The arguments of `listObjects` are the only change here that would be breaking after 1.0.
- **An import is a script, not a screen.** Dry run by default, repeatable, and the operator types the name of the database.
- **People go through the gate of ADR-104.** A blocked person arrives banned, without a password and without a membership. No superadmin can come from a file.
- **Data runs under the rules of an organization job**, so the planned `importStatusHistory` works without changes. No mail, no jobs, no webhooks.
- **`core.record-changed`** compares the `updatedAt` that the form was loaded with.
- **`defineDataScope` is last and may be dropped.** A forgotten query fails a test. It is not refused at run time.
- 7 tasks, about 18 working days of one person.

## Tasks

Days are working days of one person, tests and review included. **S**: senior. **J**: junior with a senior review.

| Task | What                                           | Depends on                            | Who | Days   | Before 1.0                                        |
| ---- | ---------------------------------------------- | ------------------------------------- | --- | ------ | ------------------------------------------------- |
| T1   | Storage: files under a path                    | none                                  | J   | 2      | **must**, breaking later                          |
| T2   | `core.record-changed`                          | none                                  | J   | 2      | should: forms written earlier are changed by hand |
| T3   | Import core: runner, ids, target, side effects | none                                  | S   | 3      | in scope, can slip                                |
| T4   | Import of people                               | T3                                    | S   | 3      | in scope, can slip                                |
| T5   | Save a file from server code                   | T1, T3                                | S   | 3      | in scope, can slip                                |
| T6   | Proof with the fixture, and the guide          | T3, T4, T5, T11 of the approvals plan | J   | 2      | in scope, can slip                                |
| T7   | `defineDataScope`                              | none                                  | S   | 3      | may be dropped first                              |
|      | **All**                                        |                                       |     | **18** |                                                   |

"Can slip" means that the change only adds things, so nothing breaks when it comes after 1.0. The owner accepted all of it for 1.0.

| Wave | Tasks      | Notes                                                                                       |
| ---- | ---------- | ------------------------------------------------------------------------------------------- |
| 1    | T1, T2, T3 | In parallel. They share no file                                                             |
| 2    | T4, T5     | In parallel: scripts and users, and uploads                                                 |
| 3    | T6         | Waits for `importStatusHistory`. Without it, T6 ships with the history left out and says so |
| 4    | T7         | After the archive filter is on main, so the two are tested together                         |

With two people it takes about 10 to 11 working days, if the approvals branch is ready in time.

**Conflicts with other branches.** The archive plan and the approvals plan also change the fixture `requests-module`, `src/shared/lib/commands/core-error-codes.ts` and `src/app/messages/`. T2 and T6 are rebased onto whichever is merged first. T2 and the archive plan both need `core.record-not-found`: the second one to merge deletes its copy. T2 does not touch the templates of `gato new`, because the archive plan changes them now.

## Process per task

The `gato-task` skill in strict mode:

1. `test-writer` writes the tests from "Behaviors" and "Seams", and shows the red run.
2. The orchestrator writes `implement` to `.gato/phase`. The implementer does not touch the tests.
3. `test-reviewer` runs `npm run test:mutation:task -- <files>` and `npm run test:mutation:gate`, once at the end.
4. `npm run verify`, `npm run test:integration` with `INTEGRATION_DATABASE_URL` of an own container, `gato-code-review`. T3, T4, T5 and T7 also need `gato-security-review`.

New files with a rule of access or of accounts go on the `critical` list of `mutation-gate.json`. A person approves that.

## Example data

Organizations `A` (slug `acme`) and `B` (slug `beta`). ANNA is an owner of `A`, MAREK a member of `A`, CELINA an owner of `B`. Source name `old-app`. Emails end with `@example.com`.

## Messages and locale

Nothing depends on the language except the texts. The import scripts print English, like the other scripts.

| Key                                                           | pl                                                               | en                                                            |
| ------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------- |
| `core.errors.record-changed`                                  | Ktoś zapisał ten rekord wcześniej. Twoje zmiany nie są zapisane. | Somebody saved this record first. Your changes are not saved. |
| `core.errors.record-not-found` (shared with the archive plan) | Nie znaleziono rekordu                                           | The record was not found                                      |
| `common.record-changed.reload`                                | Wczytaj aktualną wersję                                          | Load the current version                                      |
| `uploads.errors.exists`                                       | Ten plik jest już zapisany                                       | This file is already saved                                    |
| `uploads.errors.resize-unavailable`                           | Tu nie można zmniejszyć obrazu                                   | An image cannot be resized here                               |

The names follow the catalogs at the time of the task.

## T1. Storage: files under a path

**Branch:** `feat/storage-record-files` · Depends on: none · Status: todo · J, 2 days · D10

**Versions:** `storage` minor, with `BREAKING CHANGE:` in the pull request (allowed before 1.0), `uploads` patch with `requires` for the new `storage`. Core and `gatoFormat` do not change.

Seams:

- `src/features/storage/contracts/storage.types.ts`: `list(prefix, options?: { cursor?: string })`, `listPrefixes` the same, `StoredObjectInfo.size: number`.
- `src/features/storage/services/scoped-storage.ts`, `api.ts`: `listObjects(scope, namespace, { under?, cursor? })`, `deleteObjectsUnder(scope, namespace, path): Promise<number>`.
- `src/features/storage/services/storage-key.ts`: the check of a path, shared with keys.
- `src/features/storage/services/s3-storage.ts`, `local-storage.ts`, `src/features/storage/testing/in-memory-storage.ts`.
- Callers: `src/features/uploads/services/jobs/delete-orphaned-uploads.ts`, `dispatch-orphan-cleanup.ts` and the storage recorder in their tests.
- The pages `modules/storage` in the public documentation. `EXTENSION_POINTS.md` needs no change, because it shows no signatures of storage.

Signatures:

```ts
// contracts/storage.types.ts
interface StoredObjectInfo { key: string; lastModified: Date; size: number }
interface ObjectStorage {
  list(prefix: string, options?: { cursor?: string }): Promise<ObjectPage>;
  listPrefixes(prefix: string, options?: { cursor?: string }): Promise<PrefixPage>;
}

// api.ts, and the same on createScopedStorage(provider)
listObjects(scope: StorageScope, namespace: string, options?: { under?: string; cursor?: string }): Promise<ObjectPage>
deleteObjectsUnder(scope: StorageScope, namespace: string, path: string): Promise<number>
```

A refused path throws the `InvalidStorageKeyError` of `storage-errors.ts` before any call to the provider. `local-storage.ts` has another class with the same name, which does not count.

Decisions made while the tests were written:

- **Page size.** Local disk and S3 keep their constant page of 1000. Pages of 2 are tested on memory and on a fake S3 server, and 1001 files on local disk and on the storage container.
- **S3 without `Size`.** The SDK allows an entry without it. It is listed with `size: 0`.
- **Keys written by another tool.** A folder marker (`rec1/`) or a name with a space breaks the rules of a key. `listObjects` returns it as before. `deleteObjectsUnder` checks that the key starts with the scoped prefix and deletes it with `provider.delete`, not with the scoped `deleteObject`, which would refuse it and block the path.
- **A directory that disappears** before `readdir` (`ENOENT`) counts as empty, in `list` and in `listPrefixes`. Every other error of `readdir` is thrown.
- **Branch.** The name is `feat/storage-record-files`.

### Behaviors

Files of `A` in the namespace `reports`: `rec1/a.pdf` (3 bytes), `rec1/b/c.pdf` (5 bytes), `rec10/d.pdf`, `e.pdf`. `B` has `rec1/z.pdf`. Each line holds for S3, local disk and memory.

1. `listObjects(A, "reports", { under: "rec1" })` → `rec1/a.pdf` with `size: 3` and `rec1/b/c.pdf` with `size: 5`. Not `rec10/d.pdf`, and nothing of `B`.
2. `listObjects(A, "reports")` → all four files of `A`.
3. `under: "rec1/b"` → only `rec1/b/c.pdf`. `under: "nothing"` → `[]`.
4. `under: ""`, `"../rec1"`, `"/rec1"`, `"rec1/"`, `"rec1//b"` → `InvalidStorageKeyError`.
5. With pages of 2 and 5 files under `rec1`, following `cursor` with the same `under` gives 5 different keys, and the last page has no `cursor`.
6. `deleteObjectsUnder(A, "reports", "rec1")` → `2`. After it `rec10/d.pdf`, `e.pdf` and the file of `B` exist. The second call → `0`.
7. `deleteObjectsUnder` with 5 files and pages of 2 → `5`, and nothing is left.
8. `deleteObjectsUnder(A, "reports", "")` → `InvalidStorageKeyError`, all files stay.
9. The third deletion of 5 fails → the error is thrown. The next call deletes the rest.
10. Local disk: a file disappears between the listing and `stat` → the others are returned, no error. Another `stat` error, such as `EACCES` → thrown.
11. The cleanup job of uploads deletes the same files as before the change.

### Mutations to kill

- The trailing `/` of the prefix is removed (`rec10` appears).
- The prefix is made without the organization.
- The check of an empty path in `deleteObjectsUnder` is removed.
- The loop ends after the first page. The cursor is used while deleting, so files are skipped.
- `ENOENT` is widened to every error.

### Integration tests

S3 against the storage container of the existing suite, local disk in a temporary directory, both with the organizations `A` and `B`.

**Gates:** `npm run verify`, `npm run test:integration`, `npm run test:mutation:task`, `npm run test:mutation:gate`.

## T2. `core.record-changed`

**Branch:** `feat/record-changed` · Depends on: none · Status: todo · J, 2 days · D12, D13

**Versions:** core minor. The CLI bundle is built again only if the fixture is part of it.

Seams:

- `src/shared/lib/commands/record-version.ts`: `recordVersionSchema`, `recordVersion(updatedAt: Date): string`, `unchangedSince(version: string)`, `recordChangedOrNotFound(count: () => Promise<number>)`, which returns a failure.
- `src/shared/lib/commands/core-error-codes.ts`: `core.record-changed`, `core.record-not-found`, with texts in `src/app/messages/{en,pl}.json`.
- `src/shared/components/record-changed-notice.tsx`: `RecordChangedNotice({ code, onReload })`, which shows nothing for another code.
- Fixture `packages/gato-cli/src/__tests__/fixtures/requests-module/`: a command and a form that edit the title.
- Public documentation: `guides/code-patterns`, a section "Two people edit one record".

### Behaviors

A request of `A` with `updatedAt` `2026-03-01T10:00:00.123Z`.

1. `recordVersion(new Date("2026-03-01T10:00:00.123Z"))` → `"2026-03-01T10:00:00.123Z"`.
2. `unchangedSince("2026-03-01T10:00:00.123Z")` → `{ updatedAt: { gte: 2026-03-01T10:00:00.123Z, lt: 2026-03-01T10:00:00.124Z } }`.
3. The row was written by SQL with `10:00:00.123456` → a save with version `…123Z` succeeds.
4. `recordVersionSchema` refuses `""`, `"2026-03-01"`, `"yesterday"`, `null` and a missing value.
5. ANNA and MAREK load the request. ANNA saves the title `First`. MAREK saves `Second` → `core.record-changed`, the title is `First`.
6. Both commands run at the same time → one success, one `core.record-changed`.
7. The request is deleted before MAREK saves → `core.record-not-found`.
8. CELINA of `B` saves the request of `A` with the right version → `core.record-not-found`, the row has not changed.
9. The status changes between loading and saving → `core.record-changed`.
10. The form after a refusal: the notice is shown with `role="alert"`, the field still contains `Second`, and there is no button to save anyway. "Load the current version" → the field contains `First`, the notice disappears. Then a save succeeds.
11. Starting a save removes the notice, so a second refusal shows a new alert. The current version cannot be loaded while a save runs. While it loads, the title is read-only and "Save" is busy. Afterwards the focus is on the title, but not after an ordinary save. A refusal with `core.record-changed` shows no error toast.
12. A successful save emits `requests.updated` once, in the transaction. A refused save emits nothing.

### Mutations to kill

- `lt` becomes `lte`, one millisecond becomes zero, `gte` becomes `gt`.
- `unchangedSince` is left out of the condition.
- The condition on the organization is removed from the second look (behavior 8 would answer `core.record-changed` and so confirm that the record exists).
- `count === 0` becomes `count !== 1` with the codes swapped.

### Integration tests

Behaviors 3 and 5 to 9 on Postgres, with `A` and `B`. A browser test in `e2e/gato/requests.spec.ts`: two contexts edit one request. Screenshots of the notice.

**Gates:** as T1, and the CI job of assembled fixtures.

## T3. Import core

**Branch:** `feat/import-core` · Depends on: none · Status: todo · S, 3 days · D5 to D8

**Versions:** core minor. No migration, no variable, no new `gatoFormat`.

Seams:

- `src/shared/lib/import/`: `define-import.ts` (`defineImport`, `defineImportStep`), `run-import.ts` (`runImport(definition, { organizationId, actorUserId, rows, users, dryRun })` → a report), `import-id.ts` (`importId`), `import-scope.ts` (`runInImportScope`, `currentImport()`), `import-side-effect-error.ts`, `import-target.ts` (`databaseTarget(url)`, `assertImportTarget(url, target)`).
- `src/shared/lib/events/emit-event.ts`, `src/shared/lib/jobs/enqueue-job.ts`, `src/shared/lib/mail/send-email.ts`, `src/shared/lib/audit.ts`: one check of the import scope in each.
- `scripts/lib/import-cli.ts`: reads `--organization`, `--actor`, `--target`, `--apply`, `--users`, prints the report.
- `src/__tests__/architecture/import-steps-write-through-tx.test.ts`, with its helper in `scripts/lib/architecture/`.
- `EXTENSION_POINTS.md`; an ADR (next free number): "An import is a script under the rules of an organization job, and it has no side effects".

The scope store is on `globalThis`, like the job scope. The four functions behave exactly as before outside an import. The transaction of phase 2 needs a long timeout, because the default of Prisma is 5 seconds. The runner sets it, and one setting `timeoutMs` of `runImport` changes it.

**Fixed by the tests** (the plan left these open):

- `importId`: SHA-1 of the RFC 9562 URL namespace and the text `JSON.stringify([source, organizationId ?? null, type, id])`. `organizationId` is optional, for people. `ctx.id` uses the `key` of the import as the source.
- `rows` is an object: the name of a step → its rows. `users` is an object: old id → user id. `dryRun` is `true` when it is left out.
- The report: `{ dryRun, created, skipped, problems: [{ step, row, field }], failure: { step, row, sourceId, error } | null, eventsDropped, auditDropped, unknownAuthors }`. Rows count from 1. `sourceId` is the `id` of the row, or `null` without one. `error` is only the name of the error, with the code of a Prisma known request error, because messages of Prisma and of steps quote values.
- A refusal throws `ImportRefusedError` with `reason`: `target-missing`, `target-mismatch`, `port-missing`, `unknown-organization`, `actor-not-allowed`, `unknown-step`. An error in a row does not throw: it is in `failure`.
- `trackAudit` in a real run collects the entry in the import scope, and the runner writes it after the commit. An entry in `runInImportScope` without the runner (T4) is written at the latest when the scope ends.
- `databaseTarget` reads the parameters `host` and `port` too, because the PostgreSQL driver connects there and not to the host before the `?`.
- `scripts/lib/import-cli.ts` exports `importCommand(argv, { definition, readRows, log, error })` → the exit code. It reads the address from `clientDatabaseUrl` of `src/shared/lib/prisma.ts`. It checks the target before it calls `readRows`.
- `scripts/lib/architecture/import-steps.ts` exports `findImportStepViolations(root)`. Test files may use the client.
- `EXTENSION_POINTS.md` is generated and has no section for library functions, so the import is described in the skill `gato-extend` and in the ADR instead.
- `npm run test:mutation:task` runs unit tests only, and most tests of `run-import.ts` need Postgres. So `src/shared/lib/import/run-import.ts` goes into `mutate` of `stryker.integration.config.json`.

### Behaviors

1. `importId({ source: "old-app", type: "request", id: "17", organizationId: A })` twice → the same UUID of version 5. For `B`, for the type `invoice` and for the source `other` → three other ids. `importId` with the type `ab` and the id `c` differs from the type `a` and the id `bc`. The test holds one literal, made with another UUID tool.
2. A run without `apply`, 3 good rows → report `created: 3, skipped: 0`, exit code 0, and the tables are empty.
3. The same with `apply` → 3 rows. A second run → `created: 0, skipped: 3`, and `updatedAt` of the rows has not changed.
4. Rows 2 and 5 break the schema → both are reported with step, row number and field, not with the value. Nothing is written, also with `apply`. Exit code 1.
5. A database error in row 2 of 3 with `apply` → row 1 stays, the report names the step and the source id of row 2, exit code 1. After a correction the next run → `created: 2, skipped: 1`.
6. `--apply` without `--target` → refused, nothing is read from the source. `--target localhost:5432/other` with a connection to `app_test` → refused, and the message names both without a user and a password.
7. `databaseTarget` for a connection with a user, a password and `?schema=public` on `db.example.com`, port 5432, database `app` → `db.example.com:5432/app`. Without a port → `5432`.
8. A step calls `sendEmail`, `enqueueJob` or `ctx.job.enqueue` → `ImportSideEffectError`, the row is rolled back. Nothing is in the outbox or the queue.
9. A step calls `emitEvent` twice → no subscriber runs, no delivery of a webhook exists, the report has `eventsDropped: 2`.
10. `trackAudit` with `apply` → an entry with channel `SYSTEM`, written after the transaction of its row commits and before the next row, in the order of the calls. When the row fails, its entries are dropped and the entries of earlier rows stay. An entry that cannot be written does not stop the import. In a dry run → no entry, `auditDropped: 1`.
11. A step for `A` writes a row of `B`, writes a User row or runs raw SQL → refused by the tenant guard.
12. `--actor` is a member of `A` without an administrator role, a banned person, or an owner of `B` → refused. An unknown organization → refused. A role of the project based on `admin` may import, one based on `member` or no longer declared may not. A superadmin without a membership → refused.
13. `ctx.userId("17")` with the map → the id. For an old id that is not in the map → `null`, and the report has `unknownAuthors: 1`.
14. A step file imports `@/shared/lib/prisma`, also under another name → the architecture test names the file.
15. A wrong `--target` without `--apply` → refused as in 6. The right one → a dry run.
16. Rows under a name that no step has → `ImportRefusedError` with the name, before any row is checked or written, also in a dry run.
17. `PGPORT` is set and the address has no port → `--apply` is refused, and the message asks for a port in `DATABASE_URL`, because the driver would use `PGPORT`.

### Mutations to kill

- The rollback of phase 2 is removed. `dryRun` gets the default `false`.
- The comparison of the target is always true, or compares only the database name.
- The check of the import scope is removed from each of the four functions.
- The organization, the source or the separator is left out of `importId`.
- The organization scope or the job scope is not entered.
- "skipped" is counted as "created".
- An audit entry is written at once, or is kept for a row that failed, or waits until the end of the run.
- The base of a project role is ignored. A superadmin is let in without a membership.
- `--target` is checked only with `--apply`. The check of the step names or of `PGPORT` is removed.

### Integration tests

Behaviors 2 to 5 and 8 to 12 on Postgres, with `A` and `B`: after an import into `A` the number of rows of `B` in every table is the same as before.

**Gates:** as T1, and `gato-security-review`. `import-target.ts`, `import-scope.ts` and `run-import.ts` go on the `critical` list.

## T4. Import of people

**Branch:** `feat/import-users` · Depends on: T3 · Status: todo · S, 3 days · D1 to D4

**Versions:** core minor. A new script `admin:import-users` in `package.json`, also for generated projects.

Seams:

- `scripts/admin-import-users.ts`, `scripts/lib/admin-import-users.ts`: the file format (strict Zod), the plan for each row, the writing.
- `auth.api.createUser` with `role: "user"`, no password and `data: { id, emailVerified, createdAt }`, for a blocked person also `banned: true` and `banReason: "Imported as blocked"`.
- The credential account: `providerId: "credential"`, `accountId` equal to the user id, `password` equal to the hash.
- `src/shared/lib/auth/role-assignment.ts`, `role-catalog.ts`: declared roles.
- `src/shared/lib/auth/user-sessions.ts`: ends sessions.
- Audit: one entry `user.imported` per person, with the role and the status in `newData`, without the hash and the email. It is written right after the person is complete. A person blocked by a later file gets `user.suspended`, as in the app.
- `addMemberships` (`--add-memberships`) and the report field `notMembers`: emails of imported people who are not members of this organization.
- More report fields: `createdBlocked`, `finishedEmails`, `blockedEmails`, and the row numbers `hashesIgnored` and `otherEmails`. `created` counts only active people. `blocked` counts people who existed before.
- Public documentation: `guides/` page "Move an existing app", section "People".

**Do this first:** a test with a literal hash made once by better-auth 1.7.31 for the password `Correct-Horse-1`. The imported person signs in with it. If it fails, stop and go back to D3.

### Behaviors

1. ANNA with the literal hash, `active`, `owner`, `--allow-owners`, `--apply` → she signs in with `Correct-Horse-1`. A wrong password is refused. `createdAt` is `2024-03-01T08:00:00.000Z`.
2. MAREK without a hash → no credential account. Sign-in with a password is refused. After "Forgot password" and a new password he signs in.
3. A person with `status: "blocked"` and a valid hash → `banned: true`, `banExpires: null`, no credential account, no membership. The old password, the reset of a password, a magic link and a social account do not create a session.
4. With `AUTH_PUBLIC_SIGNUP=true`, sign-up with the email of a blocked person → no new account.
5. A row without `status` → a problem. The same for `emailVerified` and `role`. `status: "deleted"` → a problem that lists `active` and `blocked`. Only `passwordHash` and `createdAt` may be left out; without `createdAt` the account gets the time of the import. An empty `users` list → a problem of the file (row 0).
6. A row with `globalRole: "superadmin"` or `isAdmin: true` → a problem, unknown key. After any run every created person has the global role `user`.
7. `role: "superadmin"` → a problem, not a declared role. `role: "owner"` without `--allow-owners` → a problem, also for a blocked person. With it → the dry run prints the email of each active owner.
8. A hash that starts with `$2b$`, a salt of 31 characters, and uppercase hex → a problem of that row. The output does not contain the hash.
9. One good and one bad row → nobody is created, both with and without `--apply`.
10. `Anna@Example.com` and `anna@example.com` in one file → a problem that names both rows.
11. An account with the same email that exists and was not imported → a problem. The account keeps its password, role and memberships.
12. A second run of the same file → everybody skipped. A person who changed the password in between signs in with the **new** one.
13. The process stops after the user row and before the membership → the next run changes nothing for the person, lists the email in `notMembers` and ends with 0. With `--add-memberships` it finishes the person: the hash (see 24), the membership and the audit entry. There is one user row.
14. In the second file MAREK is `blocked` → banned, his sessions are gone. In a third file he is `active` again → he stays banned, the report says so.
15. The same file and source for `B` → the people are listed in `notMembers`. With `--add-memberships` → one account, two memberships.
16. Passwords are switched off in the project and a row has a hash → a problem.
17. Any run → no mail in the outbox. Creating people causes no event. Blocking an account that exists delivers `users.banned` once, outside the import scope: connected AI apps end, and there is one `user.suspended` in the organization and one in the account log. One audit entry per created or finished person, written before the next person is created.
18. `--map users.json` with `--apply` → `{ "17": "<user id>" }`, including blocked people, with file rights `600`. In a dry run no file is written. A path that cannot be written → exit code 1 before anybody is created. A map file that exists stays as it was when the file has problems.
19. MAREK was removed from `A` in the app → the same file does not bring him back without `--add-memberships`. A `blocked` person is never in `notMembers`.
20. MAREK is also a member of `B` and the file for `A` blocks him → a problem when the actor is an owner. An active global admin or superadmin may do it.
21. A `blocked` row for a person suspended with an end date, future or past → blocked without an end date, sessions gone, counted in `blocked`, one `user.suspended`. Suspended without an end date → skipped. An `active` row: a suspension that still runs stays as it is and is reported; one that has ended does not count.
22. A `blocked` row of the actor or of a global administrator → a problem.
23. The account with the id has another email than the row → a problem when the run would add or block it, also when the email changes between the check and the write. When nothing would be written → only the row number in `otherEmails`, a warning and exit code 0.
24. The hash of an existing account is written only without an account row of any provider and without a membership in any organization. Otherwise the person is added without it, and the row number is in `hashesIgnored`.
25. SIGINT or SIGTERM while person 2 of 3 is written → that person is complete with the audit entry, person 3 does not exist, the output says `2 of 3` and that the same command continues, exit code 1, no draft of the map file.
26. 2,000 new blocked people → `createdBlocked: 2000`. The dry run and the real run print the emails of the people who are finished and of those who are blocked.
27. A `source` or `sourceId` of spaces → a problem.
28. An audit entry that cannot be written → the people are saved, the run says so, exit code 1.
29. With `--apply`, one line after every 500 people, such as `500 of 1001`.

### Mutations to kill

- `banned: true` is removed. The password or the membership is also written for a blocked person.
- `.strict()` is removed. The role `user` is taken from the row.
- The hash is written although the account has a row of any provider or a membership.
- An existing account with the same email is treated as imported.
- `active` in a later file unbans.
- The check of all rows before the first write is removed.
- The condition for `--allow-owners` is turned around.
- Lowercasing is left out of the comparison of emails.
- An imported person without a membership is added without `--add-memberships`.
- The check of memberships in other organizations is removed, or an owner passes it.
- The end date of a suspension is kept with a `blocked` row.
- The check that the actor does not block themselves is removed.
- The audit entries wait until the end of the run.
- The check of the `--map` path comes after the first write.
- The comparison of the email with the account is removed, in the check of the file or in the transaction.
- The event of a suspension is not delivered, is delivered inside the import scope, or is also sent for a new blocked person.
- A stop signal ends the process before the audit entry.
- An audit entry that failed does not change the exit code.

### Integration tests

All of the above on Postgres, with `A` and `B`. The tests of `src/shared/lib/auth/__tests__` for the gate stay unchanged and green: this task adds no exempt path.

**Gates:** as T3. `scripts/lib/admin-import-users.ts` goes on the `critical` list.

## T5. Save a file from server code

**Branch:** `feat/uploads-server-api` · Depends on: T1, T3 · Status: todo · S, 3 days · D11

**Versions:** `uploads` minor, `requiresCore` set to the core of T3. No migration.

Seams:

- `src/features/uploads/api.ts`: `saveUpload`, `openUpload`, `deleteUpload`, described in the skill `gato-extend`. `EXTENSION_POINTS.md` is generated and has no section for library functions.
- `src/features/uploads/services/store-upload.ts`: moved out of `commands/create-upload.ts`, without Next. The command keeps the session, service mode, the second check of access and the HTTP answers.
- `src/features/uploads/services/prepare-upload-body.ts`: loads `sharp` only for `resizeImage`. When it cannot be loaded → `uploads.resize-unavailable`.
- `currentImport()` from T3 for the dry run.
- Public documentation: `modules/uploads`, "From server code", "From a job", "With an API key".

### Behaviors

The purpose `document` allows PDF up to 1 MB, for the organization.

1. `saveUpload` in a command as ANNA → `ok: true`, a row with `uploadedById` ANNA, the file, one event `uploads.created` and one audit entry after `afterCommit()`.
2. In a job that ANNA started → author ANNA. In a scheduled job → author `null`. With an API key of `A` → author `null`, and the audit entry has the key.
3. A stream with its length → the same result as bytes. A stream shorter than its length → `ok: false`, no row, no file.
4. 1 MB and one byte → `ok: false` with the code for size. A text file named `a.pdf` → the code for type. An unknown purpose → its code. Nothing is stored.
5. `tx` is given and rolled back → no row, no event, no audit entry. The file is there, and the cleanup job deletes it after 24 hours, not after 23.
6. Storage fails → `ok: false`, no row.
7. `openUpload` and `deleteUpload` with the context of `B` for a file of `A` → not found, the file stays.
8. `deleteUpload` → the row and then the file are gone. With a rolled-back `tx` → both stay.
9. The same `id` twice → `uploads.exists`, the first file has not changed.
10. A purpose with `resizeImage` in the built worker → `uploads.resize-unavailable`. A purpose without it in the built worker → saved.
11. In a dry run of an import → the row is visible inside the transaction, there is no file and no audit entry, and after the run there is no row.
12. The browser upload: all existing tests of `create-upload` and of the two routes stay green without a change.

### Mutations to kill

- The organization is taken from the input and not from the context.
- The check of size or type is skipped for server code.
- The condition on the organization is removed from `openUpload` and `deleteUpload`.
- The file is deleted before the commit.
- The import check is removed, so a dry run stores files.

### Integration tests

Behaviors 1 to 9 and 11 on Postgres with memory storage and with `A` and `B`. Behavior 10 in the existing suite of the worker bundle.

**Gates:** as T3.

## T6. Proof with the fixture, and the guide

**Branch:** `feat/import-proof` · Depends on: T3, T4, T5, T11 of the approvals plan · Status: todo · J, 2 days · D5, D9

**Versions:** none for core if nothing had to be corrected. The CLI bundle is built again if it contains the fixture.

Seams:

- `packages/gato-cli/src/__tests__/fixtures/requests-module/`: `src/features/requests/import/requests-import.ts` and `scripts/import-requests.ts`, with a small JSON file of invented data.
- The CI job of assembled fixtures runs the import twice.
- A test compares the code in the guide with the file of the fixture, in the way the documentation already does it.
- Public documentation: `guides/` page "Move an existing app". A line in the skill `gato-extend`. `AGENTS.md` does not grow.

The guide, in this order: what to move and what to leave; prove one account; people; the map of ids; records and dates; numbers; history; files; the old change log in an own table; a rehearsal on a copy; the day of the move (old app read-only, last export, import, checks by count and by sample); the way back (the old app is untouched, so restore the backup of the new database); what an import never does.

The part about files also says: when another process writes a file again during `deleteObjectsUnder`, the call can throw, because the storage still lists a deleted file. Calling it again works.

### Behaviors

1. The assembled project: import of 2 people and 3 requests, one by a blocked person, one by a person who is not in the file. The first run with `--apply` → `created: 3`. The second → `skipped: 3`.
2. The request from 2024 → `createdAt` `2024-03-01T08:00:00.000Z`, the author ANNA. The request of the unknown person → `createdById: null`, and the history shows the old name as text.
3. The history of an imported request has the original dates and the mark of an import. The time in the current status is counted from the date of the last old change, not from the day of the import.
4. The last old number in 2026 is 41 → the next new request of 2026 gets 42. `B` starts at 1.
5. The same file for `B` → 3 other requests. `A` still has 3.
6. A row with `updatedAt` before `createdAt` → a problem of the example's own schema.
7. After the run: 0 mails, 0 jobs, 0 deliveries of webhooks.

### Mutations to kill

The fixture is not in the mutation run. The tests must fail by hand for: `startWorkflow` in place of `importStatusHistory`, `raiseSequence` removed, `createdAt` left out. The author writes the three red runs in the pull request.

**Gates:** `npm run verify`, assembled fixtures, a person who did not write the guide follows it on an empty project.

## T7. `defineDataScope`

**Branch:** `feat/data-scope` · Depends on: none, better after the archive filter is on main · Status: todo · S, 3 days · D14 to D16

**Versions:** core minor, `uploads` patch. Marked `experimental` in `EXTENSION_POINTS.md`. No registry, no `gatoFormat`.

Seams:

- `src/shared/lib/auth/data-scope.ts`: `defineDataScope`, `where`, `every`, `assertVisible`.
- `src/__tests__/architecture/scoped-models-use-their-scope.test.ts` and its helper in `scripts/lib/architecture/`, on the TypeScript syntax tree like `user-writes.ts`.
- `src/features/uploads/services/queries/list-uploads-query.ts`: the condition written by hand becomes the first scope.
- An ADR (next free number): "Who sees a record is a condition in the query, and a test finds the query that forgot it".
- Public documentation: `concepts/organizations`, a section "Who sees which record", with the table and the limits of D15 and the approvers of D16.

### Behaviors

`requestScope` as in the spec. In `A`, ANNA (owner, has `requests.view-all`) made request 1, MAREK (member, does not have it) made request 2. CELINA of `B` made request 3.

1. The list for MAREK → `[2]`, for ANNA → `[1, 2]`, for CELINA → `[3]`.
2. MAREK searches with `{ OR: [{ title: "x" }, { number: "1" }] }` → `[]`. He cannot reach request 1 through a filter. With a scope whose `own` has its own `OR` → both conditions hold.
3. MAREK filters by `createdById: ANNA` → `[]`.
4. The count for MAREK → `1`.
5. `assertVisible` as MAREK for 1 → `core.record-not-found`, for 2 → passes. For 3 as ANNA → `core.record-not-found`.
6. Service mode in `A`, and a global administrator → `[1, 2]`.
7. A context of an API key or of a scheduled job in `where` → an error at once, not all records. `every("nightly report")` → no condition. `every("")` → an error.
8. An unknown permission in `everyRecord` → an error when the definition loads.
9. An MCP tool that uses the list as MAREK → `[2]`.
10. An archived request of MAREK → not in the list. With `archivedAt: { not: null }` in the filters → in it. An archived request of ANNA → never visible to MAREK. (Only after the archive filter is on main.)
11. The architecture test, on example sources: `prisma.request.findMany` without the scope → reported with file and function. With `requestScope.where` → passes. With `requestScope.every("…")` → passes. An include of requests from another model → reported. `defineWorkflow` of the model without `assertVisible` in the command → reported. A model without a scope → never reported.
12. The list of uploads: every existing test stays green without a change.

### Mutations to kill

- `can` is turned around, or its result is ignored.
- `AND` becomes a spread or `OR`.
- A context without a person gets an empty condition.
- `assertVisible` leaves out the organization or the condition `own`.
- The architecture test stops after the first function, or ignores includes.

### Integration tests

Behaviors 1 to 7, 9 and 10 on Postgres, with `A` and `B`.

**Gates:** as T3. `data-scope.ts` goes on the `critical` list.

**When to drop it:** if it is not started when everything else for 1.0 is done, it moves after 1.0. Nothing else depends on it. The replacement is a section in the guide with the condition written by hand, as `list-uploads-query.ts` does today.

## Release

T1 is released alone and first. T2 to T5 each make a normal release. T6 announces the import in the changelog and links the guide. No task needs a release of `create-gato-app` before it, except that generated projects get the script `admin:import-users` with the core of T4.

## Risks

| Risk                                                     | What we do                                                               |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| A copied hash does not sign a person in                  | It is the first test of T4, before any other code                        |
| better-auth changes its hash or stops accepting an id    | The tests with the literal hash and the id fail during the upgrade       |
| The approvals branch is late                             | T6 waits, or ships without the history and says so. T1 to T5 do not wait |
| A dry run holds locks for a long time on a live database | The guide: rehearse on a copy, and import before people use the new app  |
| The static test of T7 gives a false feeling of safety    | The documentation starts with what it does not see                       |

## Known limits

- Only the default scrypt hash of better-auth. Others need a password reset.
- One organization per run.
- A database error ends the second phase of a dry run, so the next error shows up only in the next run.
- An import does not update a record that it made before. To take over changes, delete the records and import again before the new app is in use.
- A file saved in a transaction that is rolled back stays up to a day.
- `defineDataScope` does not protect a direct link to an upload, or the audit log.

## Questions for the owner

1. `defineDataScope` in 1.0 with a static test, or after 1.0? **Recommendation:** in 1.0 as `experimental`, last, and dropped first.
2. May the old change log stay outside the audit log? **Recommendation:** yes, in a table of the project.
3. May a file create owners with `--allow-owners`? **Recommendation:** yes.
