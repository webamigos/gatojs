# Tenant guard in requests: spec

Date: 2026-12-22 · Status: accepted by the owner on 2026-12-22; every open question is answered as recommended

Base: `f6233bc5` (GatoJS 0.127.1, `gatoFormat` 23, Next.js 16.5.1, React 19.3.1, Prisma 7.10.1, better-auth 1.7.30, Node 22.23.2). Task mode: strict (the GatoJS repository has `gato/gato.json`).

Related: [ADR-07](../adrs/07-domain-queries-filter-by-organization-id-from-get-org-context.md), [ADR-51](../adrs/51-the-runtime-tenant-guard-throws-member-and-invitation-are-outside-it-and-without-tenant-scope-is-the-only-exit.md), [ADR-61](../adrs/61-domain-events-run-subscribers-after-success.md), [ADR-62](../adrs/62-gato-commands-run-through-define-command-with-before-hooks-only.md), [ADR-75](../adrs/75-an-organization-jobs-queries-are-held-to-its-organization-by-the-tenant-scope-guard.md), [ADR-101](../adrs/101-user-level-facts-are-user-scoped-events-and-account-audit-rows-self-service-writes-are-self-commands.md), [ADR-109](../adrs/109-the-session-and-the-organization-context-are-read-once-per-request.md).

## Brief

Every row of domain data belongs to an organization. One missing or wrong filter shows a customer someone else's data. A runtime guard already refuses a query without a filter. In an organization job it also checks that the filter names the right organization, looks into nested reads and writes, and refuses raw SQL. In a request it does not. This spec brings the stricter check to requests.

| Check                                                   | Request today | Organization job today | Request after this spec                      |
| ------------------------------------------------------- | ------------- | ---------------------- | -------------------------------------------- |
| A filter by `organizationId` exists                     | yes           | yes                    | yes                                          |
| The filter names the right organization                 | no            | yes                    | yes, inside a scope                          |
| Nested reads and writes (`include`, `select`, `create`) | no            | yes                    | yes, inside a scope, except to-one relations |
| Raw SQL                                                 | not guarded   | refused                | refused inside a scope, with an exit         |
| `Member` and `Invitation`                               | not guarded   | yes                    | yes, inside a scope, with an exit            |

"Inside a scope" matters. A request has a scope only after the code knows its organization. Decision D2 says where that is, and where it is not.

## Main findings

1. **No query with a wrong organization was found.** The strict check ran against every request query the integration suite reaches. All refusals are legitimate code: account administration, sign-up, locks and the job outbox.
2. **The job check cannot be reused unchanged.** In commands it refuses 25 of 58 query sites. A real run with the job scope forced in `runCommand` fails 181 of 1736 integration tests.
3. **Queries that start with `getOrgContext()` or `requireModuleAccess()` are clean:** 0 of 13 sites refused.
4. **`AsyncLocalStorage.enterWith` is not usable** to set the scope inside `getOrgContext()`. It is lost in some components and it leaks from an action into the next render. React `cache()` works in every render, and never in an action or a route handler. So the scope needs two carriers.
5. **The job check refuses `include: { customer: true }`** when the related model has `organizationId`. A to-one relation takes no `where`, so the author cannot fix the query. GatoJS has no such relation. Most projects will.

## Goals

1. In a request with a known organization, a query that names another organization fails before it reaches the database.
2. The same holds for nested reads and writes, `Member`, `Invitation` and raw SQL.
3. Code that must read across organizations says so with `withoutTenantScope(reason, fn)`.
4. A project that updates GatoJS sees its violations before they break production.
5. Project queries that start with `getOrgContext()` in a page need no change.
6. Organization jobs keep their rules.

## Non-goals

- PostgreSQL row-level security (D1). It may come later as a second layer.
- Adding the filter automatically. ADR-07 rejects it, and that stays.
- Checking the rows a query returned.
- Checking that a plain foreign key value (`customerId: "…"`) points to a row of the same organization (D9).
- A scope for self commands, sign-in, sign-up, scripts and system jobs. They have no organization, or not yet.
- Changing the rules of organization jobs.

## Current state

| Claim                                                                                         | Status   | Evidence or correction                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The strict check is `isModelQueryWithinOrganization`                                          | verified | `src/shared/lib/tenant-scope/organization-scope-check.ts:476`                                                                                                                                             |
| `guardTenantQuery` uses it only when `currentOrganizationScope()` is set                      | verified | `src/shared/lib/tenant-scope/tenant-scope-extension.ts`                                                                                                                                                   |
| Only the job consumer and the job test helper set the scope                                   | verified | `src/features/jobs/runtime/consumer.ts:120`, `src/shared/lib/jobs/testing.ts:112`                                                                                                                         |
| The scope is an `AsyncLocalStorage` on `globalThis`                                           | verified | `src/shared/lib/tenant-scope/organization-scope.ts`. The production build has several copies of the module                                                                                                |
| `withoutTenantScope` throws inside a job scope                                                | verified | `src/shared/lib/tenant-scope/tenant-scope-extension.ts`                                                                                                                                                   |
| ADR-75 says raw SQL is not covered in a job                                                   | wrong    | The code refuses it (`guardRawQuery`). The ADR text is out of date                                                                                                                                        |
| ADR-51 says two places use `withoutTenantScope`                                               | wrong    | There are eight now, listed under D8                                                                                                                                                                      |
| The job check can be reused in requests as it is                                              | wrong    | See "What fails today". It refuses every write to `User`, `Session` and `Account`                                                                                                                         |
| better-auth uses the same Prisma client                                                       | verified | `src/shared/lib/auth/index.ts:193`                                                                                                                                                                        |
| Other code reads `currentOrganizationScope()` as "I am in a job"                              | verified | `src/features/jobs/outbox/insert.ts:75` skips the wake-up of the worker, `src/features/jobs/outbox/insert.ts:113` refuses a system job, `src/shared/lib/mail/send-email.ts:291` compares the organization |
| `cache()` in GatoJS keeps the context for one render only (ADR-109)                           | verified | Same result in the experiment below                                                                                                                                                                       |
| The worker must not load React or Next.js                                                     | verified | `AGENTS.md`, "Background jobs". So `src/shared/lib/tenant-scope/` cannot import `cache`                                                                                                                   |
| Hand-written `"use server"` files that take an organization context without `runCommand`: two | verified | `src/features/devtools/services/guard-state.ts:31`, `src/features/jobs/services/commands/devtools-overview.ts:16`                                                                                         |
| Route handlers that read organization data: three                                             | verified | `src/app/api/uploads/route.ts`, `src/app/api/uploads/[id]/route.ts`, `src/app/api/v1/organization/route.ts`                                                                                               |
| Queries made by `gato new` filter by the organization from the context                        | verified | `packages/gato-cli/src/scaffold/templates/query.ts`, `packages/gato-cli/src/scaffold/templates/command.ts`                                                                                                |

## Experiment 1: how a scope travels in Next.js 16.5.1

A throwaway app (deleted) set a value in an awaited helper and read it back, directly and inside a lazy "query" like Prisma's. It ran as a production build on Node 22 and Node 24, and with `next dev` on Node 22. All three gave the same results. The `after()` cases with `run()` ran only as a production build on Node 22.

| Case                                                                           | `enterWith`                     | React `cache()` cell |
| ------------------------------------------------------------------------------ | ------------------------------- | -------------------- |
| Page, after a helper that sets the value before its first `await`              | seen                            | seen                 |
| Page, after a helper that awaits first (as `getOrgContext()` does)             | **lost**                        | seen                 |
| Child and suspended components, page set the value before its first `await`    | seen                            | seen                 |
| Child component, page awaited `searchParams` first (200 of 200 requests)       | **lost**                        | seen                 |
| Page, value set in the layout                                                  | seen                            | seen                 |
| Root layout that was already waiting on a query when the page set the value    | not seen                        | **seen**             |
| `after()` registered in the page                                               | seen                            | seen                 |
| Server action, caller of a helper that sets the value before its first `await` | seen                            | not available        |
| Server action, caller of a helper that awaits first                            | **lost**                        | not available        |
| Page render that follows a server action                                       | **the action's value leaks in** | clean                |
| Route handler, caller of a helper that awaits first                            | **lost**                        | not available        |
| 200 requests, 20 at a time: a value of another request                         | none                            | none                 |

`AsyncLocalStorage.run(value, fn)`:

| Case                                                    | Result                     |
| ------------------------------------------------------- | -------------------------- |
| Everything awaited inside `fn`, action or route handler | seen                       |
| The caller after `run`, and the render after the action | clean                      |
| `after()` registered inside `run`                       | seen                       |
| `after()` registered outside `run`                      | not seen                   |
| A component returned from `run` in a page               | **lost**: it renders later |

Two more ideas were tried. A mutable holder set with `enterWith` before the first `await` is lost whenever any helper on the way awaits first. `await headers()` returned the same object twice in one page render, one action and one route handler, so it could serve as a request key, but that is not documented.

The installed Next.js docs say `cache()` lives for one request, is shared with `after()` in Server Components, and is isolated inside `use cache` (`fetching-data.md`, `after.md`, `use-cache.md`).

## Experiment 2: what fails today

Method. A throwaway patch (discarded) recorded every Prisma call from `src/` and `scripts/` with its call site, and ran the job check on it. Inside `runCommand` the organization was the command's. For queries it was the one `getOrgContext()` returned in the same call. The check only recorded, so one refusal did not hide the next. All integration files ran except `src/features/jobs/runtime`, `worker` and `outbox`: 145 files, 1736 tests.

| Where                                    | Call sites | Sites refused | Calls | Calls refused |
| ---------------------------------------- | ---------- | ------------- | ----- | ------------- |
| Inside a command (14 commands reached)   | 58         | 25            | 2072  | 1024          |
| Other code after an organization context | 13         | 0             | 228   | 0             |

The 25 refused sites:

| Kind                          | Sites | Where                                                                                                                                                                                                                                                            | Right answer                         |
| ----------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Write to `User` or `Session`  | 9     | `src/features/users/services/commands/account-write.ts:44`, `:65`, `:77`, `:98`, `:125`, `:139`, `:202`, `:203`; `src/features/users/services/commands/start-impersonation-command.ts:36`                                                                        | Allow (D4)                           |
| better-auth's own writes      | 3     | `Session` create in `users.start-impersonation`; `User` and `Account` create in `users.invite`                                                                                                                                                                   | Outside the scope (D7)               |
| Raw SQL                       | 4     | `src/features/api-keys/services/commands/api-key-commands.ts:64`; `src/features/users/services/commands/last-admin-guard.ts:11`, `:40`; `src/features/jobs/outbox/insert.ts:78`                                                                                  | Exit (D5)                            |
| `Member` across organizations | 5     | `src/features/users/services/commands/account-write.ts:199`; `src/features/users/services/commands/last-admin-guard.ts:35`, `:41`; `src/features/organizations/services/queries/default-organization-query.ts:9`; `src/shared/lib/auth/impersonation-emit.ts:17` | Exit (D6)                            |
| `Invitation` by id or email   | 3     | `src/features/organizations/services/signup-membership.ts:74`; `src/features/organizations/services/commands/member-commands.ts:22`; `src/shared/lib/auth/signup-decision.ts:57`                                                                                 | Exit (D6)                            |
| Outbox row of a system job    | 1     | `src/features/jobs/outbox/insert.ts:86`                                                                                                                                                                                                                          | Already in an exit; allow exits (D3) |

So 12 sites in GatoJS need a new exit, and 13 are solved by the rules. Reading the code adds four sites the suite does not reach inside a scope:

- `src/features/organizations/services/queries/switchable-organizations-query.ts:19` and `:34`: the organization switcher. The layout runs it after `getOrgContext()`.
- `src/features/jobs/services/queries/jobs-overview-query.ts:115`: names of the organizations of failed jobs.
- `src/features/users/services/commands/invite-user-command.ts:126`: deletes an invitation by id. It can get the filter instead of an exit.

**Forcing the real job scope.** With `runInOrganizationScope` around the body of `runCommand`, 181 of 1736 tests failed in 29 of 145 files. With the recording patch alone, one test failed, because the recording proxy disturbed the test's own proxy; that test passes on clean code. Two failures were not visible in the table above. `jobs.run-now` broke, because a system job cannot be enqueued inside a job scope. For the same reason a queued subscriber of a user event breaks the `users.*` commands.

**Limits of this measurement.** It covers what the integration tests reach. It did not render pages, and it did not run project code. Fourteen commands made a query inside the scope.

## Decisions

No decision here adds a message for the app's users. A refused query becomes the command's existing failure code, which already has `pl` and `en` text. Guard messages are for developers and are in English, like today.

### D1. Reuse the job check or adopt row-level security?

Alternatives:

- (a) Run the job check in requests.
- (b) PostgreSQL row-level security (RLS): the database itself hides rows of other organizations.
- (c) Both now.
- (d) `getOrgContext()` returns a Prisma client bound to the organization (`context.db`).

| Question                      | (a) Job check                          | (b) RLS                                                                              |
| ----------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| Where it runs                 | In the app, on the arguments           | In the database, on the rows                                                         |
| Raw SQL, relation filters     | Cannot read them                       | Covered                                                                              |
| Database setup                | None                                   | A separate role that does not own the tables; the owner skips policies unless forced |
| Each query                    | A check in memory                      | The organization must be set in the same transaction, so single reads need one too   |
| A table a project adds        | Covered by its `organizationId` column | Needs its own policy; a forgotten policy means no protection                         |
| Reads across organizations    | `withoutTenantScope`                   | A second role or connection                                                          |
| Wrong filter                  | An error that names the query          | An empty result, which hides the bug                                                 |
| Foreign key to another tenant | Not seen                               | Not seen: foreign key checks skip policies                                           |

The RLS column is general PostgreSQL behaviour. It was not tested in this repository.

Recommendation: (a), because the code exists, needs no database change, and covers project tables on its own. RLS stays a possible second layer. (d) is precise, but every existing query would have to change, and a query on the plain client would stay unchecked.
Decided by:

### D2. Where is the scope set?

Alternatives:

- (a) `enterWith` inside `getOrgContext()`. Experiment 1 rules it out.
- (b) Two carriers: `run()` where there is a function to wrap, and a `cache()` cell for page renders.
- (c) A wrapper everywhere: `withOrganization(async (context) => …)` in every query, page and handler.
- (d) A map keyed by `await headers()` or by Next.js internal stores.

Recommendation: (b).

| Entry point                                             | How the scope is set                                                                                                       | Work for a project |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Command (`runCommand`, not a self command)              | `runCommand` wraps hooks, `run` and event delivery in `run()`, after the permission check                                  | None               |
| Page, layout, component, `after()` in a page            | `getOrgContext()` writes the organization to the request state that ADR-109 already keeps in `cache()`. The guard reads it | None               |
| Route handler with a session                            | The handler calls `runInRequestOrganization(context, fn)`                                                                  | One wrapper        |
| Route handler with an API key                           | Same, with the organization of the key, after `authenticateApiKey`                                                         | One wrapper        |
| Hand-written server action with an organization context | Same                                                                                                                       | One wrapper        |
| Self command, sign-in, sign-up, `/api/auth/*`, script   | No scope. Today's check stays                                                                                              | None               |

Details:

- The guard cannot import React, because the worker loads it. `src/shared/lib/auth/request-auth.ts` registers a small reader on `globalThis`, as the existing stores do. The worker never loads that file, so it has no reader.
- The cell belongs to the ADR-109 generation. `forgetRequestAuth()` clears it, so a changed session cannot leave an old organization behind.
- The cell is filled only after `getOrgContext()` succeeded. Its own membership query runs without a scope.
- If both carriers are set, `run()` wins.
- **Known weakness.** Layout and page render at the same time. A component that never asks for the context has a scope only if another part of the page has asked already. The root layout in experiment 1 shows this. So a read across organizations on a page needs its exit always, even when it passes without one today.
- Handlers and hand-written actions without the wrapper keep today's check only. An architecture test finds them: every exported function under `src/app/api/` or in a `"use server"` file that takes an organization context must call `runCommand` or `runInRequestOrganization`. The test does not follow branches: a function that calls the wrapper on one branch only passes, and the other branch keeps today's check only.

(c) is the most exact, but every project query would have to change. (d) depends on undocumented behaviour.
Decided by:

### D3. Is a request scope the same thing as a job scope?

Alternatives: (a) one scope for both; (b) a separate request scope with its own rules.
Recommendation: (b).

- `currentOrganizationScope()` keeps its meaning: "inside an organization job". The outbox and mail code that reads it stays unchanged, so `jobs.run-now` and queued user events keep working, and a new job still wakes the worker at once.
- `withoutTenantScope(reason, fn)` works inside a request scope. It still throws inside a job.
- `runInRequestOrganization` throws when a request or job scope of another organization is already active.

Decided by:

### D4. Which rules differ from a job?

Alternatives: (a) exactly the job rules; (b) the job rules with two changes.
Recommendation: (b).

1. **Writes to `User`, `Session` and `Account` are allowed.** They are accounts, not organization data. Commands and better-auth already guard them. Their nested relations are still checked: `user.findUnique({ include: { members: true } })` is refused without a filter on the members.
2. **A to-one relation from an organization's row is allowed** (`invoice` with `include: { customer: true }`). There is no place for a filter. The risk is a foreign key that already points to another organization (D9). A to-many relation still needs its own `where: { organizationId }`.

Decided by:

### D5. Raw SQL in a request

Alternatives: (a) refuse, with `withoutTenantScope` as the exit; (b) allow, with an architecture test that keeps a list; (c) both.
Recommendation: (c). The runtime rule covers code inside a scope. The test covers code that has none. The test requires each raw call outside `src/features/jobs/outbox/` and tests to sit inside `withoutTenantScope`, or to be on a list with a reason.

All raw calls outside test files today:

| Place                                                            | What it does                                    | In a request scope    |
| ---------------------------------------------------------------- | ----------------------------------------------- | --------------------- |
| `src/features/api-keys/services/commands/api-key-commands.ts:64` | Advisory lock per organization                  | yes, needs an exit    |
| `src/features/users/services/commands/last-admin-guard.ts:11`    | Advisory lock on the set of admins              | yes, needs an exit    |
| `src/features/users/services/commands/last-admin-guard.ts:40`    | Locks owner rows in all organizations of a user | yes, needs an exit    |
| `src/features/jobs/outbox/insert.ts:78`                          | `pg_notify` that wakes the worker               | yes, needs an exit    |
| `src/features/jobs/outbox/prune.ts:10`                           | Deletes sent rows                               | no, worker            |
| `src/features/jobs/outbox/relay.ts:131`, `:157`, `:167`, `:179`  | Claims and updates rows                         | no, worker            |
| `src/app/api/healthcheck/route.ts:7`                             | `SELECT 1`                                      | no scope; on the list |
| `src/test/integration/database.ts:34`                            | Empties tables in tests                         | test helper           |

Decided by:

### D6. `Member` and `Invitation`

Alternatives: (a) leave them outside; (b) check them inside a scope; (c) check them everywhere.
Recommendation: (b). Inside a scope the strict check covers them, as in a job. Outside a scope they stay unguarded, because sign-in and invitations look them up by user, id and email.

Queries that pass as they are:

- `src/features/organizations/services/queries/organization-queries.ts:39` (members and invitations through the organization)
- `src/features/users/services/queries/user-account-queries.ts:18` (memberships filtered by organization)
- `src/features/users/services/commands/set-organization-role-command.ts:43` and `:71`
- `src/features/users/services/commands/invite-user-command.ts:64`
- `src/features/organizations/services/commands/member-commands.ts:9`

Queries that need an exit are the eight in experiment 2. `member-commands.ts:22` and `invite-user-command.ts:126` know the organization, so the better fix there is to add the filter.
Decided by:

### D7. better-auth's own queries

better-auth writes sessions, users and members through the shared client, also in the middle of a command or a page render. `getSession` can refresh a session during a render.

Alternatives: (a) the same client, with exceptions by model; (b) a second extended client over the same connection pool, without the request scope; (c) `withoutTenantScope` around every `auth.api` call.
Recommendation: (b), passed to `prismaAdapter`. Today's check stays on it. (a) would refuse better-auth's `Member` lookups by user. (c) is easy to forget, and it would also switch the check off in our hooks. Our own code in better-auth hooks uses the normal client and has its exits from D6.
Decided by:

### D8. Service mode, switching, and reads across organizations

- **Service mode.** The scope is the organization the superadmin entered, the same `organizationId` the context returns. No special rule. The confirmation check stays.
- **Switching in another tab.** A request reads its organization once and keeps it. The next request sees the new one. The existing confirmation check already refuses a write from a stale tab. The scope adds a second barrier: a query that still carries the old organization's id is refused.
- **Switching in this request.** `src/features/organizations/services/commands/enter-organization-command.ts` and `src/features/organizations/services/commands/accept-invitation-command.ts` read the session, not the organization context, so they have no scope. They stay as they are.
- **A request that needs two organizations.** It uses `withoutTenantScope` with a reason and filters by itself. Nesting two scopes is an error.

Code that reads across organizations today:

| Group                                   | Places                                                                                                                                                                                                                                                                                                                                                               | After the change                                              |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Organization switcher                   | `src/features/organizations/services/queries/switchable-organizations-query.ts:19`, `:34`                                                                                                                                                                                                                                                                            | New exit                                                      |
| Entering                                | `src/features/organizations/services/organization-access.ts:10`, `:16`; `src/features/organizations/services/service-mode-entry.ts:22`                                                                                                                                                                                                                               | No scope                                                      |
| Admin pages                             | `src/features/jobs/services/queries/jobs-overview-query.ts:88`, `:115`; `src/features/jobs/outbox/stats.ts:20`, `:25`, `:31`                                                                                                                                                                                                                                         | `:115` gets an exit, the others have one                      |
| Account administration                  | `src/features/users/services/queries/user-account-queries.ts:18`; the `users.*` commands in experiment 2                                                                                                                                                                                                                                                             | D4 and D6                                                     |
| Sign-in and sign-up                     | `src/features/organizations/services/queries/default-organization-query.ts:9`, `:37`; `src/features/organizations/services/signup-membership.ts:74`, `:109`; `src/shared/lib/auth/signup-decision.ts:57`; `src/shared/lib/auth/magic-link-eligibility.ts:43`; `src/shared/lib/auth/magic-link-invitation-hint.ts:23`; `src/shared/lib/auth/signup-undo.ts:22`, `:31` | No scope, except the ones a command reaches (D6)              |
| Lookup before the organization is known | `src/features/api-keys/services/authenticate-api-key.ts:58`; `src/features/uploads/services/read-upload.ts:63`                                                                                                                                                                                                                                                       | Already in an exit                                            |
| Self commands                           | `src/features/account/services/commands/update-account-name-command.ts:23`                                                                                                                                                                                                                                                                                           | No scope                                                      |
| Scripts                                 | `scripts/lib/admin-create.ts:200`, `:205`, `:220`, `:230`; `scripts/lib/admin-remove.ts:54`; `src/shared/lib/modules/setup.ts:157`, `:178`                                                                                                                                                                                                                           | No scope                                                      |
| Setup hooks                             | `src/shared/lib/modules/setup.ts:64`, `:75`                                                                                                                                                                                                                                                                                                                          | No scope: they run after better-auth created the organization |
| Subscribers in a request                | `src/features/users/subscribers.ts:30`, `:41`, `:57`, `:62`; `src/features/audit-logs/services/write-audit-log.ts:16`, `:32`                                                                                                                                                                                                                                         | Pass: they use the event's organization                       |
| System jobs                             | `src/features/audit-logs/services/jobs/dispatch-audit-log-pruning.ts:9`; `src/features/uploads/services/jobs/dispatch-orphan-cleanup.ts:79`, `:115`; `src/features/jobs/runtime/organization-schedules.ts:70`                                                                                                                                                        | No scope                                                      |

The eight calls to `withoutTenantScope` today: `src/features/uploads/services/read-upload.ts:61`, `src/features/api-keys/services/authenticate-api-key.ts:57`, `src/features/jobs/outbox/prune.ts:27`, `src/features/jobs/outbox/stats.ts:16`, `src/features/jobs/outbox/insert.ts:135`, `src/features/jobs/runtime/organization-schedules.ts:69`, `src/features/jobs/services/queries/jobs-overview-query.ts:86`, `src/shared/lib/modules/setup.ts:175`.

A subscriber of a user event that runs inside an organization command also runs in that command's scope. If it looks up all organizations of the user, it needs an exit. The docs must say so.
Decided by:

### D9. Relation filters inside `where`, and other blind spots

These shapes were run through the job check:

| Query, in the scope of organization A                                                        | Result                 |
| -------------------------------------------------------------------------------------------- | ---------------------- |
| `where: { organizationId: A, customer: { organizationId: B } }`                              | passes                 |
| `member`: `where: { organizationId: A, user: { members: { some: { organizationId: B } } } }` | passes                 |
| A child model without `organizationId`, by its id                                            | passes                 |
| The same child, `where: { invoice: { organizationId: B } }`                                  | passes                 |
| `create` with `customerId` of a row in B                                                     | passes                 |
| `create` with `customer: { connect: { id } }`                                                | refused                |
| `create` with `customer: { connect: { id, organizationId: A } }`                             | passes                 |
| `include: { customer: true }`                                                                | refused (D4 allows it) |

The first two return only rows of A. They can still reveal whether something exists in B. The next two are worse: rows of B can be returned, because the model has no `organizationId`.

Alternatives: (a) leave relation filters unchecked and document it; (b) refuse a relation filter that names another organization; (c) require every relation filter on an organization model to name the organization.
Recommendation: (b). It catches a wrong id and asks nothing of correct queries. For the rest, the docs keep two rules: every domain table has `organizationId` (ADR-07), and a foreign key between organization tables should be composite (`organizationId, customerId`), so the database refuses a link across organizations. The two-organization isolation test stays mandatory.
Decided by:

### D10. Upgrade path for existing projects

Alternatives: (a) an error at once; (b) a warning first, then an error; (c) off until a project turns it on.
Recommendation: (b).

- A new key in `src/gato.config.ts`: `security.requestTenantGuard: "warn" | "error"`.
- New projects get `"error"` from `create-gato-app`. The GatoJS repository uses `"error"` from the first day.
- An existing project without the key gets `"warn"` in the first release. A later release makes `"error"` the default. The release note of that one has a `BREAKING CHANGE:` footer.
- `"warn"` affects only the new rules. A query without a filter still throws, as today.
- A warning is `logger.warn` with the model, operation, rule and call site, once per process for the same model, operation and rule. It never holds argument values. The dev console records it next to the refusals it shows today.
- A project finds its violations in three steps: set `"error"` locally, run its integration tests, click through its pages with the dev console open. The architecture tests of D2 and D5 list handlers, actions and raw SQL.
- This is a core minor version. No generated file, region or state field changes, so `gatoFormat` stays at 23.

In `"warn"` mode production is as safe as today, not safer. That is the price of not breaking a customer's page on update.
Decided by:

### D11. Cost of the check

Measured on this machine, which was busy, so treat it as an order of magnitude.

| Query                                            | Today's check | Strict check |
| ------------------------------------------------ | ------------- | ------------ |
| `AuditLog.findMany` with an `include`            | 0.04 µs       | 0.59 µs      |
| `Organization.findUnique` with members and users | 0.16 µs       | 1.01 µs      |
| `createMany` with 1000 rows                      | 22 µs         | 416 µs       |

A whole `AuditLog.findMany` on an empty result against a local database took 256 to 316 µs without the scope and 250 to 287 µs with it. The difference is noise. The cost of reading the `cache()` cell was not measured.
Recommendation: no cache of results and no sampling; accept the cost.
Decided by:

## Implementation outline

Size is the amount of change: S is up to about 5 files, M about 5 to 15, L more. Each task has its tests written first.

| Task | Content                                                                                                                                                                  | Size | Needs                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ----------------------------- |
| T1   | Request scope store, `runInRequestOrganization`, exits allowed in it, request rules in the check (D3, D4), relation filters (D9), messages that say how to fix the query | M    | none                          |
| T2   | `security.requestTenantGuard`, warn mode, log entry, dev console record                                                                                                  | M    | T1                            |
| T3   | Exits and filters in GatoJS: the 12 sites and the four found by reading; the client for better-auth (D7)                                                                 | M    | T1                            |
| T4   | Scope in `runCommand`; the full integration suite green with `"error"`                                                                                                   | M    | T2, T3                        |
| T5   | The `cache()` cell in `getOrgContext()`, the reader on `globalThis`, a test in a real Next.js build, because Vitest only imitates `cache()`                              | M    | T2, T3                        |
| T6   | Wrappers in the three route handlers and two actions; architecture tests for handlers, actions and raw SQL                                                               | M    | T1                            |
| T7   | `create-gato-app` seed, `AGENTS.md`, the `gato-new-module`, `gato-code-review` and `gato-security-review` skills, documentation pages, upgrade note, the ADR             | M    | T4, T5, T6                    |
| T8   | A later release: `"error"` by default                                                                                                                                    | S    | T7 and one release in between |

`src/shared/lib/tenant-scope/`, `src/shared/lib/auth/` and `src/shared/lib/commands/` are critical files, so T1 to T5 include mutation tests.

## What the ADR would say

One new ADR amends ADR-51 and ADR-75:

- Inside a request scope the guard checks the value of the filter, nested reads and writes, `Member`, `Invitation` and raw SQL. This replaces the ADR-51 text that leaves them outside. Outside a scope ADR-51 stays.
- ADR-75's line "Requests do not set the scope" no longer holds. Job rules do not change.
- A request scope and a job scope are different. `withoutTenantScope` is allowed in the first and refused in the second.
- Two carriers: `run()` for commands, handlers and actions; the ADR-109 `cache()` cell for renders. `enterWith` is rejected, with the results of experiment 1.
- The differences from a job: account writes and to-one relations.
- better-auth has its own client without the request scope.
- RLS is rejected for now, with the comparison from D1.
- Known gaps: plain foreign keys, child tables without `organizationId`, components that render before the context is known.
- Corrections of old text: raw SQL is already refused in jobs (ADR-75), and `withoutTenantScope` has eight callers, not two (ADR-51).

## Not verified

- Pages of the real app were not rendered with the check on. The sites on pages come from reading the code.
- No project outside this repository was checked. The to-one finding comes from a made-up model of invoices and customers.
- The second better-auth client over the same pool (D7) was not built.
- The `cache()` cell was tested in a throwaway app, not with the real Prisma client.
- `use cache` was not tested. The docs say the cell is empty there, so such a function would get today's check only.
- RLS was not tried.

## Open questions

1. [accepted 2026-12-22] Reuse the job check now and leave RLS for later (D1)? Recommendation: yes. It needs no database change and covers project tables without extra work.
2. [accepted 2026-12-22] Warn first in existing projects, and make it an error in a later release (D10)? Recommendation: yes. New projects and GatoJS itself start with an error.
3. [accepted 2026-12-22] Allow a to-one relation such as `include: { customer: true }` in requests, although a bad foreign key could show a row of another organization (D4)? Recommendation: yes. Otherwise most project pages would need an exit, and exits would stop meaning anything.
4. [accepted 2026-12-22] Refuse raw SQL in a request scope, with `withoutTenantScope` as the exit, plus an architecture test (D5)? Recommendation: yes. Four places in GatoJS change.
5. [accepted 2026-12-22] Accept that hand-written handlers and actions need one wrapper, found by an architecture test (D2)? Recommendation: yes. Next.js offers no documented way to do it for them.
