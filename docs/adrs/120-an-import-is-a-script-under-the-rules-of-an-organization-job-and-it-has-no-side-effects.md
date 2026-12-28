# ADR-120: An import is a script under the rules of an organization job, and it has no side effects

**Status:** Accepted
**Date:** 2026-12-27
**Decided by:** an agent, from the accepted spec

## Context

A company that moves to GatoJS brings the records of its old app. Without shared code every project writes the same dangerous parts again: which database is the target, what happens on a second run, and how to stop mail, jobs and webhooks about records that are years old.

## Decision

Core has `src/shared/lib/import/`. A project writes one file with steps (`defineImport`, `defineImportStep`) and one short script that calls `importCommand` from `scripts/lib/import-cli.ts`.

- **The rules of a job.** `runImport` works in the process of the script, inside the scopes of an organization job: no other organization, no User rows, no raw SQL. No worker and no Redis are needed. A step gets a full `OrganizationJobContext` as `ctx.job`.
- **Who may run it.** The person given with `--actor` must be an active member of the organization with an owner or administrator role, or a project role based on `admin`. A superadmin without a membership is refused.
- **A dry run is the default.** Every row is checked with its schema first, and two rows of one step may not have the same id after the schema, or in the source when the parsed row has none. A schema that throws is a problem of its row. Then all steps run in one transaction that is rolled back. With `--apply` each row has its own transaction, the first error stops the run, and the next run continues, because existing rows are skipped. After each row one small query runs in its transaction, so a database error that a step swallowed fails that row.
- **The target is typed.** `--apply` needs `--target <host>:<port>/<database>`, equal to the address the database client was created with (`clientDatabaseUrl` in `src/shared/lib/prisma.ts`), so a later change of `DATABASE_URL` cannot name another database. An address with an "@" after the host part is refused, because it can hold a part of the password. The PostgreSQL driver itself says where it would connect, so the parameters `host` and `port` count too. When `PGPORT` is set and the address has no port, the import asks for the port.
- **Stable ids.** `importId` is a UUID of version 5 from the source, the organization, the type and the old id. A second run finds the first one without a mapping table.
- **No side effects.** In the import scope `sendEmail` and `enqueueJob` throw `ImportSideEffectError`. `emitEvent` delivers nothing and is counted. `trackAudit` is counted in a dry run. In a real run the entries of a row are written after its transaction commits, and dropped when it fails. The import of people (`admin:import-users`) creates people without any event. Suspending an account that already exists delivers `users.banned` outside the scope, because it ends other access, such as connected AI apps.
- **No values in the report.** It names the step, the row number, the field, the source id and the name of the error, with the code of a Prisma known request error. A field shows only names declared by the row schema and indexes of a list in the row. From the first other segment on it is `*`, for example for a key of a record. Fields below a kind of schema that the check does not know, such as a union, are `*` too. Messages of Prisma, Zod and of steps can quote values, so they are not shown.

## Rejected alternatives

- A queued job: it needs the worker, a place for the source file and a page for the report, and the operator sees less.
- `runForOrganization` in a script: it lifts the tenant guard.
- `--yes` like in `admin:remove`: it is easy to repeat from the shell history against another database.
- A table of old and new ids: one more model in core and a lookup for each relation.
- A flag on each function with a side effect: every caller must remember it.
- Refusing events instead of dropping them: useful functions emit events, so steps could not call them.

## Consequences

- Webhooks and subscribers hear nothing about imported records. What a subscriber would have written, a step writes itself.
- Ids of version 5 are not ordered by time. A list sorts by `createdAt`, not by `id`.
- A dry run holds one transaction for the whole import, one hour at most by default (`timeoutMs`). Run it, and a full import, on a copy of the database first.
- All rows of the source are in memory during the run.
- An event or audit entry is not delivered later: a run that dropped it has only the count.
- The scope covers the four functions above. A step that calls another service with `fetch` is not stopped.
- An audit sink that queues a job is refused inside an import, because `enqueueJob` throws there. The failure is logged and the import continues.
- A step must await its writes. Otherwise the report can count rows that were not saved, and an audit entry can be lost.
- The architecture test does not find a step that calls a helper which imports the database client.
- Behind a connection pooler the address names the pooler and its database, which can differ from the real database name.

## Enforcement

- `src/shared/lib/import/__tests__/`: ids, target, scope, side effects, and the runner on Postgres with two organizations.
- `src/__tests__/architecture/import-steps-write-through-tx.test.ts`: a file with `defineImport` or `defineImportStep` does not import `@/shared/lib/prisma`, because a write past `tx` survives the rollback.
- `scripts/lib/__tests__/import-cli.integration.test.ts`: the options, the target and the exit code.
- The `critical` list of `mutation-gate.json` has the target, the scope and the runner.

## Sources

- Spec: `docs/specs/2026-12-27-existing-app-import.md` (D5 to D8). Plan: `docs/plans/2026-12-27-existing-app-import.md` (T3).
- [ADR-104](104-every-user-creation-path-goes-through-one-gate.md) decides about accounts; the import of people is a separate task.
