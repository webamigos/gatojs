# ADR-110: A request runs in the scope of its organization, and the tenant guard refuses queries that leave it

**Status:** Accepted
**Date:** 2026-12-23
**Decided by:** the owner, with an agent (spec decisions D1 to D11, accepted on 2026-12-22)

Amends [ADR-51](51-the-runtime-tenant-guard-throws-member-and-invitation-are-outside-it-and-without-tenant-scope-is-the-only-exit.md), [ADR-75](75-an-organization-jobs-queries-are-held-to-its-organization-by-the-tenant-scope-guard.md) and [ADR-109](109-the-session-and-the-organization-context-are-read-once-per-request.md).

## Context

Every row of domain data belongs to an organization. One wrong filter shows a customer someone else's data. The guard of ADR-51 refuses a query on a model with `organizationId` when the organization filter is missing. In a request it did not check which organization the filter names. It also did not look into nested reads and writes, `Member`, `Invitation` or raw SQL. Organization jobs already had the stricter check (ADR-75).

Words used below:

- **Request scope:** the guard knows the organization of the current request.
- **Exit:** `withoutTenantScope(reason, fn)`. The code inside may read across organizations.
- **ADR-51 check:** a filter by organization must exist. It does not matter which organization it names.

## Decision

1. **The scope is set where the organization becomes known.** `runInRequestOrganization(context, fn)` (`src/shared/lib/tenant-scope/request-organization.ts`) sets it around a function. A page has no function to wrap, so `getOrgContext()` writes the organization to the React `cache()` cell of ADR-109 and the guard reads it from there. If both are set, the function wins.

   | Code                                                               | Who sets the scope                                                                                                                  |
   | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
   | Command (`runCommand`)                                             | `runCommand`, after the permission check. It covers `before` hooks, `run` and event delivery                                        |
   | Page, layout, component                                            | `getOrgContext()`, also when `requireModuleAccess()` or `requirePermission()` calls it                                              |
   | Route handler, hand-written server action (also one inside a page) | The author: take the context, confirm service mode for a write, then do all the work in one `runInRequestOrganization(context, fn)` |
   | Self command, sign-in, sign-up, `/api/auth/*`, script, system job  | Nobody. There is no organization, or not yet. The ADR-51 check stays                                                                |

2. **In the scope the guard checks the organization itself.** The filter, the created rows, nested reads and nested writes must name the organization of the scope. `Member` and `Invitation` are checked too. A relation filter that names another organization is refused, and so is a negated one. The error is `TenantScopeError`, and the query does not reach the database.
3. **A request scope is not a job scope.** The guard reads the job scope first, then the exit, then the request scope, then the ADR-51 check.

   | Rule                                                                 | Request              | Organization job (ADR-75) |
   | -------------------------------------------------------------------- | -------------------- | ------------------------- |
   | `withoutTenantScope`                                                 | allowed              | refused                   |
   | Write to `User`, `Session`, `Account`                                | allowed              | refused                   |
   | To-one relation from an organization's row (`include: { customer }`) | needs no filter      | refused                   |
   | List relation (`include: { invoices }`)                              | needs its own filter | needs its own filter      |
   | Relation filters inside `where`                                      | checked              | not checked               |

   The guard reads "to-one or list" from the schema text inside the Prisma client, because Prisma's data model does not say it. A relation it does not know is refused. One job rule became stricter: a list reached through a key to `Organization` other than `organizationId` needs a filter.

4. **Work for a second organization needs an exit first.** `runInRequestOrganization` never switches the organization. Code that must act for another one uses `withoutTenantScope(reason, () => runInRequestOrganization({ organizationId }, fn))`. The new scope ends the exit, so the work inside is checked again. GatoJS emits two kinds of events this way: impersonation events belong to the organization of the target, and the event of a removed membership belongs to the organization of that membership. Without this the audit row would be refused and lost while the command succeeds.
5. **better-auth has its own client.** `authPrisma` (`src/shared/lib/prisma.ts`) shares the connection pool with `prisma` but does not see the request scope, because better-auth looks up members by user. The ADR-51 check and the job rules stay on it. Only `src/shared/lib/auth/index.ts` may import it.
6. **Raw SQL is refused in the scope**, because the guard cannot read SQL. There are two exceptions: an exit, where the author filters by `organizationId` in the SQL, and `lockForOrganization(tx, organizationId, name)` for the organization of the scope.
7. **`security.requestTenantGuard` in `src/gato.config.ts` is `"warn"` or `"error"`.** `"error"` refuses. `"warn"` logs `TENANT_GUARD_WARNING` and lets the query run. A missing key means `"warn"`, so an update breaks no existing project. An unknown value means `"error"`. New projects and this repository use `"error"`. A later release makes it the default.
   - `"warn"` softens only the new rules. A missing filter and every job rule still throw.
   - A query is logged once per process for each model, operation and rule, without values. The file and line are there in development only: in production Prisma does not record them.
   - A command called inside an exit, or in the scope of another organization, runs as before in `"warn"` and logs its key. In `"error"` the command ends the exit, and a switch of the organization is refused.
   - When a refused query fails a command, the logged error also names the `command` and the `step`.
8. **Architecture tests find what the runtime cannot.** One finds an entry point that takes an organization context without a scope. One finds raw SQL outside an exit. One finds an import of `authPrisma`. A project lists its own exceptions, each with a reason, in `tenant-guard.project.json`.

## Rejected alternatives

- **PostgreSQL row-level security.** The database hides foreign rows, also from raw SQL. But it needs a second database role, a transaction around every read and a policy for every new table. A wrong filter gives an empty result instead of an error that names the query. It can still come later as a second layer.
- **`AsyncLocalStorage.enterWith` in `getOrgContext()`.** In an experiment on Next.js 16.5 some components lost the value, and it leaked from an action into the next render.
- **A wrapper in every query and page, or a client bound to the organization (`context.db`).** Every existing query would have to change, and a query on the plain client would stay unchecked.
- **The job rules without changes.** They refuse account administration and every `include` of a to-one relation. Projects would add exits everywhere, and an exit would stop meaning anything.
- **An error at once for existing projects.** A page that works today could break on update.

## Consequences

- A query in a page or a command needs no change when it filters by the `organizationId` of the context.
- A new route handler or hand-written action needs the wrapper around all its work.
- An exit is for a deliberate read across organizations. When the organization is known, add the filter instead.
- A page that reads across organizations always needs its exit, even when it works without one: another component may set the scope first.
- `before` hooks and subscribers run in the scope of the command. In `"error"` mode these need an exit: a read of all memberships of a user, raw SQL, and a command that creates an organization with its first rows. A refused hook fails the command. A refused subscriber only leaves `Event subscriber failed` in the log, so a test must check the effect (the row), not only the success of the command.
- In `"warn"` mode production is as safe as before, not safer. To find all violations, set `"error"` locally, run the integration tests and open the pages with the dev console.
- An isolation test with two organizations stays mandatory.

## Accepted limits

What the guard does not see at runtime:

- **A plain foreign key** (`customerId: "…"`) may point to a row of another organization, and a to-one `include` then shows that row. Make the key between two organization tables composite (`organizationId, customerId`), so the database refuses it.
- **A model without `organizationId`** (a child table such as invoice lines) names no organization that the guard could check. Its rows can be read, changed or deleted by their own id or by the key of their parent, also when the parent belongs to another organization, and a new row can be added below such a parent. Give every domain table an `organizationId`. Without one, always go through the parent with its organization: `invoiceLine.updateMany({ where: { id, invoice: { organizationId } }, data })`, and for a new row `invoice: { connect: { id: invoiceId, organizationId } }`.
- **A relation filter that names no organization** passes. The guard refuses a wrong organization there, but does not ask for a missing one. `member.findMany({ where: { organizationId, user: { members: { some: { role } } } } })` matches on memberships in every organization. No row of another organization comes back, but the result answers yes or no about such rows. When a value in the filter comes from input, add the organization to it: `some: { role, organizationId }`.
- **An `organizationId` that is a key to a model other than `Organization`**, when that model has no organization of its own: connecting the relation can move a row to another organization. No GatoJS model has such a key.
- **`orderBy` on a relation `_count`** can count rows of all organizations. It reveals an order, not rows.
- **Cascades run in the database.** `user.delete` removes the user's memberships everywhere. Deleting an own row also changes rows of other organizations that point to it.
- **In a job, connecting a user through a one-to-one relation** can clear the user on a row of another organization. Requests refuse it.
- **Nested `is` filters** double the work of the check on each level. A very deep filter built from user input would be slow, so do not build one.

When there is no scope, or an old one:

- **The scope of a render starts when `getOrgContext()` resolves.** A query before that gets the ADR-51 check only. Take the context first on every page. Inside `use cache` there is no scope at all.
- **`forgetRequestAuth()` clears only its own copy of the module**, and a build can hold several. After a switch during a render the guard could keep the old organization. It has no effect today, because all callers are server actions, where the cell is empty.
- **Work started in a command and not awaited** keeps the organization of that command. A timer started there would be refused for every other organization.
- **A broken `security` block** in `src/gato.config.ts` (for example `null`, or a misspelled key) gives `"warn"` without a report. TypeScript catches it, unless a cast hides it.

What the architecture tests do not see (the code then runs with the ADR-51 check only):

- **Branches.** A function with the wrapper on one branch and a query on another passes. A reviewer checks this. The same holds for an object of services: when `save` has the wrapper, an unwrapped `list` passes.
- **Some ways to reach a service:** a method of a class, `import("./x").then(…)`, `Promise.all([import("./x")])`, and a helper reached only through a generated registry.
- **An inline action that uses the context of the page around it** and takes none itself.
- **Raw SQL through a method taken off the client** (`const { $queryRaw } = prisma`). In a scope the guard still refuses it.
- **`authPrisma` passed on by the better-auth setup.** A file that imports it from there skips the request rules.

## Enforcement

Tests without a directory are in `src/shared/lib/tenant-scope/__tests__/`.

- Decision 1: `request-organization.test.ts`; `src/shared/lib/commands/__tests__/run-command-request-scope.test.ts`; `src/shared/lib/auth/__tests__/request-organization-scope.test.ts`; in a real build `e2e/gato/tenant-guard.spec.ts`.
- Decision 2: `request-rules.test.ts`, `request-relation-reach.test.ts`, `request-organization.integration.test.ts`.
- Decision 3: `request-rules.test.ts`, `relation-cardinality.test.ts`, `organization-key-relations.test.ts`.
- Decision 4: `request-organization.test.ts`; `src/features/audit-logs/__tests__/impersonation-request-scope.integration.test.ts`; `src/features/users/services/commands/__tests__/request-scope-exits.integration.test.ts`.
- Decision 5: `src/shared/lib/__tests__/auth-prisma.integration.test.ts`; `src/shared/lib/auth/__tests__/auth-client-request-scope.integration.test.ts`; `src/__tests__/architecture/only-better-auth-uses-the-auth-client.test.ts`.
- Decision 6: `request-organization.test.ts`, `request-organization-lock.test.ts`; `src/__tests__/architecture/raw-sql-is-deliberate.test.ts`.
- Decision 7: `src/shared/lib/modules/__tests__/gato-config-request-tenant-guard.test.ts`, `request-guard-modes.test.ts`, `request-guard-warning.test.ts`; `src/shared/lib/commands/__tests__/run-command-guard-modes.test.ts`; `src/features/audit-logs/__tests__/command-guard-modes.integration.test.ts`; `src/__tests__/architecture/gato-config-seed.test.ts`.
- Decision 8: `src/__tests__/architecture/organization-entrypoints-set-the-scope.test.ts` and the two architecture tests above; `scripts/gato/__tests__/tenant-guard-entrypoints.test.ts`.
- The mutation gate has `src/shared/lib/tenant-scope/`, `src/shared/lib/auth/` and `src/shared/lib/commands/` on its critical list.
- Convention only: whether the reason of an exit is a good one, and one wrapper around all the work (`gato-code-review` and `gato-security-review`).

## Sources

- [Spec](../specs/2026-12-22-tenant-guard-in-requests.md) and [plan](../plans/2026-12-22-tenant-guard-in-requests.md), tasks T1 to T7.
