# ADR-120: An import is a script under the rules of an organization job, and it has no side effects

**Status:** Proposed
**Date:** 2026-12-27
**Decided by:** an agent, from the accepted spec

## Context

A company that moves to GatoJS brings the records of its old app. Without shared code every project writes the same dangerous parts again: which database is the target, what happens on a second run, and how to stop mail, jobs and webhooks about records that are years old.

## Decision

Core has `src/shared/lib/import/`. A project writes one file with steps (`defineImport`, `defineImportStep`) and one short script that calls `importCommand` from `scripts/lib/import-cli.ts`.

- **The rules of a job.** `runImport` works in the process of the script, inside the scopes of an organization job: no other organization, no User rows, no raw SQL. No worker and no Redis are needed. A step gets a full `OrganizationJobContext` as `ctx.job`.
- **Who may run it.** The person given with `--actor` must be an active member of the organization with an owner or administrator role, or a project role based on `admin`. A superadmin without a membership is refused.
- **A dry run is the default.** Every row is checked with its schema first. Then all steps run in one transaction that is rolled back. With `--apply` each row has its own transaction, the first error stops the run, and the next run continues, because existing rows are skipped.
- **The target is typed.** `--apply` needs `--target <host>:<port>/<database>`, equal to the address in `DATABASE_URL`. The PostgreSQL driver itself says where it would connect, so the parameters `host` and `port` count too. When `PGPORT` is set and the address has no port, the import asks for the port.
- **Stable ids.** `importId` is a UUID of version 5 from the source, the organization, the type and the old id. A second run finds the first one without a mapping table.
- **No side effects.** In the import scope `sendEmail` and `enqueueJob` throw `ImportSideEffectError`. `emitEvent` delivers nothing and is counted. `trackAudit` is counted in a dry run. In a real run the entries of a row are written after its transaction commits, and dropped when it fails.
- **No values in the report.** It names the step, the row number, the field, the source id and the name of the error. Messages of Prisma, Zod and of steps can quote values, so they are not shown.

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

## Enforcement

- `src/shared/lib/import/__tests__/`: ids, target, scope, side effects, and the runner on Postgres with two organizations.
- `src/__tests__/architecture/import-steps-write-through-tx.test.ts`: a file with a step does not import `@/shared/lib/prisma`, because a write past `tx` survives the rollback.
- `scripts/lib/__tests__/import-cli.integration.test.ts`: the options, the target and the exit code.
- The `critical` list of `mutation-gate.json` has the target, the scope and the runner.

## Sources

- Spec: `docs/specs/2026-12-27-existing-app-import.md` (D5 to D8). Plan: `docs/plans/2026-12-27-existing-app-import.md` (T3).
- [ADR-104](104-every-user-creation-path-goes-through-one-gate.md) decides about accounts; the import of people is a separate task.
