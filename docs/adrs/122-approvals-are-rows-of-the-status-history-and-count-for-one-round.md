# ADR-122: Approvals are rows of the status history and count for one round

**Status:** Accepted
**Date:** 2026-12-27
**Decided by:** an agent with the owner (spec D1 to D7, accepted 2026-12-27)

## Context

Some records need more than one person: the head of the department and finance, or any two managers. Projects tend to add one column per person who approves. Then an amount changes after the first approval and the old approval still counts, one person approves twice, or two people approve at the same moment and the status never changes.

## Decision

A transition of the module `workflows` can have `approvals: { covers, needs }`. `needs(record)` returns the permissions that must be covered, one person for each. `covers` names the fields that people approve.

- **An approval is a row of `status_changes`** with `from_status` equal to `to_status`, the round, and the needed permissions that the person held. The last approval is the status change itself, one row. No other row looks like this, because a transition cannot lead to its own status.
- **An approval counts for one round.** The round is a SHA-256 of the workflow, the transition, the record, the `since` field, the values in `covers` and the needed permissions. Another amount, a new submission or a new rule gives another round, and the old approvals stop counting. Nothing deletes them. If the old amount comes back, they count again: people approved exactly this.
- **The person must have seen this content.** The menu sends the round it was built with. If the round is now another one, the command answers `workflows.record-changed`.
- **`covers` is required, also when it is `[]`.** The status, `since` and `updatedAt` cannot be in it.
- **Data in other tables is not in the round.** A command that edits it, for example the lines of an invoice, calls `restartWaiting` in its transaction. This sets `since`, so the round is new.
- **One person, one approval.** The unique index on the organization, the round and the person decides. A person who holds two needed permissions fills one place.
- **One lock per record.** `lockForOrganization` covers "count and add", so the second of two last approvals sees the first one.
- **A rejection is an ordinary transition.** One person makes it, and the status changes at once.
- **A job and an impersonated person cannot approve.**

## Rejected alternatives

- A table of approvals: the last approval would be stored twice, and the history, the deletion with the record and the "Support" badge would have to be built again. It becomes better if approvals need their own life, such as comments or taking one back.
- Approvals that end with any change of `updatedAt`: a corrected title would throw decisions away.
- A call to the project's code after each edit: easy to forget, so it is only for data in other tables.
- Counting after the insert without a lock: two last approvals do not see each other, and the record waits for ever.
- Serializable transactions: every command of a project would need retries.

## Consequences

- A row of `status_changes` no longer always means that the status changed. Code that reads the table itself skips rows where both statuses are equal.
- The event, `onTransition` and the webhook come only with the change of the status, not with each approval.
- A list calls `loadApprovals` once and passes the result as the fourth argument of `availableTransitions` and `approvalProgress`. Without it, every row makes its own queries.
- The page always shows the current covered values next to the status, read on the server together with the round.
- A form next to the menu keeps the values that it loaded, and a refresh brings a new round. The form shows `RecordChangedNotice` when its values are older than the current ones. It compares every field except the version, so a new field is not forgotten. The version alone is not enough: it also changes with the status. With equal values the form takes the new version and says nothing.
- After the change of the status no round protects the covered fields. A project that must keep them puts a condition into its own update, as `update-request-command.ts` of the `requests` fixture does. A status read before the update misses an approval made in between.
- `needs` is pure, like `refuse`: the page calls it too.

Known limits:

- `needs` can name a permission that nobody holds, or two people where there is one. The record then waits until somebody rejects or withdraws it.
- The type forces the list in `covers` to exist, not to be complete.
- A person cannot take back only their own approval.
- The engine expects READ COMMITTED, the default isolation level of Postgres.

## Enforcement

- The definition and its types: `define-workflow-waiting.test.ts` and `workflow-waiting-types.test.ts` in `src/features/workflows/__tests__/`.
- The round and the places: `approval-round.test.ts` and `filled-places.test.ts` in `src/features/workflows/services/__tests__/`.
- Two last approvals at once, the unique index and isolation, on a real Postgres: `approval-concurrency.integration.test.ts`, `record-approval.integration.test.ts` and `approval-views.integration.test.ts` in the same directory.
- The menu offers only what the engine accepts: `approval-agreement.integration.test.ts` in the same directory.
- In a generated project: `request-approvals.integration.test.ts`, `request-amount-lock.integration.test.ts` and `edit-request-form.test.tsx` of the `requests` fixture (`packages/gato-cli/src/__tests__/fixtures/requests-module/`). In the browser: `e2e/gato/requests.spec.ts`.
- Convention only, in the `gato-code-review` skill: a reason for `covers: []`, and `restartWaiting` after an edit of child rows.

## Sources

- Spec: `docs/specs/2026-12-27-workflow-approvals.md`, D1 to D7. Plan: `docs/plans/2026-12-27-workflow-approvals.md`, T1 to T4.
- Related: [ADR-118](118-a-status-change-is-an-update-with-a-condition-on-the-old-status-made-by-one-engine-through-the-projects-own-command.md).
