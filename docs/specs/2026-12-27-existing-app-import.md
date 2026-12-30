# Import of an existing app and related features: spec

Date: 2026-12-27 · Status: accepted

Base: main at `ad88c1ffa` (GatoJS 0.147.1). Task mode: strict.

Source request: the owner, 2026-12-27. A company that already works in its own app moves that app onto GatoJS. Plan the small general features that such a move needs.

Related: [ADR-104](../adrs/104-every-user-creation-path-goes-through-one-gate.md), [ADR-108](../adrs/108-organization-roles-are-built-in-roles-plus-static-project-roles-built-on-a-base-and-one-rule-decides-who-may-assign-them.md), [ADR-118](../adrs/118-a-status-change-is-an-update-with-a-condition-on-the-old-status-made-by-one-engine-through-the-projects-own-command.md), [apps with an existing backend](2026-12-24-apps-with-an-existing-backend.md), [data, reports and MCP](../architecture/data-reports-mcp.md). Two plans that are **not merged**: "the archive plan" (`docs/plans/2026-12-27-archive.md` on `feat/archive`) and "the approvals plan" (`docs/plans/2026-12-27-workflow-approvals.md` on `feat/workflow-approvals`).

## Goals

- People of the old app sign in to the new one with the password they have. A person who lost access in the old app never gets it back through the move.
- Records, numbers, files and status history arrive with their original dates and authors, in a run that can be repeated and that changes nothing until the operator says so.
- Code without a browser (a command, a job, a route for an API key) can save a file.
- Two people who edit one record do not overwrite each other silently.
- The files of one record can be listed and deleted together.
- A project has one place that says who sees which record inside an organization.

## Non-goals

- An import screen in the app, CSV mapping by a user, or a wizard. An import here is code that a developer writes and an operator runs.
- Continuous synchronization between two running apps.
- Password hashes of other algorithms (bcrypt, argon2, PBKDF2). See D3.
- Sessions, second factors, passkeys, API keys and linked social accounts of the old app.
- Archive with a reason, approvals and the status history itself. They are in the two plans above.
- A public endpoint of GatoJS that takes files from an API key. See D11.

This changes one earlier non-goal: the spec of apps with an existing backend left the import of accounts and data to the application that moves (its D8). The mapping stays with the application. The dangerous parts (accounts, target database, side effects) move into GatoJS.

## Current state

Checked by reading the code at the base commit and, where it says so, the two branches. Nothing was run.

| #   | Claim                                                                                                                    | Status                                                                                                                                                               | Evidence                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Every way of creating a user passes one hook, and the admin path is the exempt one                                       | verified                                                                                                                                                             | `src/shared/lib/auth/user-create-hooks.ts`, `src/shared/lib/auth/signup-decision.ts`; an unknown path is refused with `SIGNUP_DISABLED`                                   |
| 2   | A script can create a user through that path without a session                                                           | verified                                                                                                                                                             | `scripts/lib/admin-create.ts` calls `auth.api.createUser` with `data: { emailVerified: true }`                                                                            |
| 3   | User rows may be written only by a short list of files, which includes `scripts/admin-*.ts` and `scripts/lib/admin-*.ts` | verified                                                                                                                                                             | `src/__tests__/architecture/only-owners-write-the-user-model.test.ts`                                                                                                     |
| 4   | GatoJS sets no hash of its own, so passwords use the better-auth default: scrypt, `salt:hex`                             | verified in the source of better-auth 1.7.31: 32 hex characters, a colon, 128 hex characters. That a copied hash signs a person in is proved by the first test of T4 | `src/shared/lib/auth/index.ts` has no `password.hash`                                                                                                                     |
| 5   | `createUser` without a password creates no credential account and sends no mail                                          | verified in the same source                                                                                                                                          | the first tests of T4 repeat it                                                                                                                                           |
| 6   | `createUser` accepts an id, but only a UUID of version 1 to 5. Another one is replaced silently                          | verified in the same source                                                                                                                                          | so a version 5 id works and a version 7 id does not                                                                                                                       |
| 7   | A banned user cannot start a session by any method                                                                       | verified                                                                                                                                                             | `session.create.before` in `src/shared/lib/auth/index.ts`, `src/shared/lib/auth/account-status.ts`                                                                        |
| 8   | Nobody can be given the role `owner` through the role decision                                                           | verified                                                                                                                                                             | `src/shared/lib/auth/role-assignment.ts`                                                                                                                                  |
| 9   | A job of an organization cannot touch another organization, User rows or raw SQL                                         | verified                                                                                                                                                             | `src/shared/lib/tenant-scope/organization-scope.ts` and its check                                                                                                         |
| 10  | `importStatusHistory` exists                                                                                             | wrong on main; planned as T11 of the approvals plan                                                                                                                  | it works only in a job scope, takes an `OrganizationJobContext`, once per record, and leaves mail, events and hooks out                                                   |
| 11  | A counter can be raised to the last old number                                                                           | verified                                                                                                                                                             | `raiseSequence` in `src/features/numbering/services/raise-sequence.ts`                                                                                                    |
| 12  | The audit log can hold entries with an old date                                                                          | wrong                                                                                                                                                                | `trackAudit` (`src/shared/lib/audit.ts`) takes no date. A pruning job, off by default, deletes by `createdAt` (`src/features/audit-logs/jobs.ts`)                         |
| 13  | An upload can be saved only from a request with a session                                                                | verified                                                                                                                                                             | `src/features/uploads/services/commands/create-upload.ts` reads the session through `api-org-context.ts`; the module has no `api.ts`                                      |
| 14  | Image resizing works in the worker                                                                                       | wrong                                                                                                                                                                | the worker is one bundle without `node_modules` (`src/features/jobs/worker/esbuild-options.ts`, `docker/worker.Dockerfile`), and `prepare-upload-body.ts` imports `sharp` |
| 15  | An upload knows its record                                                                                               | wrong                                                                                                                                                                | `prisma/schema/uploads.prisma` has a purpose and no record. The project keeps the relation                                                                                |
| 16  | Files can be listed for a whole namespace, not for a path in it                                                          | verified                                                                                                                                                             | `listObjects(scope, namespace, cursor?)` in `src/features/storage/api.ts` and `src/features/storage/services/scoped-storage.ts`                                           |
| 17  | Storage has two transports and one for tests, and a project cannot add its own                                           | verified                                                                                                                                                             | `src/features/storage/services/storage.ts`, `s3-storage.ts`, `local-storage.ts`, `src/features/storage/testing/`                                                          |
| 18  | Local listing fails when a file disappears during it                                                                     | verified                                                                                                                                                             | `listObjectsUnder` in `local-storage.ts` calls `stat` for each key                                                                                                        |
| 19  | An update made from a `gato new command` template checks that nobody saved in between                                    | wrong                                                                                                                                                                | `updateRun` in `packages/gato-cli/src/scaffold/templates/command.ts` compares only the id and the organization                                                            |
| 20  | Something decides who sees a record inside an organization                                                               | wrong as a feature. One query does it by hand                                                                                                                        | `src/features/uploads/services/queries/list-uploads-query.ts`; the idea is in `docs/architecture/data-reports-mcp.md` §5.2                                                |
| 21  | The tenant guard protects organizations only                                                                             | verified                                                                                                                                                             | `src/shared/lib/tenant-scope/`                                                                                                                                            |
| 22  | MCP tools read through the same queries as pages                                                                         | verified                                                                                                                                                             | a tool may read only through `services/queries/` (architecture test)                                                                                                      |

## Decisions: import of people

### D1. Where people are imported

A script, `npm run admin:import-users`, in `scripts/admin-import-users.ts` with its logic in `scripts/lib/admin-import-users.ts`. It reads a JSON file and works on **one organization per run**, named by its slug. The rows have a fixed, strict shape, so an unknown key is an error.

```json
{
  "source": "old-app",
  "users": [
    {
      "sourceId": "17",
      "email": "anna@example.com",
      "name": "Anna Nowak",
      "status": "active",
      "emailVerified": true,
      "role": "member",
      "passwordHash": "<32 hex>:<128 hex>",
      "createdAt": "2024-03-01T08:00:00.000Z"
    }
  ]
}
```

`status`, `emailVerified` and `role` are required and have no default. A missing `status` must never mean "active". Only `passwordHash` and `createdAt` may be left out. Without `createdAt` the account gets the time of the import. An empty list of users is a problem of the file.

Alternatives: (b) the import runner of D5 for people too: an organization job may not write User rows, and that rule should stay; (c) a page for administrators: hashes would pass through a browser; (d) only a guide with SQL: it goes around the gate.

Recommendation: the script. It is in the same family as `admin:create`, and the files may already write users.

Decided by:

### D2. The gate

The script creates each person with `auth.api.createUser`, the path that ADR-104 already lists as "created by an administrator". There is **no new exempt path**. The body always has `role: "user"`.

- The shape has no key for a global role. A row with `globalRole` or another unknown key is refused.
- `role` is an organization role that the project declares. `admin`, `superadmin` as a global role cannot be expressed. The organization role `admin` can, and the dry run counts people per role.
- `owner` is refused unless the operator adds `--allow-owners`, also in a row with `status: "blocked"`. The dry run then lists each active owner by email.
- `--actor <email>` is required and must be an active administrator of the app or an owner of the organization. The audit entries name that person.
- An owner may not block a person who is also a member of another organization. That needs an active administrator of the app. Nobody can block a global administrator or the person who runs the import with a file. Each of these is a problem of the row.
- The audit entry `user.imported` is written right after the person is complete, also for a person whom a later run finishes. A person blocked by a later file gets `user.suspended`.

A superadmin is still made only with `admin:create --role superadmin`.

Alternatives: (b) insert rows with Prisma: faster, but hooks do not run and ADR-104 is broken; (c) a new path "import" in the gate: a second door to protect, with no gain.

Recommendation: as described.

Decided by:

### D3. Password hashes

A row may have `passwordHash`. It must match `^[0-9a-f]{32}:[0-9a-f]{128}$`, the default of better-auth. The script writes it to a credential account after the person exists. Any other hash is a problem of that row, reported without printing the hash. A person without a hash uses "Forgot password".

- The hash is written only while the person has no credential account. A second run never replaces a newer password.
- In a project with passwords switched off (`password.enabled: false`) a file with hashes is refused.
- The guide says: move one test account first and sign in. An old app that changed the scrypt settings has the same shape of hash, and nothing in the text of a hash shows it.

Alternatives: (b) support more algorithms: each needs a verifier in the sign-in path for years; (c) reset mail to everybody: breaks "no mail" and the first day of work.

Recommendation: only the default hash before 1.0. A verifier for others can be added later without a breaking change.

Decided by:

### D4. People without access, and repeated runs

`status: "blocked"` creates the person **banned, without an end date, without a password and without a membership**. The account reserves the email, so nobody signs up with it where sign-up is open, and it carries the name for old records. People deleted from the old app come either as `blocked` or not at all. In the second case their name stays as text in the history.

| In the file       | In the app                                     | Result                                          |
| ----------------- | ---------------------------------------------- | ----------------------------------------------- |
| active            | nobody                                         | created, then the hash, and the membership last |
| active            | imported before, not a member                  | listed, not changed                             |
| active            | the same, with `--add-memberships`             | finished: membership, hash only if never used   |
| active            | imported before, member                        | skipped, nothing changes, also not the role     |
| active            | imported before, blocked                       | stays blocked, reported                         |
| active            | imported before, its suspension has ended      | as a person who is not blocked                  |
| blocked           | nobody                                         | created blocked                                 |
| blocked           | imported before, active                        | blocked, sessions ended                         |
| blocked           | imported before, suspended with an end date    | blocked without an end date, sessions ended     |
| blocked           | imported before, blocked without an end date   | skipped                                         |
| active or blocked | the id has another email, the run would write  | a problem, the run stops                        |
| active or blocked | the id has another email, nothing to write     | a warning, nothing changes                      |
| active or blocked | an account with this email that no import made | a problem, the run stops                        |

"Imported before" means that the account has the id of D6. The import never unblocks a person. A person who was removed from the organization in the app looks the same as a person whose import was interrupted. So the import adds nobody by itself: the report lists the emails, and `--add-memberships` adds these people. The same flag is needed for a second organization.

An old id can come from another app with the same source name. So an account whose email differs from the row is never added or blocked. The check is repeated in the transaction that writes. A hash is written to an account that exists only when it has no account row of any provider and no membership in any organization. Everybody else is added without a password from the file, and the report lists the rows (`hashesIgnored`). The report also names the existing people that the run adds or blocks, and counts new blocked people apart from active ones.

SIGINT and SIGTERM stop the run after the current person and the audit entry. The same command continues later. If an audit entry cannot be written, the run says so and ends with exit code 1.

All rows are checked first: with one problem in the file, nothing is written, and all problems are printed with their row numbers. Two rows with the same email after lowercasing are a problem.

Alternatives: (b) leave out blocked people always: with open sign-up, a former employee could register the same address again; (c) join an existing account with the same email: the file would give access to an account it does not own.

Recommendation: as in the table. For an existing account the operator removes the row and invites the person.

Decided by:

## Decisions: import of data

### D5. The template and its runner

Core gets `src/shared/lib/import/`. A project writes one file with steps and one short script that starts it.

```ts
export const requestsImport = defineImport({
  key: "old-app",
  steps: [
    defineImportStep({
      name: "requests",
      row: oldRequestSchema,
      write: async (tx, row, ctx) => {
        const id = ctx.id("request", row.id);
        const existing = await tx.request.findFirst({
          where: { id, organizationId: ctx.organizationId },
          select: { id: true },
        });
        if (existing) {
          return "skipped";
        }
        await tx.request.create({
          data: {
            id,
            organizationId: ctx.organizationId,
            number: row.number,
            title: row.title,
            status: row.status,
            createdById: ctx.userId(row.authorId),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          },
        });
        await importStatusHistory(
          tx,
          requestWorkflow,
          ctx.job,
          id,
          row.history,
        );
        return "created";
      },
    }),
  ],
});
```

The runner works in the process of the script, inside the scopes of an organization job (`runInJobScope` and `runInOrganizationScope`), with a full `OrganizationJobContext`. So the import is held by the rules of a job: no other organization, no User rows, no raw SQL. `importStatusHistory` works unchanged, and no Redis or worker is needed.

Each row has its own transaction. A failure stops the run and names the step and the source id. The next run continues, because existing rows are skipped.

When the model can be archived, the lookup also says `archivedAt: anyArchiveState`. Without it an archived record is not found, and the import stops with `P2002` ([ADR-123](../adrs/123-archived-rows-are-hidden-by-a-filter-that-the-client-fills-in-and-a-delete-must-say-whether-it-means-them.md)).

Alternatives: (b) `runForOrganization` in a script: it lifts the guard, and `importStatusHistory` refuses to work outside a job; (c) a queued job: needs the worker, a place for the source file and a page for the report, and the operator sees less; (d) only a page in the guide: every project would write the target check, the dry run and the side effect rules again.

Recommendation: the small runner. `gato new import` can come later; the template is the compiled example of the fixture, and the guide shows the same text.

Decided by:

### D6. Stable ids

`importId({ source, type, id, organizationId })` is a UUID of version 5, made with `node:crypto`. The same input always gives the same id, so a second run finds the first one, and steps can refer to each other without a mapping table. For people the organization is left out: one person in two organizations is one account.

Alternatives: (b) a table of old and new ids: another model in core and a lookup for each relation; (c) a column `importedId` in each model: the project must add it everywhere and remove it later.

Recommendation: version 5 ids. Known cost: they are not ordered by time like version 7, so a list must sort by `createdAt`, not by `id`.

Decided by:

### D7. The target and the dry run

Both scripts do a dry run unless `--apply` is given. `--apply` needs `--target <host>:<port>/<database>`, and it must equal the address in `DATABASE_URL`. The dry run prints that address without the user and the password. There is no question and no `--yes`: typing the name is the confirmation, and it works in a pipeline.

A dry run of people only reads: it checks every row and prints what the table of D4 says for it. A dry run of data has two phases:

1. Every row is checked with its schema, and all problems are listed.
2. All steps run in one transaction that is rolled back. The first database error ends this phase, because Postgres does not continue after one.

A step gets `tx`. A write past it would survive the rollback, so an architecture test refuses the import of `@/shared/lib/prisma` in a file that calls `defineImportStep`. The guide tells the operator to run the whole import on a copy of the database before the real day.

Alternatives: (b) phase 1 only: finds no broken relation or duplicate number; (c) `--yes` like in `admin:remove`: too easy to repeat from the shell history against another database.

Recommendation: as described.

Decided by:

### D8. No side effects

An import scope (`AsyncLocalStorage`, like the job scope) is active in both scripts.

| Call                                         | In an import                                    |
| -------------------------------------------- | ----------------------------------------------- |
| `sendEmail`, `enqueueJob`, `ctx.job.enqueue` | throw `ImportSideEffectError`                   |
| `emitEvent`                                  | not delivered, counted in the report            |
| `trackAudit`                                 | works with `--apply`, counted only in a dry run |

Events are dropped instead of refused, because useful functions (`saveUpload`, `createUser`) emit them. So webhooks and subscribers hear nothing about old records.

One event is an exception: `users.banned`, when a file blocks an account that already exists. This is a security action of today, not old data. The script delivers the event after the write, outside the import scope, so connected AI apps lose access and the account audit log has its entry. A person who is created as blocked causes no event.

Alternatives: (b) a flag on each function: every caller must remember it; (c) an empty mail provider for the time of the import: does not stop webhooks and jobs, and a wrong variable sends mail to everybody.

Recommendation: the scope.

Decided by:

### D9. Dates, authors, numbers and the old change log

- `createdAt` and `updatedAt` are set explicitly by the step.
- An author is a user id when the old id is in the map that `admin:import-users --map <file>` wrote, otherwise `null`, or text where the model has a place for it. `ctx.userId(oldId)` returns `null` for an unknown person and counts it in the report.
- The status history uses `importStatusHistory`, instead of `startWorkflow`. Its rows say that they were imported, keep the author as text and store who ran the import.
- Numbers are copied as text, then one `raiseSequence` per period moves the counter to the last old number.
- Old entries of a change log do **not** go into `audit_logs`. The guide shows a small read-only table that the project owns.

Alternatives for the last point: (b) let `trackAudit` take a date: anybody with server code could write false evidence, and pruning, when it is on, would delete the old entries the first night; (c) drop the old log: some companies must keep it.

Recommendation: the project's own table.

Decided by:

## Decisions: files

### D10. `listObjects` by path

The signature changes now, for the public functions and for every transport:

```ts
listObjects(scope, namespace, { under?: string, cursor?: string })
deleteObjectsUnder(scope, namespace, path): Promise<number>
```

- `ObjectStorage.list(prefix, { cursor })` and `listPrefixes(prefix, { cursor })` take an object too, so a later option is not breaking.
- `under` is whole segments: `under: "rec1"` finds `rec1/a.pdf` and never `rec10/a.pdf`. It passes the same checks as a key.
- `StoredObjectInfo` gets `size`. S3 already returns it, and local `stat` has it.
- `deleteObjectsUnder` refuses an empty path, works page by page from the first page until nothing is left, and can be repeated after a failure.
- Local listing skips a file that disappeared meanwhile.

This is for files that a project writes with `putObject`. Files that are uploads have a row. The project lists them by its own relation and deletes them with `deleteUpload` of D11. The guide says it in the first sentence, because `deleteObjectsUnder` on the namespace of uploads would leave rows without files. Nothing in the code stops that mistake: storage does not know the uploads module, and it should stay so.

Alternatives: (b) add a fourth argument `under` after `cursor`: not breaking, but callers write `undefined` in the middle, and the next option makes it worse; (c) a new function `listObjectsUnder`: two functions for one thing forever; (d) a record field on `Upload`: a relation to an unknown model, without a foreign key.

Recommendation: the object, before 1.0. In the repository one job calls the function.

Decided by:

### D11. Saving a file from server code

`src/features/uploads/api.ts`, new:

```ts
saveUpload(context, { purpose, fileName, content, id? }, { tx? })
openUpload(context, id)
deleteUpload(context, id, { tx? })
```

`context` is an `OrgContext`, an `OrganizationJobContext` or an `ApiKeyContext`. `content` is bytes, or a stream with its length. The result of `saveUpload` is `{ ok: true, upload, afterCommit }` or `{ ok: false, code }`. The rules of the purpose hold: size, and the type read from the bytes. The browser path uses the same service, so there is one implementation.

- The author is `userId`, or the person who started the job, or `null` for an API key and a scheduled job.
- The functions do not check a permission. The caller has done it, and the documentation says so. They do filter by the organization of the context.
- With `tx` the row belongs to the caller's transaction. After a rollback the file stays without a row, and the existing cleanup job deletes it after 24 hours. The same holds for a deletion: the row goes first, the file after the commit.
- In a dry run of an import the content is checked and the row is written in the rolled-back transaction, but no file is stored.
- `id` is for an import. A second save with an existing id returns `uploads.exists`.
- A purpose with `resizeImage` works in the app and in a script. In the worker it returns `uploads.resize-unavailable`. `sharp` is loaded only when a purpose needs it.

GatoJS ships no route for API keys. The documentation has a short recipe with `apiKeyRoute` and `saveUpload`, because the scope, the purpose and the record belong to the project.

Alternatives: (b) a generic route `POST /api/v1/uploads`: a file without a record is rarely what the caller needs, and a public contract is hard to change; (c) `putObject` without a row: no list, no permission, no audit entry; (d) ship `sharp` in the worker image: a much larger image for a rare case.

Recommendation: as described.

Decided by:

## Decisions: "somebody saved this record first"

### D12. What is compared

The form sends the `updatedAt` it was loaded with. The command puts it in the condition of its update.

```ts
const { count } = await tx.request.updateMany({
  where: { id, organizationId, ...unchangedSince(input.version) },
  data: { title: input.title },
});
if (count === 0) {
  return recordChangedOrNotFound(() =>
    tx.request.count({ where: { id, organizationId } }),
  );
}
```

`unchangedSince` compares a range of one millisecond, because Postgres keeps microseconds and JavaScript does not. The approvals plan does the same for its `since`. The helper returns a failure with `core.record-changed`, or `core.record-not-found` when the record is gone. The archive plan adds the second code too; whoever merges first adds it.

`recordVersionSchema` accepts only an ISO date with milliseconds. It is required in the schema of a command that uses the check. A command that must not have it, such as a job, does not use the helper.

Alternatives: (b) a column `version Int`: exact, but a migration for each model, and every write must raise it; (c) a lock while a person edits: needs an end, a release and a screen; (d) compare only the changed fields: friendlier, and much more code in every form.

Recommendation: `updatedAt`. Every model from `gato new` has it. Known limits: two saves within the same millisecond are not told apart, a raw SQL update that leaves `updatedAt` is not seen, and a change of the status also counts as a change.

Decided by:

### D13. What the person sees

A small shared `RecordChangedNotice` over the form: "Somebody saved this record first. Your changes are not saved." with the button "Load the current version". The typed text stays in the form until the person presses it. There is no "Save anyway".

Alternatives: (b) a toast: disappears, and the text is lost with it; (c) show both versions side by side: a feature of its own.

Recommendation: the notice.

Decided by:

## Decisions: who sees which record

### D14. `defineDataScope`

The smallest useful version has two answers: **every record** for a permission, and **own records** for the rest.

```ts
export const requestScope = defineDataScope({
  model: "Request",
  everyRecord: "requests.view-all",
  own: ({ userId }) => ({ createdById: userId }),
});

prisma.request.findMany({
  where: requestScope.where(context, { organizationId, status }),
});
```

- `where(context, filters)` returns `{ AND: [filters, own] }`. It is not spread, because two `OR` keys would overwrite each other.
- `everyRecord` is checked with `can()`. An administrator of the app and service mode see everything, as today.
- `every(reason)` returns no condition and is the visible way out for a job or an API key, which have no person. `where` refuses such a context.
- `assertVisible(db, context, id)` throws `core.record-not-found`, the same answer as for an unknown id. It is for a detail page, a command, the status history and a file of the record.

Alternatives: (b) nothing in GatoJS, only the pattern in the guide: no protection from a forgotten query; (c) row level security in Postgres: strong, but it needs a role and a variable for each transaction and hides rules from TypeScript; (d) rules as data that an administrator edits: a different product; (e) teams and regions: `own` can already contain any condition of Prisma, such as membership in a team of the project.

Recommendation: this version, marked `experimental`, as the last task.

Decided by: the owner, 2026-12-30, as recommended

### D15. Where it is enforced, and what a forgotten query does

**It is enforced in the queries that the project writes, and a test looks for the ones that forgot.** At run time a query without the scope is not refused: it returns all records of the organization. The tenant guard still keeps other organizations out.

A shipped architecture test reads the source. A function that uses a model with a scope must mention that scope, otherwise `npm run verify` fails and names the function. The same holds for a workflow or an archive definition of the model, and for a query that includes the model through a relation.

| Way to the data              | How it is covered                                                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List, search, count, detail  | `where` in the query. Search and filters go in as `filters`, so they cannot widen the result                                                            |
| Export                       | GatoJS has none today. A project's export must use the query of the list, or `where` with the context of the person who asked                           |
| MCP tool                     | reads through the same queries, with the role of the member                                                                                             |
| Route for an API key         | no person, so `every("…")` with a reason, and the scope of the key decides                                                                              |
| Job                          | the same, or the context of the person who started it                                                                                                   |
| Command, transition, archive | `assertVisible` before `runTransition` or `runArchive`                                                                                                  |
| Status history               | `assertVisible` before `getStatusHistoryQuery`                                                                                                          |
| File of a record             | the link of an upload checks the organization only. A project with secret files serves them through its own route with `assertVisible` and `openUpload` |
| Audit log                    | not covered. It has its own permission                                                                                                                  |

The test is static. It does not see a query built in a helper of another file, a condition that is mentioned but not used, or raw SQL.

Alternatives: (b) a Prisma extension that refuses or fills in the condition: the right protection in the end, but it needs the person in every query, a new generated registry, and rules for nested reads, jobs and scripts. That is more than a week, in the most sensitive code, next to the archive extension that is being written now; (c) wait for (b) and ship nothing.

Recommendation: the static test now. The run time guard can come after 1.0 as an option of the same definition, so projects do not rewrite anything. It must never become the default without a major version. If the time before 1.0 is short, drop this item first: it only adds things.

Decided by: the owner, 2026-12-30, as recommended

### D16. How it fits the archive and approvals

- **Archive.** Its extension fills in `archivedAt: null` when a query does not mention the column. `where` of the scope does not mention it, and the two conditions are joined by AND. A page of archived records mentions it in `filters`. Restoring needs `assertVisible` with the archived state in its `where`, so the function takes optional `filters`.
- **Approvals.** A person who must approve a request has to see it. The list "waiting for me" has its own condition in the registration of the workflow and does not use the scope. So `own` must contain that work, or the approver needs `everyRecord`. The documentation shows both. Nothing checks it: the sign of a mistake is an entry in the waiting list that opens as "not found".
- **`importStatusHistory`** runs in a job without a person and does not ask for a scope.

Alternatives: (b) the scope adds the condition of the waiting list by itself: core would depend on the workflows module.

Recommendation: as described.

Decided by: the owner, 2026-12-30, as recommended

## What is breaking after 1.0

| Change                                                       | After 1.0                                                            |
| ------------------------------------------------------------ | -------------------------------------------------------------------- |
| Arguments of `listObjects`, `list`, `listPrefixes` (D10)     | **breaking**: must be in 1.0                                         |
| `updatedAt` check (D12)                                      | adds only. But each form written before it has to be changed by hand |
| `saveUpload` and the import (D1 to D9, D11)                  | adds only                                                            |
| `defineDataScope` as an opt-in with a static test (D14, D15) | adds only                                                            |
| A run time guard for all projects                            | breaking, so it is never a default                                   |

## Open questions

1. [answered: yes] Does `defineDataScope` belong in 1.0, although a forgotten query is found by a test and not refused at run time? Recommendation: yes, as `experimental`, last, and dropped first when time is short.
2. [answered: yes] May the old change log stay out of the audit log, in a table of the project? Recommendation: yes. The audit log then contains only what GatoJS saw itself.
3. [answered: yes] May the file make owners of an organization with `--allow-owners`? Recommendation: yes, because a new organization needs its real owners, and the flag and the dry run make it visible.
