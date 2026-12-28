# ADR-123: Archived rows are hidden by a filter that the client fills in, and a delete must say whether it means them

**Status:** Accepted
**Date:** 2026-12-28
**Decided by:** an agent with the owner (plan D1 to D20, accepted 2026-12-27)

## Context

Business records are rarely deleted. People archive them, and sometimes they need them back. Projects tend to add a date column and to write the condition in each query. One forgotten condition then shows an old customer in a list, counts it, or lets somebody edit it. A delete with the same condition does the opposite: it leaves the archived rows behind, and nobody notices.

## Decision

Core has `src/shared/lib/archive/` and three small components in `src/shared/components/archive/`. There is no table, no setting and no generated file. A project adds the columns to its own model and writes two commands. The numbers in brackets are the decisions of the plan.

**The filter**

- **The columns are the switch (D3).** A model with `organizationId`, a nullable `archivedAt` and `archivedById` is archivable. `Member` and `Invitation` never are.
- **A Prisma extension fills in `archivedAt: null` (D1).** It does this for a read or an update that does not mention `archivedAt`, also for list relations inside a query. `delete`, `deleteMany` and `upsert` that do not mention it are refused with `ArchiveFilterError`. So is a delete whose condition asks for a list of archivable records without mentioning it.
- **The way out is in the query (D4).** `archivedOnly` means archived rows, `anyArchiveState` means both. A mention counts only for its own level: a list inside the query needs its own.
- **A single relation is never hidden (D5).** An invoice still shows the name of its archived customer.
- **It is in core, not in a module (D2).** The extension must be in core anyway, and it does nothing for a model without the columns.

**Archive and restore**

- **The project owns its commands.** `defineArchive` describes the record, `runArchive` and `runRestore` do the work. One permission of the project covers both commands (D12).
- **The old state is a condition of the update (D10).** The second of two people gets `core.already-archived` or `core.not-archived`.
- **Nothing happens to children on its own (D7).** The project archives them in the callback with the same `archivedAt`, and restores those with this time. The button takes a text about the effects; there is no calculated preview (D8).
- **An archived record keeps its unique values (D6), its status (D11) and its files (D9).** The status cannot change until the restore.
- **The audit row comes after the commit, the event of the project is emitted with `tx` (D13).** `archivedById` has no relation to `User` (D14).
- **No index by default (D15).** A table where most rows are archived gets a partial index in a migration.
- **An erasure is a delete with `anyArchiveState` (D16).**

**The reason**

- `reason: "required"` or `"optional"` in `defineArchive` turns it on (D17). It lives in the nullable text column `archiveReason` of the model, and a missing column fails the type check and the loading of the definition (D18).
- A restore clears it. It stays in the audit log (D19).
- Everyone who can open the record sees it. It is not in the event, because it can hold personal data (D20).

### Why this differs from ADR-51

[ADR-51](51-the-runtime-tenant-guard-throws-member-and-invitation-are-outside-it-and-without-tenant-scope-is-the-only-exit.md) refuses a query without an organization and never adds the filter. The archive filter adds it, for three reasons:

- A forgotten organization shows the data of another organization, so an error page is the better result. A forgotten archive condition shows an old row of the same organization, and an error page is worse than hiding it.
- The organization comes from the session, which the client does not know. The archive condition is always the same.
- A refusal would break every query of a model on the day it becomes archivable, also in shared modules such as `workflows`.

A delete is refused, like in ADR-51: there a filled-in filter would hide a mistake. The archive filter runs before the tenant guard, so the guard checks the final query.

### Imports

- **`runArchive` and `runRestore` throw `ImportSideEffectError` inside an import** ([ADR-120](120-an-import-is-a-script-under-the-rules-of-an-organization-job-and-it-has-no-side-effects.md)). They open their own transaction, so their change would survive a dry run. A step writes `archivedAt`, `archivedById` and `archiveReason` itself with its `tx`.
- **A step that looks for an existing record of an archivable model asks with `archivedAt: anyArchiveState`.** Without it the step does not find a record that is archived, tries to create it again, and the import stops with `P2002`.

### Approvals

An approval given before the archive counts after the restore ([ADR-122](122-approvals-are-rows-of-the-status-history-and-count-for-one-round.md)). The commands of the app cannot change the approved values while the record is archived, so people approved exactly this. An approval of an archived record is refused with `workflows.record-not-found`.

## Rejected alternatives

- A guard that refuses every query without a mention: see above.
- Only a helper for the condition: one forgotten call shows or edits archived rows.
- `withArchived(fn)`: it changes every query inside `fn`, and the reader of a query cannot see it.
- A module `archive`: it would hold two functions and three components, and a project could have the filter without the way to restore.
- A partial unique index that frees a number on archive: two documents could carry one number, and a restore could fail.
- Declared children: a small language for relations and conditions, where one `updateMany` is enough.
- A status `archived`: a restore would not know the old status.
- One core event for all records: a webhook could not choose the kind of record.

## Consequences

- A model that already has the three columns becomes archivable with the update of GatoJS. Its queries hide archived rows, and its deletes and upserts must mention `archivedAt`.
- The filter is not visible in the code of a query. The dev console shows it in the SQL.
- Raw SQL is not filtered. It writes `archived_at IS NULL` itself.
- A person who creates a record with the number of an archived one sees that the number is taken.
- The page of a record reads with `anyArchiveState`, or a link from the archived view gives a 404. It hides the edit form and the status menu of an archived record.

Known limits:

- Sorting by the number of related records counts archived ones too. Prisma has no filter there.
- `connect` and a plain foreign key can point to an archived record. A command that adds a child reads the parent first.
- A nested `update` or `upsert` through a single relation can edit an archived record.
- Children come back by the millisecond of the archive. An import gives a parent and its children the same time.
- The reason stays in the audit log when the record is deleted for good. An erasure looks at both.
- Without the module `audit-logs` a restore loses the reason.

## Enforcement

- The filter: the tests in `src/shared/lib/archive/__tests__/`, with property tests, and `src/shared/lib/__tests__/prisma-archive.test.ts` for its place before the tenant guard.
- Archive, restore and the refusal inside an import: `run-archive.test.ts`, `run-restore.test.ts` and `archive-in-import.test.ts` in the same directory.
- In a generated project, on a real Postgres: `archive-request.integration.test.ts`, `archived-requests.integration.test.ts`, `archived-approvals.integration.test.ts` and `requests-import.integration.test.ts` of the `requests` fixture (`packages/gato-cli/src/__tests__/fixtures/requests-module/`). In the browser: `e2e/gato/requests.spec.ts`.
- `src/shared/lib/archive/` is on the `critical` list of `mutation-gate.json`.
- Convention only, in the `gato-code-review` skill: no write to the archive columns outside the two functions and their callback, a stated need for `anyArchiveState`, `archived_at` in raw SQL, and the lookup of an import step.

## Sources

- Plan: `docs/plans/2026-12-27-archive.md`, D1 to D20, A1 to A5. Spec: `docs/specs/2026-12-16-business-records.md`, section 4.
- Related: [ADR-07](07-domain-queries-filter-by-organization-id-from-get-org-context.md), [ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md), [ADR-118](118-a-status-change-is-an-update-with-a-condition-on-the-old-status-made-by-one-engine-through-the-projects-own-command.md).
