# ADR-116: A document number comes from a counter row in the caller's transaction, and the database decides about uniqueness

**Status:** Proposed
**Date:** 2026-12-24
**Decided by:** an agent with the owner (plan D19 to D29, accepted 2026-12-24)

## Context

Requests, orders and invoices need readable numbers such as `REQ/12/01/2027`. Such a number must not repeat inside an organization, often must not have gaps, starts again each month or year, and sometimes is typed by a person. Projects tend to write `count() + 1` or `max + 1`. Two people who save at the same moment then get one number, and a deleted row gives its number to another document.

## Decision

The optional module `numbering` owns one table, `number_sequences`: a row per organization, key and period with the last value used. A project describes its numbers in code with `defineNumbering` and saves its own record.

- **The counter moves in the caller's transaction.** `nextNumber(tx, …)` is one `upsert` with `increment`. The row stays locked until the transaction ends, so a second one waits, and a rollback gives the number back. The type of `tx` refuses the root client, because the lock would end after each statement.
- **The database decides about uniqueness.** The project's model has `@@unique([organizationId, <field>])`, and the type of `defineNumbering` requires it: without the constraint the project does not compile. No code looks for an existing number first. `withUniqueNumber`, which goes around the transaction, turns the violation of exactly this index into `numbering.number-taken`.
- **The counter never goes down.** A manual number (`claimNumber`) equal to or above the next one moves the counter up to it and reports how many numbers it `skipped`. A lower one only fills a gap. One manual number can be at most `maxSkip` (default 10,000) ahead of the counter, so one mistake cannot use up a period.
- **A number can be read back in one way only.** The counter appears once, every other part has a fixed width, and `reset` needs the matching date tokens. A wrong definition throws an error when its file is loaded.
- **The day is a calendar day**, `"2027-01-31"`, the date on the document. Without it: today in the organization's timezone.
- **Format and fiscal year are in code**, the same for all organizations of a project.
- **The module checks no permission.** It gets a context from the caller. The caller's command checks who may do what.

## Rejected alternatives

- A Postgres sequence: fast, but every rollback leaves a gap, and it needs one sequence per organization and period.
- `max(number) + 1`, or a check before saving: two requests at once pass it.
- A table of issued numbers in the module: the same data twice, and it can disagree with the records.
- Reserving a number when a form opens: every closed form leaves a gap.
- A manual number that does not move the counter: the automatic number would reach it months later and fail for a person who did nothing wrong.
- Storing the format in the counter: after a corrected prefix the numbers would start again at 1.
- A format and a fiscal year per organization: a table, a form and rules for changing them. It can be added later without changing data.

## Consequences

- Saving records with one key, organization and period waits in line. The transaction must be short: no mail, HTTP or other slow work after `nextNumber`.
- A failed statement ends a Postgres transaction, so `number-taken` cannot be handled inside it.
- Deleting a record leaves a gap. A project that must have none cancels the record.
- The unique index must keep its default name. A constraint with its own `map:` still protects the data, but the person sees the general error of the command.
- A list is sorted by `createdAt`: as text, `REQ/10` comes before `REQ/2`.

## Enforcement

- Format, periods and definition errors: `src/features/numbering/__tests__/define-numbering.test.ts` and `number-format.test.ts`, `number-round-trip.test.ts`, `period.test.ts` in `src/features/numbering/services/__tests__/`.
- The required constraint and the refused root client, at compile time: `numbered-model-types.test.ts` and `numbering-transaction-types.test.ts` in `src/features/numbering/__tests__/`.
- Concurrency, rollback, manual numbers and isolation, on a real Postgres: the `*.integration.test.ts` files in `src/features/numbering/services/__tests__/`.
- In a generated project: the `requests` fixture (`packages/gato-cli/src/__tests__/fixtures/requests-module/`), run by the job `assemble-fixtures` in `.github/workflows/gatojs.yml`.
- `src/features/numbering/` is on the `critical` list of `mutation-gate.json`.
- Convention only: a short transaction, a permission check before `claimNumber`, one key per model and field.

## Sources

- Plan: `docs/plans/2026-12-24-status-workflows-and-numbering.md`, D19 to D29, N1 to N3.
- Guide: [`22-numbering-module.md`](../22-numbering-module.md).
