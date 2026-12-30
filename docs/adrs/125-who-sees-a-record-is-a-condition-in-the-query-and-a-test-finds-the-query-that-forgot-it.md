# ADR-125: Who sees a record is a condition in the query, and a test finds the query that forgot it

**Status:** Accepted
**Date:** 2026-12-30
**Decided by:** an agent with the owner (spec D14 to D16, accepted 2026-12-30)

## Context

The tenant guard keeps organizations apart. Inside one organization every member with access to a module saw all its records, unless the project wrote its own condition. Most companies need more: a person sees their own requests, a manager sees all of them, a team sees its customers. Such a condition is written in the list and then forgotten in the count, the export or the page of one record.

## Decision

Core has `defineDataScope` in `src/shared/lib/auth/data-scope.ts`. It is `experimental`. There is no table, no setting and no registry.

- **Two answers.** A person with the permission `everyRecord` sees every record of the organization, and so do an administrator of the app and service mode. Everybody else sees what `own` describes. `own` is any Prisma condition of the model, so teams and records visible through another record need no feature of their own.
- **The query asks.** `where(context, filters)` returns `{ AND: [filters, own] }`. It is not spread, because two `OR` keys would overwrite each other, and a search could then widen the result.
- **It fails closed.** A context without a person, filters that name another organization, and an `own` that returns nothing throw an error.
- **An empty condition is refused at any depth.** Prisma drops an empty `OR` inside `AND`, so `{ OR: teams.map(...) }` of a person without a team would show every record. Only an empty `in` list and an empty object under `some`, `none` and `isNot` pass, and under a negation not even these. An object with only `mode`, an empty text in `contains`, `startsWith` or `endsWith`, and an object that is not a plain value are refused too: on Postgres each of them returned every record.
- **`every(reason)` is the visible way out** for a job or an API key, which have no person.
- **`assertVisible` answers `core.record-not-found`**, the same as for an unknown id. It is for a page of one record, a command, a status change, an archive and the status history.
- **A test looks for the query that forgot.** `scoped-models-use-their-scope.test.ts` reads the source. A function that reads, changes or deletes a model with a scope, or includes it through a relation, must call the scope. Exceptions have a reason: those of GatoJS in the helper of the test, those of a project in `data-scope.project.json`.
- **The first use is the list of uploads.** The link of a file still checks the organization only. A project with secret files serves them through its own route.

## Rejected alternatives

- Only a pattern in the guide: nothing finds the forgotten query.
- Row level security in Postgres: strong, but it needs a database role and a variable for each transaction, and it hides the rules from TypeScript.
- A Prisma extension that adds or requires the condition: the better protection, but it needs the person in every query and rules for nested reads, jobs and scripts. It can come later as an option of the same definition.
- Rules as data that an administrator edits: a different product.
- Separate shapes for an owner, a team and a related record: a Prisma condition already says all three.
- Leaving out an empty condition, or reading it as "no records": the first shows everything, the second hides a mistake.

## Consequences

- At run time a query without the scope is not refused. It returns all records of the organization.
- A scope limits who sees a record. Who may change it is still the permission of the command.
- A person who must approve a record has to see it. `own` contains that work, or the approver gets `everyRecord`. Nothing checks this: the sign of a mistake is an entry in "waiting for me" that opens as "not found".
- The audit log and numbers in `_count` of an older page do not follow a new scope by themselves. The test names the second, the first has its own permission.

Known limits of the test: it does not see a query built in a helper of another file, a second query in a function that calls the scope once, a scope that is called while its result is not used, a delegate taken apart (`const { findMany } = prisma.request`), an include built by a function, a condition on a relation in `where`, a relation read with the fluent API (`prisma.customer.findUnique(...).requests()`), a nested write, or raw SQL.

## Enforcement

- The scope: `data-scope.test.ts` and, on a real Postgres with two organizations, `data-scope.integration.test.ts` in `src/shared/lib/auth/__tests__/`.
- The forgotten query: `src/__tests__/architecture/scoped-models-use-their-scope.test.ts`.
