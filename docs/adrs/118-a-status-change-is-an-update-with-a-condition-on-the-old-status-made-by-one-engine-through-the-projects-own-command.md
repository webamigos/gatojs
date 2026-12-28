# ADR-118: A status change is an update with a condition on the old status, made by one engine through the project's own command

**Status:** Accepted
**Date:** 2026-12-26
**Decided by:** an agent with the owner (plan D1 to D18, accepted 2026-12-24)

## Context

Requests, orders and contracts have a status, and only some people may move them to the next one. Projects tend to read the record, check the status and save the new one. Two people who click at the same moment then both succeed, a page that is an hour old overwrites a decision, and nobody can say who approved what and why.

## Decision

The optional module `workflows` owns one table, `status_changes`: a row for each change of a status, and for each approval that did not change the status yet ([ADR-122](122-approvals-are-rows-of-the-status-history-and-count-for-one-round.md)). A project describes its statuses and transitions in code with `defineWorkflow`, keeps the status in its own model and writes its own command. There is no registry and no shared command, so each kind of record has its own command, hooks, events and webhooks.

- **The old status is a condition of the update.** The caller sends the status it saw. The engine updates `where` the id, the organization and this status match, and with `since` also the date it read. The first of two changes wins, the second gets `workflows.status-changed`. There is no retry.
- **One engine checks everything.** `applyTransition` checks the permission before the first query, then impersonation, the reason and the old status. Each transition names a permission, or `null` for everyone who can open the module.
- **`refuse` decides about the record.** It runs after the update, in the same transaction, when the row is locked. A refusal rolls the change back. The menu uses the same function to hide an action, so it must be pure. It gets the old status, and the `updatedAt` and the `since` field from before the change.
- **What must succeed together is in the transaction:** the status, the history, `onTransition` and the event emitted with `tx`. The audit row and the other subscribers come after the commit.
- **The reason stays in the history.** It can hold personal data, so it is not in the event and not in the audit log.
- **A job has no permission check.** `runSystemTransition`, and `applyTransition` with the context of a job, work only inside a job. The command that enqueues the job checks the person.
- **The history belongs to the record.** It goes with the organization. The project's delete command deletes the record first and then calls `deleteStatusHistory`, in one transaction. When the account of a person is deleted, the row stays without the person.
- **Support is shown as support.** A change in service mode shows "Support" without a name. A change during impersonation shows the name of the account and "Support". The person behind it is only in the audit log.
- **An unknown status breaks nothing.** It is shown with its raw name and no actions, and is logged once. A status with `retired: true` can only be left.

## Rejected alternatives

- A registry and one shared command: a new kind of generated file, and the shared command could not use the events, hooks and access rule of the record's module.
- Read, check, write: two changes at once both pass.
- `refuse` before the update: another request can change the record in between.
- A function for reading and saving, written by each project: each one can forget the organization or the old status.
- A foreign key from the history to the record: impossible with one table for all models.
- A made-up admin for jobs: the history would name a person who did nothing.
- A Prisma guard against direct writes: it must also allow imports and fixes. It can be added when projects get this wrong.

## Consequences

- The project's command returns the result of `runTransition`. The callback returns the result of `emitEvent`: without it `afterCommit` is lost and normal subscribers do not run. `emit` of a command needs no such care.
- `refuse` can use `updatedAt`, but only under this name. A field with `@updatedAt` and another name shows the time of this change.
- The engine throws its refusals as a `DomainError`. `runCommand` turns them into a result. A job catches them itself.
- Work that must not get lost goes into `onTransition` or a queued subscriber, not after `runTransition`.
- Several workflows can use one model and field, for example two paths for one kind of record. Each record belongs to one of them.
- `Member`, `StatusChange` and `Invitation.role` cannot be used in a workflow.
- A new name of a status needs a migration of the record table and of `status_changes`. A new label does not.

Known limits:

- Code that writes the status with Prisma skips the rules and the history.
- Everyone with access to the module can read the history and its reasons. A project that hides some records checks the record before it renders `StatusHistory`.
- A typing mistake in the module part of `key` gives a 404 in `StatusHistory`.
- The history is ordered by the clock of the app server. With several servers and a wrong clock, two changes in the same second can change places.
- A job does not know that the person who started it was impersonated.

## Enforcement

- Definition errors and types: `define-workflow.test.ts`, `workflow-types.test.ts`, `workflow-transaction-types.test.ts` and `api-types.test.ts` in `src/features/workflows/__tests__/`.
- The order of the checks and what `refuse` sees: `transition-checks.test.ts` and `refuse-record.test.ts` in `src/features/workflows/services/__tests__/`.
- Concurrency, rollback, jobs, isolation and an outage after the commit, on a real Postgres: the `*.integration.test.ts` files in the same directory.
- The menu offers only what the engine accepts: `available-transitions-agreement.integration.test.ts` in the same directory.
- `api.ts` loads in the worker: `src/features/workflows/__tests__/api-worker-safety.test.ts`.
- In a generated project: the `requests` fixture (`packages/gato-cli/src/__tests__/fixtures/requests-module/`), run by the job `assemble-fixtures` in `.github/workflows/gatojs.yml`. In the browser: `e2e/gato/requests.spec.ts`.
- `src/features/workflows/` is on the `critical` list of `mutation-gate.json`.
- Convention only, in the `gato-code-review` skill: no direct write to the status, a pure `refuse`, the history deleted after the record, the result of `emitEvent` returned.

## Sources

- Plan: `docs/plans/2026-12-24-status-workflows-and-numbering.md`, D1 to D18, W1 to W6.
- Related: [ADR-61](61-domain-events-run-subscribers-after-success.md), [ADR-62](62-gato-commands-run-through-define-command-with-before-hooks-only.md), [ADR-116](116-a-document-number-comes-from-a-counter-row-in-the-callers-transaction-and-the-database-decides-about-uniqueness.md), [ADR-122](122-approvals-are-rows-of-the-status-history-and-count-for-one-round.md).
