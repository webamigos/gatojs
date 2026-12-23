# Tenant guard in requests: plan

Spec: [`2026-12-22-tenant-guard-in-requests.md`](../specs/2026-12-22-tenant-guard-in-requests.md), accepted by the owner on 2026-12-22 with every recommended answer (D1 to D11, open questions 1 to 5). This plan does not reopen them. Where the code says something else than the spec, see "Where the spec and the code differ". Base when written: `main` at `2fc468a2` (GatoJS 0.128.1, core 0.79.1, `api-keys` 0.9.1, `uploads` 0.11.1, `jobs` 0.14.1, `gatoFormat` 23, latest ADR 109, ADR 106 reserved by webhooks). Task mode: strict (the GatoJS repository has `gato/gato.json`; check with `npm run task:mode`).

Integration branch: `feat/tenant-guard`, created from `origin/main` before T1. Every task is one branch and one PR into it. Versions are bumped once, in T8, which opens the PR to `main`. T9 and T10 come after that merge.

**Order with webhooks:** merge `feat/webhooks` to `main` first and start T3 to T6 after it. T1 and T2 can start now. The reasons are in "Overlap with feat/webhooks".

## Who this plan is for

A developer new to the repository should be able to take any task. Read in this order: the spec's "Brief" and "Main findings", `AGENTS.md` ("Data and organizations", "Tests that try to break the code"), "How the guard works" below, then the task. Skills: `.agents/skills/gato-task/SKILL.md` (how a task runs), `.agents/skills/gato-ship/SKILL.md` (task to PR), `.agents/skills/gato-security-review/SKILL.md` (T1, T3 to T6, T8).

Why this work exists: every domain row belongs to an organization, and one wrong filter shows a customer someone else's data. Today a request is refused only when the filter is missing. After this plan a request is also refused when the filter names another organization, in nested reads and writes, on `Member` and `Invitation`, and for raw SQL.

## How the guard works

Terms used in every task:

- **Guard:** a Prisma extension that sees every query before the database does (`src/shared/lib/tenant-scope/tenant-scope-extension.ts`, `guardTenantQuery` at `:109`, `guardRawQuery` at `:138`).
- **Today's check:** a query on a model with `organizationId` must have some organization filter (`isTenantScopeSatisfied`, `src/shared/lib/tenant-scope/tenant-scope.ts:172`). `Member` and `Invitation` are outside it (`:15`).
- **Job scope:** set by `runInOrganizationScope` (`organization-scope.ts:24`) for organization jobs. Inside it the **strict check** runs (`isModelQueryWithinOrganization`, `organization-scope-check.ts:476`), raw SQL is refused and there is no exit. This plan does not change it.
- **Request scope (new):** the organization of the current request. Two carriers: `runInRequestOrganization(context, fn)` around a function, and a React `cache()` cell for page renders. If both are set, the function wins.
- **Exit:** `withoutTenantScope(reason, fn)` (`tenant-scope-extension.ts:44`).

The guard's order after T1 and T2:

1. A job scope is active: job rules, as today.
2. An exit is active: today's behaviour of an exit.
3. A request scope is active: strict check with the request rules. A violation throws in `"error"` mode. In `"warn"` mode it logs and goes on to step 4.
4. Today's check.

An organization scope entered inside an exit ends that exit for its function. A job scope already works like this, because the guard reads it first (`tenant-scope-extension.ts:117`).

## Where the spec and the code differ

Checked in the code on `2fc468a2`. "Probe" means a throwaway script that ran against the installed Prisma 7.10.1 client; it opened no database connection. None of these changes a decision of the spec.

| #   | The spec says                                                                                     | The code says                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | This plan does                                                                                                                                                                                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | D8: event subscribers in a request pass, because they use the event's organization                | Not for impersonation. `users.start-impersonation` runs in the admin's organization, and better-auth's session hook emits `users.impersonation-started` for the **target's** organization (`src/shared/lib/auth/index.ts:399`, `src/shared/lib/auth/impersonation-events.ts:47`). If the two differ, the audit row (`src/features/audit-logs/services/write-audit-log.ts:32`), the notice (`src/features/users/subscribers.ts:62`) and any queued subscriber are refused. The bus and `trackAudit` log and swallow the error (`src/shared/lib/events/event-bus.ts:457`, `src/shared/lib/audit.ts:90`), so **the audit row of an impersonation would vanish and the command would still succeed**. The suite cannot see it: its two-organization tests register no audit sink and only a recording subscriber (`start-impersonation-command-events.integration.test.ts`, the registry mock) | T3 emits that event inside an exit and the scope of the event's organization, with a test that uses the real audit subscriber                                                                                                                                                                                                             |
| C2  | D4: allow a to-one relation                                                                       | The guard cannot tell to-one from to-many. The runtime data model has only `name`, `kind`, `type`, `relationName` and `dbName` for a field, no `isList` (`src/generated/prisma/internal/class.ts` after `prisma generate`; probe)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | T1 reads it from the schema text the client carries (`_engineConfig.inlineSchema`). Probe: all 38 relation fields found, 20 to-one and 18 to-many. An unknown field counts as to-many, so it is refused. `_engineConfig` is internal to Prisma, like `_runtimeDataModel`, which the guard already reads (`tenant-scope-extension.ts:164`) |
| C3  | D10: the warning holds the call site                                                              | In production there is none. Prisma records it only when `errorFormat` is not `"minimal"`, and `src/shared/lib/prisma.ts:41` sets `"minimal"` outside development. The stack seen by the extension holds Prisma frames only, because queries are lazy (probe)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `callSite` is filled in development and `null` elsewhere. Changing `errorFormat` would capture a stack on every production query, so the plan does not. The dev console path of D10 keeps working                                                                                                                                         |
| C4  | D2: a file under `src/app/api/` or with `"use server"` that takes a context must call the wrapper | Both uploads routes take the context two files away, in `src/features/uploads/services/api-org-context.ts:22`. A check of single files would miss them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | T6 follows imports inside `src/features/`. A trial script found exactly the five entry points the spec names                                                                                                                                                                                                                              |
| C5  | Outline: T6 needs only T1                                                                         | The raw SQL test fails until T3 has added the exits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | T6 depends on T1 and T3                                                                                                                                                                                                                                                                                                                   |
| C6  | Outline T7: a `create-gato-app` seed                                                              | `create-gato-app` holds no copy of the config. A new project gets the repository's own `src/gato.config.ts` (`seedFiles` in `gato/gato.json`), and `gato-config-seed.test.ts:17` requires it to be `{}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | One line in `src/gato.config.ts` gives both the repository and new projects `"error"`. It moves to T2 and the test changes there. The `create-gato-app` package does not change                                                                                                                                                           |
| C7  | D2: one small reader on `globalThis`                                                              | The production server can hold several copies of a module (the WHY comments in `organization-scope.ts:7` and `tenant-scope-extension.ts:29`). Each copy would have its own `cache()` cell, and one reader would see only one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The reader is a set on `globalThis`. Every copy adds its own, and the guard takes the first organization found                                                                                                                                                                                                                            |
| C8  | D9: GatoJS has no to-one relation between organization models                                     | True on `main`. No longer true with webhooks: `WebhookDelivery.endpoint` and others (`prisma/schema/webhooks.prisma` on `feat/webhooks-t6-module`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Good: T1's rule gets a real case. T4 tests it if webhooks is merged                                                                                                                                                                                                                                                                       |

Two small limits follow from D4 and stay:

- A child model without `organizationId` that includes its parent (`invoiceLine` with `include: { invoice: true }`) is refused. The spec allows to-one only "from an organization's row". The fix for the author is to query from the parent.
- `src/features/organizations/services/queries/default-organization-query.ts:37` reads the oldest organization for a superadmin. It sits in the same function as `:9`, so T3 puts the whole function in one exit.

## Overlap with feat/webhooks

Compared with `feat/webhooks` at `9f091f6c`, `feat/webhooks-t6-module` at `202f779b` and `feat/webhooks-t6b-outbound-hardening` at `a8f578cd`.

| Area                                                               | Webhooks                                                    | This plan                                                                                              | Conflict                                                          |
| ------------------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `src/shared/lib/tenant-scope/`                                     | no change                                                   | T1, T2                                                                                                 | none                                                              |
| `src/shared/lib/commands/run-command.ts`                           | only its tests change                                       | T4                                                                                                     | none in code                                                      |
| `src/shared/lib/events/event-bus.ts`                               | event `id` and `occurredAt`                                 | no change                                                                                              | none in code. Fan-out of webhook events needs C1 fixed            |
| `src/shared/lib/modules/gato-config-security.ts`                   | adds `outbound` to `GatoSecurity` and to `securityProblems` | T2 adds `requestTenantGuard` to the same two places                                                    | small, by hand: keep both                                         |
| `src/shared/lib/devtools/kinds.ts`                                 | `EventEntryData.id`                                         | T2, `TenantScopeEntryData`                                                                             | different lines                                                   |
| `src/features/uploads/services/commands/create-upload.ts`          | the write moved into a transaction that also emits          | T6 wraps the same function                                                                             | **real conflict**                                                 |
| `src/features/webhooks/services/commands/endpoint-commands.ts:116` | raw advisory lock inside a command                          | `lockForOrganization` (T1), no exit needed                                                             | none                                                              |
| `mutation-gate.json`                                               | two new critical folders                                    | no new folder: tenant-scope, auth and commands are already critical. A human may add `allowed` entries | small                                                             |
| `AGENTS.md`, skills, `docs/adrs/README.md`                         | webhooks T9                                                 | T7                                                                                                     | small, text. `AGENTS.md` has 30 089 of 31 744 allowed bytes today |
| Versions                                                           | webhooks T10                                                | T8                                                                                                     | take the next free numbers                                        |

Recommended order: webhooks merges first, then `main` is merged into `feat/tenant-guard` before T3. The webhooks lock needs no exit, it goes through `lockForOrganization` (T1), and T4's full run covers webhooks code. T1 and T2 do not have to wait.

The other order also works, at a price: `feat/webhooks` would have to add its own exit, repeat its integration run with the scope on, and resolve `create-upload.ts`.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`. Every surviving mutant in a changed line is killed, justified as equivalent, or message text.
4. Gates, as listed in each task. Integration tests set `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL` to the agent's own containers.

Tests of the guard ship to projects, and a project may run in `"warn"`. So a test that depends on the mode mocks `@/gato.config` and never relies on the repository's own setting.

## Messages and locale

Users of the app get no new message: a refused query becomes the command's existing failure code. Guard messages are for developers and are in English. The dev console gets one label, in `src/features/devtools/client/messages/{pl,en}.json`:

| Key                     | pl          | en      |
| ----------------------- | ----------- | ------- |
| `database.badge.warned` | ostrzeżenie | warning |

Developer messages, asserted as literals (`<query>` is for example `invoice.findMany`):

| Case                                     | Text                                                                                                                                                                             |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wrong or missing organization in a scope | `<query> is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).` |
| Raw SQL in a scope                       | `$queryRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.`                                            |
| Second organization without an exit      | `runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.`                                                                              |
| Blank id                                 | `runInRequestOrganization needs an organization id`                                                                                                                              |
| Wrong config value                       | `security.requestTenantGuard: must be "warn" or "error": strict`                                                                                                                 |

## Waves

| Wave            | Tasks      | Notes                                                                                                               |
| --------------- | ---------- | ------------------------------------------------------------------------------------------------------------------- |
| 1               | T1         | everything needs it                                                                                                 |
| 2               | T2, T3     | T2 edits the guard, config and dev console; T3 edits features, auth and `prisma.ts`. T3 after webhooks is on `main` |
| 3               | T4, T5, T6 | separate files: `run-command.ts`; `request-auth.ts` and `org-context.ts`; routes, actions and architecture tests    |
| 4               | T7         | ADR, `AGENTS.md`, skills                                                                                            |
| 5               | T8         | versions, reviews, PR to `main`                                                                                     |
| after the merge | T9         | gatojs-docs                                                                                                         |
| a later release | T10        | `"error"` by default                                                                                                |

## Task table

Estimates are working days of one developer, review included.

| Task | Title                                                 | Branch                            | Depends on                                         | Who                        | Estimate | Status |
| ---- | ----------------------------------------------------- | --------------------------------- | -------------------------------------------------- | -------------------------- | -------- | ------ |
| T1   | Request scope and request rules                       | `feat/tenant-guard-t1-scope`      | none                                               | senior                     | 2.5 days | done   |
| T2   | `security.requestTenantGuard`: warn or error          | `feat/tenant-guard-t2-mode`       | T1                                                 | senior                     | 1.5 days | done   |
| T3   | Exits and filters in GatoJS, a client for better-auth | `feat/tenant-guard-t3-exits`      | T1, webhooks on `main`                             | senior                     | 2.5 days | done   |
| T4   | Commands run in the scope                             | `feat/tenant-guard-t4-commands`   | T2, T3                                             | senior                     | 1 day    | done   |
| T5   | Page renders get the scope                            | `feat/tenant-guard-t5-renders`    | T2, T3                                             | senior                     | 2 days   | done   |
| T6   | Handlers, hand-written actions, architecture tests    | `feat/tenant-guard-t6-entries`    | T1, T3                                             | senior with junior pairing | 2.5 days | done   |
| T7   | ADR, `AGENTS.md`, skills                              | `docs/tenant-guard-t7-adr`        | T4, T5, T6                                         | junior with senior review  | 1 day    | done   |
| T8   | Versions, reviews, PR to `main`                       | `chore/tenant-guard-t8-release`   | T1 to T7                                           | junior with senior review  | 0.5 day  | done   |
| T9   | gatojs-docs                                           | (other repository)                | T8 merged                                          | junior                     | 0.5 day  | todo   |
| T10  | `"error"` by default                                  | `feat/tenant-guard-default-error` | T8, then at least one minor release and four weeks | senior                     | 0.5 day  | todo   |

Total: 14.5 days for one developer. Critical path to the release: T1, T3, T6, T7, T8 (9 days). T1 to T7 match the spec's outline; T8 and T9 split its T7; T10 is its T8.

## T1. Request scope and request rules

**Branch:** `feat/tenant-guard-t1-scope` · Depends on: none · Status: done · Who: senior · Estimate: 2.5 days

Why: the job check cannot run in requests as it is. It refuses every account write and every `include` of a to-one relation (spec, experiment 2). This task adds the second scope and its rules. Nothing sets the scope yet, so the app behaves as before. Spec D3, D4, D5, D6, D9; C2 and C7 above.

Versions: none (integration branch).

Seams:

- `src/shared/lib/tenant-scope/request-organization.ts` (new, no React or Next import: the worker loads this folder):
  - `export interface RequestOrganization { organizationId: string }`. `OrgContext` and `ApiKeyContext` both fit.
  - `export async function runInRequestOrganization<T>(context: RequestOrganization, fn: () => Promise<T>): Promise<T>`. It awaits `fn` inside `run()`, because Prisma queries are lazy (as `organization-scope.ts:37`).
  - `export function currentRequestOrganization(): string | undefined`: the function carrier first, then the readers; `undefined` inside an exit.
  - `export function registerRequestOrganizationReader(reader: () => string | undefined): void` (C7).
  - The stores live on `globalThis` under `Symbol.for("gatojs.request-organization")` and `Symbol.for("gatojs.request-organization.readers")`.
- `src/shared/lib/tenant-scope/tenant-scope-bypass.ts` (new): the bypass store moves here from `tenant-scope-extension.ts:21-42`, with the same `Symbol.for("gatojs.tenant-scope.bypass")` key, so the two files do not import each other. `withoutTenantScope` stays exported from `tenant-scope-extension.ts`.
- `src/shared/lib/tenant-scope/relation-cardinality.ts` (new): `export function withRelationCardinality(dataModel: ScopeDataModel, inlineSchema: string): ScopeDataModel` sets `isList` on every field of kind `object`.
- `src/shared/lib/tenant-scope/organization-scope-check.ts`: `ScopeField` gets `isList?: boolean`; `export type ScopeRules = "job" | "request"`; `isModelQueryWithinOrganization(dataModel, model, operation, args, organizationId, rules: ScopeRules = "job")`. Request rules:
  - `User`, `Session` and `Account` can be written; their nested relations are still checked.
  - A to-one relation (`isList === false`) from a model with `organizationId` to another one needs no filter. What it includes is still checked.
  - Every relation filter inside any `where` (top level, nested reads, nested writes, inside `AND`, `OR`, `NOT`, `is`, `isNot`, `some`, `every`, `none`) that uses `organizationId`, or `id` of `Organization`, must be pinned to the scope. A relation filter without them passes.
- `src/shared/lib/tenant-scope/tenant-scope.ts`: `TenantScopeViolation` gets `"outside-request-organization"` and `"raw-query-in-request"`, with the texts above.
- `src/shared/lib/tenant-scope/tenant-scope-extension.ts`: steps 1 to 4 of "How the guard works", always in error mode until T2. When today's check fails too, the error keeps today's reason `"missing-organization-filter"` and its text, which is more precise. New `export const authTenantScopeExtension`: the same extension without step 3, for T3.
- `src/shared/lib/tenant-scope/index.ts`: also exports `runInRequestOrganization`.

### Behaviors

Fixture: `SCOPE_DATA_MODEL` plus `Customer` (`organizationId`, `invoices` list), `Invoice` (`organizationId`, `customer` to-one, `lines` list) and `InvoiceLine` (no `organizationId`, `invoice` to-one). The scope is `org-a` unless stated. "Runs" means the query callback is called once with the same arguments; "refused" means `TenantScopeError` and zero calls.

1. `invoice.findMany` with `where: { organizationId: "org-a" }` -> runs. With `"org-b"` -> refused: `invoice.findMany is outside the organization of this request. Filter by the organizationId of the organization context, also in nested relations, or use withoutTenantScope(reason, …).`
2. `invoice.findMany` with `{}` -> refused with today's text: `Query Invoice.findMany has no organizationId filter. Add an organization filter or use withoutTenantScope(reason, …).`
3. `invoice.create` with `data.organizationId: "org-b"` -> refused. `createMany` with rows of `"org-a"` and `"org-b"` -> refused.
4. `invoice.findMany`, own organization, `include: { customer: true }` -> runs. With `include: { customer: { include: { invoices: true } } }` -> refused. With `invoices: { where: { organizationId: "org-a" } }` there -> runs.
5. `customer.findMany`, own organization, `include: { invoices: true }` -> refused.
6. The query of behavior 4 with `isList` missing on `customer` -> refused.
7. `invoiceLine.findMany` with `where: { invoice: { organizationId: "org-a" } }` -> runs; the same with `include: { invoice: true }` -> refused.
8. `user.update({ where: { id: "u-1" }, data: { name: "X" } })`, `session.deleteMany({ where: { userId: "u-1" } })` and `account.create({ data: { userId: "u-1" } })` -> run. `user.update` with `data: { members: { create: { organizationId: "org-b", role: "member" } } }` -> refused.
9. `user.findUnique` with `include: { members: true }` -> refused; with `members: { where: { organizationId: "org-a" } }` -> runs.
10. `member.findMany({ where: { userId: "u-1" } })` and `invitation.delete({ where: { id: "i-1" } })` -> refused; with `organizationId: "org-a"` added -> run.
11. Relation filters next to `organizationId: "org-a"` on `invoice`: `customer: { organizationId: "org-b" }`, `customer: { is: { organizationId: "org-b" } }`, `OR: [{ customer: { organizationId: "org-b" } }]`, `NOT: { customer: { organizationId: "org-b" } }`, `customer: { organizationId: { not: "org-a" } }`, `customer: { organizationId: { in: ["org-a", "org-b"] } }`, `organization: { id: "org-b" }` -> each refused. `customer: { organizationId: "org-a" }`, `customer: { name: "Acme" }`, `customer: { is: null }` -> each runs.
12. `member.findMany` with `where: { organizationId: "org-a", user: { members: { some: { organizationId: "org-b" } } } }` -> refused. `invoiceLine.findMany` with `where: { invoice: { organizationId: "org-b" } }` -> refused.
13. `$queryRaw`, `$executeRaw`, `$queryRawUnsafe`, `$executeRawUnsafe` -> each refused; for the first: `$queryRaw is not allowed inside an organization request. Use withoutTenantScope(reason, …) and filter by organizationId in the SQL.` Without a scope -> each runs.
14. `withoutTenantScope("compare", …)` in the scope: `member.findMany({ where: { userId: "u-1" } })` and `$queryRaw` -> run. The same `member.findMany` right after the exit -> refused.
15. In the scope of `org-a`, `withoutTenantScope("event of another organization", () => runInRequestOrganization({ organizationId: "org-b" }, …))`: a query for `org-b` -> runs; for `org-a` -> refused.
16. `runInRequestOrganization({ organizationId: "org-b" }, fn)` directly inside `org-a`, or inside a job scope of `org-a` -> throws `runInRequestOrganization cannot switch the organization. Use withoutTenantScope(reason, …) first.`; `fn` is not called. With `"org-a"` -> runs `fn` and returns its value. With `" "` -> throws `runInRequestOrganization needs an organization id`.
17. Two readers registered, the first returning `undefined` and the second `"org-a"` -> `currentRequestOrganization()` is `"org-a"`. The same with `runInRequestOrganization({ organizationId: "org-a" }, …)` and a reader returning `undefined` -> `"org-a"`. No reader and no `run` -> `undefined`.
18. 50 parallel `runInRequestOrganization` calls, half for `org-a` and half for `org-b`, each awaiting 1 ms before its query -> each query sees its own organization. After `fn` throws -> no scope is left.
19. Job scope of `org-a`: behavior 4's first query -> refused with `invoice.findMany outside job organization`; `user.update` of behavior 8 -> refused with `user.update outside job organization`; `withoutTenantScope` -> throws `withoutTenantScope is not allowed in an organization job`. `currentOrganizationScope()` inside a request scope -> `undefined`.
20. `withRelationCardinality` with the schema text `model Invoice {\n  customer Customer? @relation(fields: [customerId], references: [id])\n  lines InvoiceLine[]\n}` -> `customer.isList` is `false`, `lines.isList` is `true`. A commented line `// customer Customer[]` before it changes nothing. A relation that is not in the text -> no `isList`.
21. With the real generated client, every field of kind `object` has a boolean `isList`; `Organization.members` is `true`, `Member.organization` is `false`.
22. `authTenantScopeExtension` in the scope: `member.findMany({ where: { userId: "u-1" } })` -> runs; `invoice.findMany({})` -> refused with the text of behavior 2; in a job scope -> refused by the job rules.
23. Two copies of the module (`vi.resetModules()` between imports, as in `tenant-scope-shared-store.test.ts`): a scope set through one copy is seen by the guard of the other.

Added after the test review (2026-12-22):

24. A negated relation filter on an organization is refused, also with the scope's own id, because it means "every other organization": `customer: { NOT: { organizationId: "org-a" } }`, `customer: { isNot: { organizationId: "org-a" } }`, `NOT: { customer: { organizationId: "org-a" } }` next to `organizationId: "org-a"` -> each refused. `NOT: { customer: { name: "Acme" } }` -> runs. `invoices: { none: { organizationId: "org-a" } }` on a `customer` of `org-a` -> runs.
25. `customer: { OR: [{ organizationId: "org-a" }, { name: "x" }] }` next to `organizationId: "org-a"` -> runs: a relation filter without an organization passes too. With `"org-b"` in it -> refused.
26. A job scope of `org-b` entered inside a request scope of `org-a` follows the job rules for `org-b`; after it the request scope of `org-a` holds again.
27. `lockForOrganization(tx, "org-a", name)` in the request scope of `org-a` runs without an exit; for `"org-b"` it is refused. The ADR (T7) names it as the second exception for raw SQL, and T3 adds no exit where the code already uses it.

Added after the security review (2026-12-22). Behaviors 28, 29 and 32 are request rules only; the job rules change only as in behavior 34.

28. An organization's lists need no filter only on the query's root row, pinned to the scope's own `id`, and only when the listed model has one relation to `Organization`. An organization reached through a relation, and a model with two relations to `Organization`, need a pinned `where`: `invoice` -> `customer` -> `organization: { select: { members: true } }`, `partnerLink` -> `partner: { include: { members: true } }` and `organization.findUnique` of `org-a` with `include: { partnerOf: true }` -> each refused; each with `where: { organizationId: "org-a" }` on the list -> runs. `organization.findUnique` of `org-a` with `include: { members: true }` -> runs.
29. A nested `connect`, `create` or `connectOrCreate` that can detach an existing organization row through a one-to-one relation is refused, like `set`. From a row without an organization: `user.update` (also the update of an `upsert`) with `data: { profile: { connect: { id: "p-1", organizationId: "org-a" } } }` -> refused; the same in `user.create` -> runs. From the row with the foreign key: `profile.create` or `profile.update` with `user: { connect: { id: "u-1" } }` or `connectOrCreate` -> refused, because Prisma first clears `userId` on the profile that has it, also one of `org-b` (checked on Postgres with Prisma 7.10.1); `userId: "u-1"` -> runs, because the unique key refuses a taken user. One-to-many relations, and one-to-one relations between two organization models, keep their rules.
30. `$queryRawTyped` is refused in a request scope and in a job scope with the texts of `$queryRaw`; inside an exit and without a scope -> runs.
31. Comments are removed before the schema text is read, so a field in a comment counts for nothing. A comment sign inside a string, such as `@default("/*")`, starts no comment.
32. `every`, `some`, `none`, `is` and `isNot` in a relation filter are operators, also when the target model has a field with that name.

Added after the second security review (2026-12-22). They narrow behaviors 28, 29 and 32.

33. A relation to `Organization` is the organization's own only when its foreign key is exactly `[organizationId]`. Another key, a key of two fields, a many-to-many relation and a relation the schema text does not describe do not count. This is added to the relation count of behavior 28 and holds for reads and writes, from both sides. `organization.findUnique` of `org-a` with `include: { referrals: true }`, where `partnerId` is the model's only relation to `Organization` -> refused; with `where: { organizationId: "org-a" }` on the list -> runs. `organization.update` of `org-a` with `referrals: { set: [] }`, a many-to-many `labels: { set: [] }`, or a one-to-one `heldSlot` (key `holderId`) with `connect`, `create` or `connectOrCreate`, and `slot.update` with `holder: { connect: { id: "org-a" } }` -> refused, also for own rows, because the row that loses the key can belong to `org-b`. The same writes through `organizationId` (`members: { set: [...] }`, a one-to-one `dataKey`), and `connect` or `create` of an own row in a list by another key -> run.
34. Job rules (accepted by the owner): in a job, the lists and one-to-one relations of models with `organizationId` below an organization reached by a key other than `organizationId` are refused without a pinned `where`, and so are an own organization's list or one-to-one relation by another key, and the writes of behavior 33. `partnerLink` with `partner: { include: { members: true } }` and `organization.findUnique` of `org-a` with `include: { partnerOf: true }` -> refused. The organization alone stays readable, as in a request: `partnerLink` with `include: { partner: true }`, and a `create` that selects `partner.name` -> run. Everything else in jobs stays: `customer` -> `organization` -> `members` of the job's organization, and `organization` -> `links` by `organizationId` next to a second relation -> run. A list of a model without `organizationId` below another organization still runs, in a request and in a job: the child-table limit of D9.
35. A relation field named `some`, `every`, `none`, `is` or `isNot` makes a filter ambiguous, so both readings are checked: `operator: { some: { id: "org-b" } }`, where `some` is a relation of `Operator` to `Organization` -> refused; with `"org-a"` -> runs. On a list relation they are always operators: `someOf: { some: { id: "x" } }` -> runs.
36. A relation the schema text does not describe is unknown and refused, also a field named `undefined` and a relation to `Organization`. In a request a list of organizations (`label` -> `organizations`) needs `where: { id: "org-a" }` (spec D4.2); only a to-one relation to `Organization` needs no filter.
37. Behavior 33 also holds when the key of a one-to-one relation is on `Organization`, because the row that loses it is another organization. With `mainSlotId` unique on `Organization`: `slot.update` with `mainOf: { connect: { id: "org-a" } }`, and `organization.update` of `org-a` with `mainSlot` and `connect` or `connectOrCreate` of an own slot -> refused in requests and jobs; `mainSlot: { create: … }` of an own slot, a new slot that connects `mainOf`, and the same writes when the key is not unique (a list on the other side) -> run. A self relation is never its own other side: with `parentId` unique, `parent: { connect: { id: "org-a" } }` -> refused, in any order of the fields.

Accepted limits, to name in the ADR (T7): `orderBy` on a relation `_count` can count rows of every organization, which reveals an order and no rows; `user.delete` cascades to the user's memberships in every organization; a list of a model without `organizationId` below another organization runs (D9); in a job, `profile.update` with `user: { connect: … }` through a one-to-one relation still clears `userId` on the profile of another organization, because behavior 29 is a request rule. A model whose `organizationId` is a foreign key to a model other than Organization, itself without an `organizationId`, can have a row moved to another organization by connecting that relation; no GatoJS model has such a key.

### Mutations to kill

- Request scope read before the job scope -> behavior 19.
- `rules` ignored, or `"request"` as the default -> behaviors 8, 19.
- `isList === false` replaced by `!isList` -> behavior 6.
- To-one allowed without looking at what it includes, or also from a model without `organizationId` -> behaviors 4, 7.
- `OR`, `NOT`, `is` or `some` dropped from the relation filter walk -> behaviors 11, 12.
- `{ not }` or a mixed `in` accepted as pinned -> behavior 11.
- Exit read after the request scope, or not ended by a new scope -> behaviors 14, 15.
- Comparison with the active organization removed -> behavior 16.
- Readers replaced by a single slot -> behavior 17.
- `fn` returned without `await` inside `run()` -> behavior 18.
- An organization's lists open below the root row, or for a model with two relations to `Organization` -> behavior 28.
- One-to-one `connect`, `create` or `connectOrCreate` allowed in an update, or refused in a create or for a list -> behavior 29.
- The `$queryRawTyped` hook removed -> behavior 30.
- A field name looked up before the relation operator -> behavior 32.
- The key of a relation to `Organization` ignored, compared by a part of its name, or an unknown key taken as own -> behaviors 33, 34.
- The writes of behavior 33 checked only in a request, or every job write checked like a request -> behavior 34.
- Only one reading of an ambiguous filter checked -> behavior 35.
- The key of a one-to-one relation looked at on one side only, or a self relation taken as its own other side -> behavior 37.
- `=== true` or `=== false` on a fact from the schema text replaced by `!== false` or `!== true` -> behavior 36.

Done when: behaviors pass, existing tests in `src/shared/lib/tenant-scope/__tests__/` pass (the fake client in `tenant-scope-extension.test.ts` may gain a schema text; no expectation changes), and `worker-graph-stays-next-free` passes.

How to verify yourself: `npx vitest run src/shared/lib/tenant-scope`; then `npm run test:integration -- tenant-scope`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T2. `security.requestTenantGuard`: warn or error

**Branch:** `feat/tenant-guard-t2-mode` · Depends on: T1 · Status: done · Who: senior · Estimate: 1.5 days

Why: an existing project may have queries that the new rules refuse. It must learn about them before a customer's page breaks. Spec D10; C3 and C6.

Versions: none (integration branch).

Seams:

- `src/shared/lib/modules/gato-config-security.ts`: `GatoSecurity.requestTenantGuard?: RequestTenantGuardMode`; `export const REQUEST_TENANT_GUARD_MODES = ["warn", "error"] as const`; `export function requestTenantGuardOf(config: GatoConfig): RequestTenantGuardMode` (missing key: `"warn"`; any value other than `"warn"`: `"error"`). `securityProblems` reports a wrong value.
- `src/shared/lib/tenant-scope/tenant-scope-extension.ts` reads the mode from `@/gato.config`, as `src/shared/lib/auth/project-roles.ts:1` does. That import reaches neither Prisma nor the server registry, so there is no cycle.
- `src/shared/lib/tenant-scope/request-guard-warning.ts` (new): `export function warnOutsideRequest(input: { model: string; operation: string; rule: TenantScopeViolation; callSite: string | null }): void`. Log text `[TENANT] Query outside the organization of the request`, code `TENANT_GUARD_WARNING`. The set of reported `model`, `operation`, `rule` is on `globalThis`, so it is once per process and not once per module copy.
- `export function readCallSite(params: unknown): string | null` in the same file: `<file>:<line>` from `__internalParams.callsite.getLocation()`, which is internal to Prisma. Any other shape gives `null`; it never throws.
- `src/shared/lib/devtools/kinds.ts:139`: `outcome` gets `"warned"`.
- `src/features/devtools/contracts/views/database.ts` (`DatabaseBadge`), `src/features/devtools/client/tabs/database/index.tsx` (`BADGE_VARIANT`: `warned: "warning"`), the two message files.
- `src/gato.config.ts`: `defineGatoConfig({ security: { requestTenantGuard: "error" } })`. The same key in `scripts/gato/e2e/overlay/src/gato.config.ts`, which replaces it in the fixture build.
- `src/__tests__/architecture/gato-config-seed.test.ts:17`: written anew by the test-writer.

### Behaviors

1. `requestTenantGuardOf({})` -> `"warn"`; with `"error"` -> `"error"`; with `"warn"` -> `"warn"`; with `"strict"` forced by a cast -> `"error"`.
2. `securityProblems` for `requestTenantGuard: "strict"` (cast) -> `['security.requestTenantGuard: must be "warn" or "error": strict']`; for `"warn"`, `"error"` and a missing key -> `[]`.
3. Mode `"warn"`, scope `org-a`: `member.findMany({ where: { userId: "u-1" } })` -> runs and returns its rows; one `logger.warn` with `[TENANT] Query outside the organization of the request` and `{ code: "TENANT_GUARD_WARNING", model: "Member", operation: "findMany", rule: "outside-request-organization", callSite: null }`.
4. The same query again -> runs, no second log line. `member.count` with the same filter -> one more log line. Through a second copy of the module -> no new line.
5. Mode `"warn"`: `$queryRaw` in the scope -> runs, one warning with `model: "$raw"`, `operation: "$queryRaw"`, `rule: "raw-query-in-request"`.
6. Mode `"warn"`: `invoice.findMany({})` in the scope -> **refused** with today's text and no warning.
7. Mode `"warn"`, job scope: behavior 3's query -> refused with `member.findMany outside job organization`.
8. The log line for `where: { userId: "secret-user" }` does not contain `secret-user`.
9. Dev console: behavior 3 records `{ model: "Member", operation: "findMany", outcome: "warned", reason: "outside-request-organization" }` every time, also when the log line is skipped. The Database tab shows the badge `warning` (en) and `ostrzeżenie` (pl) with tone `default`; the refused count does not include it.
10. `readCallSite` for a location `{ fileName: "/app/src/x.ts", lineNumber: 7, columnNumber: 3 }` -> `"/app/src/x.ts:7"`; for `undefined`, for `getLocation` returning `null` and for one that throws -> `null`.
11. The repository's `src/gato.config.ts` exports `{ security: { requestTenantGuard: "error" } }` (runs only when `gato/gato.json` exists, as today).

Settled while the tests were written (2026-12-22):

- `readCallSite` gives `null` when the file name starts with `node:`. Prisma records `node:internal/process/task_queues` for raw SQL, which says nothing about the caller.
- `lockForOrganization` for another organization in `"warn"` mode follows the raw SQL rule: it runs with one `raw-query-in-request` warning. In a job it stays refused.
- The set of reported warnings lives under a `Symbol.for` key that starts with `gatojs.`, like the other stores. The tests clear those keys.
- `requestTenantGuard: null` (cast) gives `"error"`, and `securityProblems` reports `security.requestTenantGuard: must be "warn" or "error": null`.

### Mutations to kill

- Missing key treated as `"error"`, or an unknown value as `"warn"` -> behavior 1.
- `"warn"` returning without step 4 -> behavior 6.
- `"warn"` applied to a job -> behavior 7.
- `rule` or `operation` dropped from the "once" key -> behavior 4.
- Dev console record behind the "once" check -> behavior 9.

Done when: behaviors pass and `npm run gato -- doctor --files` is clean.

How to verify yourself: set `"warn"`, call `runInRequestOrganization` around a wrong query in a scratch page, run `npm run dev` and open the Database tab of the dev console. Remove the page.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill; the `gato-ui-screenshots` skill for the new badge.

## T3. Exits and filters in GatoJS, a client for better-auth

**Branch:** `feat/tenant-guard-t3-exits` · Depends on: T1, webhooks on `main` · Status: done · Who: senior · Estimate: 2.5 days

Why: some GatoJS code reads across organizations on purpose: account administration, the organization switcher, sign-up, locks. T4 and T5 would refuse it. An exit with a reason says it is deliberate. Spec D5, D6, D7, D8; C1.

Versions: none (integration branch).

Before starting: merge `main` into `feat/tenant-guard` and run `grep -rnE "(query|execute)Raw" src --include=*.ts`. A call that is not in the table is new; give it an exit too.

Seams, filters first (the code knows the organization, so no exit is needed):

| Place                                                                | Change                                                                                                          |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/features/organizations/services/commands/member-commands.ts:22` | `where: { id: input.invitationId, organizationId: input.organizationId }`                                       |
| `src/features/users/services/commands/invite-user-command.ts:126`    | `discardInvitation(invitationId, organizationId)` deletes with both; the id comes from `context`                |
| `src/features/webhooks/services/queries/delivery-queries.ts:121`     | `attemptLog: { where: { organizationId }, … }`; without it the list is refused, and T5 breaks the delivery page |

Exits, `withoutTenantScope(reason, …)`:

| Place                                                                                          | Reason text                                                                       |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `src/features/api-keys/services/commands/api-key-commands.ts:64`                               | no exit: `lockForOrganization(tx, organizationId, "api-keys")`, like webhooks     |
| `src/features/users/services/commands/last-admin-guard.ts:11`                                  | `users: lock on the set of global admins`                                         |
| `last-admin-guard.ts:35-48`, the body of `soleOwnerOrganizationCount`                          | `users: organizations where the user is the only owner`                           |
| `src/features/users/services/commands/account-write.ts:239`                                    | `users: memberships of a removed user`                                            |
| `src/features/users/services/commands/row-locks.ts:12`, `lockUser`                             | `users: lock a user row`                                                          |
| `src/features/users/services/commands/row-locks.ts:19`, `lockOrganizationAgainstDelete`        | `users: lock an organization against its delete`                                  |
| `src/features/users/services/commands/row-locks.ts:26`, `lockOrganizationsOfUserAgainstDelete` | `users: lock the organizations of a user`                                         |
| `src/features/users/services/commands/row-locks.ts:33`, `lockMembershipsOfUser`                | `users: lock the memberships of a user`                                           |
| `src/features/jobs/outbox/insert.ts:78`                                                        | `jobs: wake the relay`. The early return for a job scope at `:75` stays before it |
| `src/features/organizations/services/queries/default-organization-query.ts:9-41`               | `organizations: first organization of a user`                                     |
| `src/features/organizations/services/signup-membership.ts:74`                                  | `sign-up: sign-up: invitation lookup by id and email`                             |
| `src/shared/lib/auth/signup-decision.ts:57`                                                    | `sign-up: pending invitations of an email`                                        |
| `src/features/organizations/services/queries/switchable-organizations-query.ts:19`, `:34`      | `organizations: switcher list`                                                    |
| `src/features/jobs/services/queries/jobs-overview-query.ts:115`                                | `jobs admin: names of organizations with failed jobs`                             |

The impersonation event (C1), `src/shared/lib/auth/impersonation-emit.ts:40`: in `recordImpersonation`, the membership count and `emitEvent` run inside `withoutTenantScope("auth: impersonation belongs to the target's organization", () => runInRequestOrganization({ organizationId: session.activeOrganizationId }, …))`. An exit alone would also switch off today's check for every subscriber, including project code; the inner scope keeps them checked, against the right organization. Without an active organization nothing is emitted, as today.

The events of a removed user (`src/features/users/services/commands/announce-removed-memberships.ts:39`): a user removed in A can also be a member of B. The queued subscribers then insert an outbox row of B, which the scope of A refuses, and the whole removal rolls back; an audit row of B would only be logged as failed. So the `emitEvent` of each membership **and** its `afterCommit` run inside `withoutTenantScope("users: a removed membership belongs to its own organization", () => runInRequestOrganization({ organizationId }, …))` with the `organizationId` of that membership, for the same reason as C1. `afterCommit` needs its own wrapping: it runs later, back in the scope of A.

`row-locks.ts` also serves `undoSignup` (`src/shared/lib/auth/signup-undo.ts:23`). There a refused lock is caught and logged, so a failed invitation would leave the new user behind.

The webhooks lock needs no exit any more: it goes through `lockForOrganization` (T1).

Checked again before the tests, on the merged branch: every raw call of the grep is in the table, runs in the worker (`relay.ts`, `prune.ts`), or has no scope (`healthcheck`). A trial run of the commands' integration suites in a request scope, with the refusals recorded instead of thrown, found no other place. It did not cover page renders, the hand-written `uploads` actions and route handlers: their queries were only read, and T5 and T6 run them.

The client for better-auth:

- `src/shared/lib/prisma.ts`: `export const authPrisma`, built from the same base client with `authTenantScopeExtension` and `userProfileExtension`. Both clients share one engine and one pool (probe: the same engine object). Both live on `globalThis`; when `globalThis.prisma` is missing, both are made again (`prisma-probe.test.ts` deletes it to reload).
- `src/shared/lib/auth/index.ts:193`: `prismaAdapter(authPrisma, …)`. Our own code in better-auth hooks keeps using `prisma`.
- Tests: 28 files in `src/shared/lib/auth/__tests__/` mock `@/shared/lib/prisma` and load the real `auth`. Vitest throws on an export missing from a mock, so each gets `authPrisma` with the same fake as `prisma`. This is a mechanical change for the test-writer, before the implementation. `prisma-probe.test.ts` also mocks the extension module and needs `authTenantScopeExtension`.

### Behaviors

Integration tests on real Postgres with organizations A and B, mode `"error"`, the calls made inside `runInRequestOrganization({ organizationId: A }, …)` unless stated.

1. `createApiKey` in A -> success; with 10 active keys in A -> `api-keys.limit-reached`; 10 active keys in B do not count.
2. `lockAdminSet(tx)` -> no error. `soleOwnerOrganizationCount(tx, u)` for a user who is the only owner of B and one of two owners of A -> `1`.
3. `applyRemove` for a user with memberships in A and B -> `{ outcome: "applied", organizationIds: [A, B] }` in any order; no row of the user is left in `members`.
4. `getDefaultActiveOrganizationId(u)` for a member of B only -> B, and no `[AUTH] Failed to resolve active organization` in the log. For a superadmin without memberships -> the oldest organization.
5. `joinOrganizationCommand` with an invitation of A -> the membership exists and the invitation is `accepted`. With `organizationId: A` and an invitation of B -> rejects; no membership is created and B's invitation stays `pending`.
6. `inviteUserCommand` when sign-up fails -> the invitation of A is gone; a pending invitation of B for the same email is still there.
7. A user of A and B: `getSwitchableOrganizationsQuery()` -> both, sorted by name. A superadmin -> all organizations, `isMember: false` where there is no membership.
8. A failed job of B in the jobs overview -> its row has B's name.
9. `enqueueJob` for an organization job in A -> one `job_outbox` row and one notification on the channel; a system job (`jobs.run-now`) -> one row with `organizationId: null`. The same organization job enqueued inside a job scope of A -> one row and no notification, as today.
10. **C1:** a superadmin in B starts impersonating a member of A through `startImpersonationCommand`, called inside the scope of B, with the real audit sink and the real subscribers of `audit-logs` and `users`, and one queued test subscriber -> `{ success: true }`; exactly one audit row for the start, with `organizationId: A`; one `job_outbox` row with `organizationId: A`; none for B; no `Event subscriber failed` and no `trackAudit failed` in the log.
11. As 10, with an extra test subscriber that runs `prisma.auditLog.findMany({})` -> that subscriber fails with today's missing filter text, and the audit row of behavior 10 is still written.
12. `auth.api.getSession` with a session older than `updateAge` inside the scope of A -> the session is refreshed. A better-auth member lookup by user for a member of B -> found.
13. `authPrisma.user.update` with a name that breaks the profile rules -> `UserProfileRuleError`, as with `prisma`.
14. With `DATABASE_POOL_MAX=1`, one query through each client, one after the other -> both succeed, and Postgres counts one connection of the test.

15. Removing a user of A and B inside the scope of C -> `applied`; one `job_outbox` row for A, one for B, none for C, in one transaction. Each event is queued and delivered in the scope of its own organization. With the real audit subscriber: one `member.removed` row in A and one in B.
16. Each lock of `row-locks.ts` inside a scope -> no error, and another connection cannot lock the row until the transaction ends. `lockAdminSet` -> one advisory lock is held.
17. `undoSignup` inside the scope of the inviting organization -> the user is gone, the invitation is `pending` again, no error in the log.
18. `getWebhookDelivery` inside the scope of A -> the delivery with its attempts. An attempt row of B on that delivery is left out, also without a scope. For B -> `null`.
19. `admitSignup` and `resolveSignupMembership` for an invitation of B inside the scope of A -> admitted, and B's membership. An invitation of another email -> `INVITATION_INVALID`.
20. An organization job of B enqueued inside the scope of A -> refused, no row. The relay exit covers only the notification, not the insert.

### Mutations to kill

- Any exit removed -> the behavior that covers its place (1 to 9).
- `organizationId` dropped from the invitation update or delete -> behaviors 5, 6.
- `emitEvent` or `afterCommit` of a removed membership without the exit, or without the inner scope -> behavior 15.
- Any of the four row locks without its exit -> behaviors 15, 16, 17.
- `attemptLog` without `organizationId` -> behavior 18.
- The exit around the whole outbox write instead of the notification -> behavior 20.
- Impersonation event emitted without the exit, without the inner scope, or in the admin's organization -> behaviors 10, 11.
- `prismaAdapter` given `prisma` again -> behavior 12.
- `userProfileExtension` missing on `authPrisma` -> behavior 13.
- A second base client -> behavior 14.
- The early return for a job scope moved after the exit -> behavior 9.

Done when: behaviors pass, and the whole integration suite is green (nothing sets the scope in production code yet, so this proves that nothing changed).

How to verify yourself: `npm run dev:local`, sign in as a user of two organizations, open the switcher, invite a user, remove a user. All work as before.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T4. Commands run in the scope

**Branch:** `feat/tenant-guard-t4-commands` · Depends on: T2, T3 · Status: done · Who: senior · Estimate: 1 day

Why: commands write data, and all of them go through one function. One change covers every command of GatoJS and of every project. Spec D2.

Versions: none (integration branch).

Seams:

- `src/shared/lib/commands/run-command.ts`, `executeInOrganization` (`:375`): everything after the `permission` step (hooks, the `organization` step, `run`, event delivery) runs in `runInRequestOrganization(context, …)`. `executeSelf` does not change. The names and order of trace steps do not change.
- Integration tests that replace `@/gato.config` (review of T2, M1): 28 of the 29 files do not set `requestTenantGuard`, so they would run in `"warn"` and hide a refusal from behavior 8. The test-writer sets `security: { requestTenantGuard: "error" }` in them and adds a test that fails when an integration test replaces the config without stating the mode.

### Behaviors

Unit tests with a probe command, `failureMessage: "Probe failed"`, context organization `org-a`, mode `"error"`.

1. `run` reads `currentRequestOrganization()` -> `"org-a"`. So do a `before` hook, a subscriber of an event emitted without `tx`, and one delivered after `{ tx }` commits.
2. The parser of the input and the permission check see `undefined`. After `runCommand` returns, and after `run` throws, `currentRequestOrganization()` is `undefined`.
3. A self command -> `undefined` in `run`.
4. Integration: `run` queries `auditLog` with `organizationId` of B -> the command returns `{ success: false, error: "Probe failed" }`; the log holds `auditLog.findMany is outside the organization of this request.` and so on (full text in "Messages"). An `update` aimed at a row of B -> the same result, and the row is unchanged.
5. Service mode: a superadmin who entered A, with the confirmation of A -> the scope is A and the command succeeds. Without the confirmation -> the existing service-mode error, and `run` is not called.
6. A command called from another command of the same organization -> succeeds.
7. `users.remove`, `users.invite`, `users.start-impersonation`, `jobs.run-now`, `api-keys.create`, through their exported functions -> success, also with a queued subscriber on the user event they emit.
8. The full integration suite in mode `"error"` -> zero failures. The spec measured 181 with the job rules.
9. Only when webhooks is merged: a command that reads `webhookDelivery` of its organization with `include: { endpoint: true }` -> succeeds.

Added after the review (2026-12-22, M1 and L1). `"warn"` must break nothing in an existing project (spec D10), so the two cases below are errors only in `"error"` mode. A missing key means `"warn"`; an unknown value means `"error"`.

10. `withoutTenantScope("nightly report", () => runCommand(command))`, where the command queries without an organization filter. `"warn"` -> it runs as before T4: the caller's exit stays in force in its hooks, `run` and subscribers. `"error"` -> the command ends the exit and the query is refused.
11. The scope is `org-a`, from an outer command or a page render, and the context of the command is `org-b`. `"warn"` -> the command runs in the scope of `org-b`, and `org-a` holds again after it. `"error"` -> refused. With the real `getOrgContext` the refusal comes from its member query, in the step `session`.
12. In a job scope of another organization a command is refused in both modes, also when the job scope was opened inside an exit.
13. `runInRequestOrganization` does not become lenient: a direct switch throws in both modes, and `withoutTenantScope(reason, () => runInRequestOrganization({ organizationId: "org-b" }, fn))` runs `fn` in `org-b` without the exit in both. Only the command path is lenient.
14. When the guard refuses a query and the command fails, the logged error also has `command` and `step`, for example `{ err, command: "probe.outer", step: "hook:probe.my-hook" }`. The result for the user and the logs of other errors do not change. The error is recognized by its name `TenantScopeError`, because production can load two copies of the class. A refused subscriber does not fail the command; its line `Event subscriber failed` already names the subscriber and the module, and stays as it is.

Behaviors 10 and 11 log a warning with `{ code: "TENANT_GUARD_WARNING", command, rule }`, once per process for each command and rule, also across module copies. An exit inside the scope of another organization gives only the first one. No warning in `"error"` mode, for a self command, or in the scope of the same organization.

- `rule: "command-inside-exit"`: `[TENANT] Command called inside withoutTenantScope. With security.requestTenantGuard "error" the command ends this exit. Put withoutTenantScope(reason, …) around the query inside the command.`
- `rule: "command-switches-organization"`: `[TENANT] Command runs for another organization than the scope around it. With security.requestTenantGuard "error" it is refused. Call it outside that scope, or inside withoutTenantScope(reason, …).`

### Mutations to kill

- `runInRequestOrganization` removed -> behaviors 1, 4.
- Hooks or event delivery left outside -> behavior 1.
- The scope opened before the permission check, or also for self commands -> behaviors 2, 3.
- The leniency of `"warn"` applied in `"error"` mode, or the caller's exit kept there -> behaviors 10, 11.
- One of the two warnings dropped, or logged on every call -> behaviors 10, 11.
- The leniency applied in a job scope -> behavior 12.
- The leniency moved into `runInRequestOrganization` -> behavior 13.
- `command` or `step` missing for a refused query, or added to other errors -> behavior 14.

Done when: behaviors pass. If the full suite finds a site that T3 missed, decide as the spec does: filter when the organization is known, exit otherwise. Add it to T3's tables in this plan in the same PR.

How to verify yourself: `npm run test:integration` with the two `INTEGRATION_*` variables set to your own containers.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/shared/lib/commands/run-command.ts`; the `gato-code-review` and `gato-security-review` skills.

## T5. Page renders get the scope

**Branch:** `feat/tenant-guard-t5-renders` · Depends on: T2, T3 · Status: done · Who: senior · Estimate: 2 days

Why: pages read data, and a page has no function to wrap: its components render later. React `cache()` keeps a value for one render, and `getOrgContext()` already uses it (ADR-109). Spec D2, experiment 1; C7.

Versions: none (integration branch).

Seams:

- `src/shared/lib/auth/request-auth.ts`: the state at `:8` gets `organizationId?: string`. New `export function rememberRequestOrganization(generation: symbol, organizationId: string): void` writes only when `generation` is still the current one. `forgetRequestAuth()` also clears it. The module registers its reader with `registerRequestOrganizationReader` when it loads. The worker never loads this file (`WORKER_SESSION_FILES` replaces the files that import it), so it has no reader.
- `src/shared/lib/auth/org-context.ts:118`: `resolveOnce` calls `rememberRequestOrganization` right before each of its two successful returns, so its own queries run without a scope.
- `scripts/gato/e2e/overlay/src/app/[locale]/(app)/tenant-probe/` (new, only in the fixture build): a page, a child component behind `Suspense`, a server action and a route handler in its own folder (`tenant-probe/count/route.ts`) that run one `prisma.member.count({ where: { organizationId } })` for the id in the query string and show the count or `refused`. `Member` is the right probe: without a scope it is not guarded, so `refused` proves the scope.
- `e2e/gato/tenant-guard.spec.ts` (new) and its entry in the `multi-org` project of `playwright.config.ts` (the `gatoOverlay` list).

### Behaviors

Unit tests use `src/test/request-scope.ts`, which imitates `cache()`.

1. In one request: before `getOrgContext()` -> `currentRequestOrganization()` is `undefined`; after it resolved with `org-a` -> `"org-a"`.
2. `getOrgContext()` rejecting with `NoOrganizationError`, or redirecting to sign-in -> `undefined`.
3. A superadmin in service mode in `org-b` -> `"org-b"`.
4. `forgetRequestAuth()` after behavior 1 -> `undefined`; the next `getOrgContext()`, now with `org-b` -> `"org-b"`.
5. `getOrgContext()` starts, `forgetRequestAuth()` runs, then the first call resolves with `org-a` -> `undefined`.
6. Two parallel requests with `org-a` and `org-b` -> each sees its own. Outside a request -> `undefined` after `getOrgContext()`.
7. A cell with `org-a` and `runInRequestOrganization({ organizationId: "org-a" }, …)` -> `"org-a"`; with `"org-b"` -> throws the switch error of T1.

Real build (`npm run test:e2e:gato`), a user who is a member of A and the id of B:

8. `/en/tenant-probe?organization=<A>` -> page and child show `1`. With `<B>` -> both show `refused`.
9. The action with `<B>` without a wrapper -> a number (today's check only); inside `runInRequestOrganization` -> `refused`. The render after an action shows A's result as in 8.
10. The route handler, the same two cases as 9.
11. 20 parallel page requests, half by a user of A and half by a user of B, each with its own id -> 20 times `1`.
12. The existing `core-auth`, `multi-org`, `impersonation`, `jobs-admin` and `user-suspension` specs -> green with mode `"error"`. They render the real pages, which the spec did not test.

### Mutations to kill

- `rememberRequestOrganization` missing on the member path or the service-mode path -> behaviors 1, 3.
- Written before the context is known to be good -> behavior 2.
- The generation check removed -> behavior 5.
- Not cleared by `forgetRequestAuth()` -> behavior 4.

Done when: behaviors pass, `session-writes-forget-request-auth` and `worker-graph-stays-next-free` pass, and `npm run test:e2e` and `npm run test:e2e:gato` are green.

How to verify yourself: `npm run dev:local`, open the dashboard, members, users, audit log, API keys, uploads and `/admin/jobs` with the dev console open. The Database tab shows no refused query.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:e2e`; `npm run test:e2e:gato`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T6. Handlers, hand-written actions, architecture tests

**Branch:** `feat/tenant-guard-t6-entries` · Depends on: T1, T3 (C5) · Status: done · Who: senior with junior pairing · Estimate: 2.5 days

Why: Next.js gives no way to set the scope for a route handler or an action on its own. They need one wrapper each, and a test that finds a forgotten one. The same goes for raw SQL, which the guard cannot check without a scope. Spec D2, D5; C4.

Versions: none (integration branch).

Seams, the wrapper goes where the context is taken:

| Entry point                                                   | Where `runInRequestOrganization` goes                                                                                                  |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/api/uploads/route.ts`                                | in `createUpload` (`src/features/uploads/services/commands/create-upload.ts:46`), around everything after the service-mode check       |
| `src/app/api/uploads/[id]/route.ts`                           | in `src/features/uploads/services/read-upload.ts:69-72`, around `readStoredObject` for a non-public file. A public file has no context |
| `src/app/api/v1/organization/route.ts:21`                     | around `readOrganizationForApiKey(auth.context)`                                                                                       |
| `src/features/devtools/services/guard-state.ts:34`            | around `readGuardState`                                                                                                                |
| `src/features/jobs/services/commands/devtools-overview.ts:19` | around `getJobsOverviewQuery()`                                                                                                        |

Two inline server actions, found in review, need the wrapper too: `loadOlder` and `loadDelivery` in `src/app/[locale]/(app)/webhooks/[id]/page.tsx`. A call of an action is its own request, so the scope of the render does not reach it. The context must come from the request of the action, not from the render: the user may have switched the organization since. A search on 2026-12-23 found no other inline action.

Architecture tests:

- `scripts/lib/architecture/organization-entrypoints.ts`: `export function findUnscopedEntrypoints(input: { files: ReadonlyMap<string, string>; exceptions: ReadonlyMap<string, string> }): string[]`. An entry point is one function: a method of `src/app/**/route.ts`, an export of a file with `"use server"` at the top, or an inline action (`"use server"` as the directive of a function body, in any file under `src/`). An inline action is reported as `<path>#<function name>`, with the name of its variable for an arrow function, the name of the method for an object or class method, and an anonymous one as `<path>#<line>`. Test files, `src/test/` and generated files hold no entry points. The check follows the functions it uses, local ones and value imports, through files under `src/`. The functions that are the context or the runner (the list below, `runCommand`, `runInRequestOrganization`) are recognized by name and not read. An overloaded function is read by its implementation, and `const m = await import("./x"); m.list()` is followed. If a function on the way calls `getOrgContext`, `resolveOrgContext`, `requireModuleAccess`, `checkModuleAccess`, `requirePermission`, `checkPermission` or `authenticateApiKey`, then one of those functions must call `runCommand` or `runInRequestOrganization`. It reads the syntax tree, not the text: `accept-invitation-command.ts` only mentions `getOrgContext()` in a comment.
- `scripts/lib/architecture/raw-sql.ts`: `export function findUnscopedRawSql(input: { files: ReadonlyMap<string, string>; exceptions: ReadonlyMap<string, string>; shippedExceptions?: ReadonlyMap<string, string> }): string[]`. Every `$queryRaw`, `$executeRaw`, `$queryRawUnsafe`, `$executeRawUnsafe` and `$queryRawTyped` call outside `src/features/jobs/outbox/`, `src/test/`, `src/shared/lib/tenant-scope/` and tests must be inside a `withoutTenantScope` callback in the same file, or in the exceptions. A call in a `runInRequestOrganization` callback inside that exit is reported, because the scope ends the exit.
- `scripts/lib/architecture/auth-client.ts`: `export function findAuthClientImports(input: { files: ReadonlyMap<string, string>; allowed: readonly string[] }): string[]`. Only `src/shared/lib/auth/index.ts` may import `authPrisma`, because that client skips the request guard. Named imports, `import * as`, re-exports and dynamic imports count, also when the whole module is taken; type imports do not. The allowed file may do what it needs with the client.
- `scripts/lib/architecture/tenant-guard-exceptions.ts`: `export function readTenantGuardExceptions(source: string | null): { entrypoints: ReadonlyMap<string, string>; rawSql: ReadonlyMap<string, string>; problems: string[] }` reads the project file below; `null` means that there is none.
- `src/__tests__/architecture/organization-entrypoints-set-the-scope.test.ts`, `raw-sql-is-deliberate.test.ts` and `only-better-auth-uses-the-auth-client.test.ts`. The list of the seven entry points of GatoJS names optional modules, so it is in `scripts/gato/__tests__/tenant-guard-entrypoints.test.ts`. `gato/modules/core.json` already ships `src/__tests__/architecture/**` and `scripts/**`.
- Exceptions of a project: `tenant-guard.project.json` in its root, optional, `{ "entrypoints": { "<path>#<export>": "<reason>" }, "rawSql": { "<path>": "<reason>" } }`, like `command-events.project.json` from webhooks. The exceptions that GatoJS ships are in the tests and go in as `shippedExceptions`. They may be unused, because a project can remove or change the file; only an entry of the project file can be stale. There is one, `src/app/api/healthcheck/route.ts` (raw SQL) with `connection check, reads no table`.

Known limits, to be written in the ADR (T7) with their consequence:

- The check looks at calls, not at branches (accepted by the owner, 2026-12-22). A function that calls `runCommand` on one branch and queries on another passes. That second query runs without a scope, so it gets today's check only: a query for another organization, or a `Member` query without an organization filter, is not refused there. Finding this needs control-flow analysis. The rule for people is: one entry point, one wrapper around all its work. The `gato-security-review` skill gets this as a checklist line in T7.
- A method of a class is not seen when an entry point calls it: such an entry point passes without a wrapper.
- An inline action that only uses the context of the page around it, without a call that takes a context, is not seen.
- A service reached through `import("./x").then((m) => …)` or `Promise.all([import("./x")])` is not seen: such an entry point passes without a wrapper.
- A helper reached only through a generated registry is not seen.
- An object of services (`{ list, save }`) is seen, but judged as a whole: when `save` calls the wrapper, an unwrapped `list` passes.
- Raw SQL through a method taken off the client, `const { $queryRaw } = prisma`, is not checked. A `prisma` obtained in `Promise.all([import(…)])` or `.then(…)` is checked.
- A false alarm: a runner taken with `const { runInRequestOrganization } = await import(…)` does not count, so its entry point is reported although it is wrapped. The way out is a static import, or an exception with a reason in `tenant-guard.project.json`.
- The better-auth setup can hand `authPrisma` on. A file that imports it from there, and not from `src/shared/lib/prisma`, is not reported.
- The scope of a render starts when `getOrgContext()` resolves (T5). A page that queries before it gets today's check only: a `Member` query, or a query with the filter of another organization, is not refused there. Every page under `(app)` takes a context first (`requireModuleAccess` or `requirePermission`), so a new page does the same.

### Behaviors

1. A route that calls `getOrgContext()` and Prisma without a wrapper -> `["src/app/api/x/route.ts#GET takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json."]`. With the wrapper -> `[]`.
2. The route calls a service, the service calls `requireModuleAccess` -> reported by the route's path and method. The wrapper in the service -> `[]`.
3. A `"use server"` file with `runCommand` -> `[]`. A `services/queries/` file with `getOrgContext()` and no `"use server"` -> not an entry point, `[]`.
4. `getOrgContext()` only in a comment or in a type import -> `[]`.
5. An exception with a reason -> `[]`; with an empty reason -> `tenant-guard.project.json: entrypoints["src/app/api/x/route.ts#GET"] needs a reason`; for a file that no longer needs it -> `tenant-guard.project.json: entrypoints["src/app/api/x/route.ts#GET"] is stale. Remove the entry.`
6. `prisma.$queryRaw` as a tagged template outside an exit -> `["src/features/x/services/a.ts:3 runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json."]`. Inside the callback -> `[]`. In `src/features/jobs/outbox/relay.ts` -> `[]`.
7. On the repository: all three functions -> `[]`. With the wrappers taken out of the sources in memory -> exactly seven entry points: the five of the table, `loadOlder` and `loadDelivery`.
8. Integration, uploads: a user of A posts a file -> `201` and a row in A; the queries of `createUpload` see the scope A. Without a session -> `401`; without an organization -> `403`; in service mode without the confirmation -> `403` and no row.
9. `GET /api/uploads/<id>` for a private file of B by a user of A -> `404`; for a public file of B -> `200`; for an own private file -> `200`.
10. `GET /api/v1/organization` with a key of A -> `200` with A's `id`, `name` and `slug`; with a revoked key -> `401`.
11. `devtoolsGuardState` and `devtoolsJobsOverview` -> the same results as before, also when another organization has a failed job.
12. A `"use server"` file `src/features/x/a.ts` with two exports, `save` (calls `runCommand`) and `list` (calls `getOrgContext()` and Prisma) -> only `src/features/x/a.ts#list` is reported. The same when `list` takes the context through a local helper, and when `save` and `list` import two functions of one service file and only the one used by `save` calls the wrapper. A route with a wrapped `POST` and an unwrapped `GET` -> only `#GET`.

Added after the reviews (2026-12-23):

13. An inline action `loadOlder` in a page that takes a context without a wrapper -> reported as `src/app/[locale]/(app)/x/page.tsx#loadOlder`, also when the page around it uses the wrapper; an anonymous one on line 5 -> `…/page.tsx#5`. With the wrapper or `runCommand` in the action -> `[]`. A page without an action -> `[]`. An inline action in `src/shared/x.tsx`, and one written as a method of an object or a class -> reported by its name.
14. `import { authPrisma } from "@/shared/lib/prisma"` on line 2 of `src/features/x/services/a.ts` -> `src/features/x/services/a.ts:2 can reach authPrisma, the client without the request guard. Only the better-auth setup may use it: import { prisma } from "@/shared/lib/prisma" instead.` The same for an alias, `import * as`, a re-export and a dynamic import. `prisma` alone, a type import, a test file and the better-auth setup -> `[]`.
15. `tenant-guard.project.json` that is not JSON of the shape above, or has an unknown key -> no exception and `tenant-guard.project.json must be JSON like { "entrypoints": { "<path>#<export>": "<reason>" }, "rawSql": { "<path>": "<reason>" } }`.
16. Integration, `loadOlder` and `loadDelivery`: their queries see the scope A; a delivery of B -> an empty page and `null`; after the user switched to B, the queries see B and find nothing of A; a member -> not found, and no delivery is read.

Added after the review of the implementation (2026-12-23):

17. A `"use server"` file `src/app/[locale]/(app)/x/actions.ts` whose `list` calls a function of `./queries` or of `src/shared/lib/` that takes the context -> `src/app/[locale]/(app)/x/actions.ts#list` is reported. With the wrapper in `./save` or in `src/shared/lib/scoped.ts` -> `[]`. The same for an inline action, a route outside `src/app/api/` and a project's `withOrganization(handler)`. A scope inside `getOrgContext` covers nothing, and a context taken inside `runCommand` is not reported.
18. A shipped exception whose file is gone, or runs its query in an exit -> `[]`. A stale entry of the project next to it -> `tenant-guard.project.json: rawSql["src/features/x/services/a.ts"] is stale. Remove the entry.`
19. An overloaded function without a wrapper -> reported, as an action and as a service. `const service = await import("./services/service")` with `service.listThings()` -> reported; with `service.saveThing()`, which has the wrapper -> `[]`. The same for `import * as`.
20. A runner that is named but not called -> reported. A parameter, a local variable, a property or a type with the name of an imported service -> `[]`.
21. Raw SQL in `runInOrganizationScope` inside an exit, or in a `withoutTenantScope` imported from another module -> reported.
22. On the repository, with one of the seven wrappers taken out in memory -> exactly that entry point is reported, for each of the seven.
23. A route whose helper reads the session through `auth` and takes the context, with a `runInRequestOrganization` call in a hook of `src/shared/lib/auth/index.ts` -> reported: the scope of the hook is not the scope of the route.
24. A `runCommand` defined in `src/features/x/` that opens no scope -> reported. Only the runners of `src/shared/lib/` count.

### Mutations to kill

- Any of the seven wrappers removed -> behavior 7 (and 8 to 11, 16 for its queries).
- Helpers in `src/app/` or `src/shared/` not followed, or `runCommand` read like a helper -> behaviors 7, 17.
- The first overload read -> behavior 19.
- The better-auth setup read like a helper -> behaviors 22, 23.
- A runner accepted by its name alone -> behavior 24.
- A shipped exception reported as stale -> behavior 18.
- Inline actions not treated as entry points, or judged by the page around them -> behaviors 7, 13.
- `import * as`, a re-export or a dynamic import of `authPrisma` not seen -> behavior 14.
- Imports not followed -> behavior 2.
- The wrapper looked for in the file, not in the functions of the entry point -> behavior 12.
- Raw SQL in a tagged template not seen, or the folder exception widened to `src/features/jobs/` -> behavior 6 (add `src/features/jobs/services/x.ts` -> reported).
- An exception accepted without a reason, or a stale one accepted -> behavior 5.
- The visibility check of a private file weakened -> behavior 9.

Done when: behaviors pass on the repository and in the assembled project of the "Assemble" CI job.

How to verify yourself: remove one wrapper and run `npx vitest run src/__tests__/architecture/organization-entrypoints-set-the-scope.test.ts`; it names the route. Put it back.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T7. ADR, `AGENTS.md`, skills

**Branch:** `docs/tenant-guard-t7-adr` · Depends on: T4, T5, T6 · Status: done · Who: junior with senior review · Estimate: 1 day

Why: people and agents follow these files. If they still say that requests are not checked, they will write exits where a filter belongs. Spec, "What the ADR would say".

Versions: none (integration branch).

Seams:

- `docs/adrs/<next free number>-…md`: 110 today, but other plans are being written. Content: the spec's list, plus C1 (an event of another organization is emitted inside an exit and that organization's scope), C2 and C3. Add it to `docs/adrs/README.md`.
- Amendments: ADR-51 (what is outside the guard now, and all callers of the exit instead of two), ADR-75 ("Requests do not set the scope" no longer holds; raw SQL is already refused in a job), ADR-109 (the cell also holds the organization).
- `AGENTS.md`, "Data and organizations": the scope, the wrapper for handlers and hand-written actions, the exit for raw SQL. The file has 1 655 bytes left (30 089 of 31 744), so replace text instead of adding it. Do not run prettier on it: padded tables break the limit. Check `CLAUDE.md` for consistency.
- `.agents/skills/gato-new-module/SKILL.md`, `gato-code-review/SKILL.md`, `gato-extend/SKILL.md` (line 54 quotes the old empty config) and `gato-security-review/SKILL.md` (line 55 says the guard does not cover raw SQL). Rules to add:
  - A read across organizations on a page needs its exit, even if it passes without one: another component may set the scope first.
  - A subscriber that looks up all organizations of a user needs an exit.
  - One handler or hand-written action, one wrapper around all its work. The architecture test does not see a branch that queries outside it, so a reviewer checks that.
  - Every domain table has `organizationId`; a foreign key between such tables is composite, so the database refuses a link across organizations.
  - A test with two organizations stays mandatory. A swallowed error hides a refusal, so assert the effect (the row), not only the command's success.

### Behaviors

1. `npx vitest run src/__tests__/architecture` -> green, including the size limit, cited paths and documented commands.
2. `grep -rn "Requests do not set the scope" docs/adrs AGENTS.md .agents` -> only the amendment that says it no longer holds.
3. Each "Decision" line of the new ADR names a test or file of T1 to T6 in "Enforcement".

### Mutations to kill

- None: no code changes.

Done when: behaviors pass and a reader who did not take part can say, from `AGENTS.md` alone, what a route handler must do.

How to verify yourself: `npm run verify`.

Gates: `npm run verify`; the `gato-code-review` skill.

## T8. Versions, reviews, PR to `main`

**Branch:** `chore/tenant-guard-t8-release` · Depends on: T1 to T7 · Status: done · Who: junior with senior review · Estimate: 0.5 day

Why: an integration branch bumps versions once (ADR-87).

Versions: see "Versions".

Seams:

- `gato/modules/core.json`, `api-keys.json`, `audit-logs.json`, `uploads.json`, `jobs.json` and `webhooks.json`, with `requiresCore` raised where a module or its shipped tests use something new from core.
- The PR description carries the release note: what is refused now; `security.requestTenantGuard`, a missing key means `"warn"`, and in that mode production is as safe as before and not safer; how to find violations (set `"error"` locally, run the integration tests, click through the pages with the dev console open); a later release makes `"error"` the default; **three new architecture tests can fail `npm test` after the update, also in `"warn"`**: wrap the entry point, use an exit, or add a reason to `tenant-guard.project.json`; tests that mock `@/shared/lib/prisma` and load the real `auth` need `authPrisma` in the mock.

### Behaviors

1. `npm run gato -- generate` -> no diff; `npm run gato -- doctor --files` -> clean; `gatoFormat` is unchanged.
2. A new project from the branch -> `src/gato.config.ts` has `requestTenantGuard: "error"`, and `npm run verify` is green in it.
3. A project of the previous release updated to the branch (`scripts/gato/ci/update-previous-release.sh`) -> its `src/gato.config.ts` is unchanged, the mode is `"warn"`, and `npm run verify` is green.
4. The `gato-security-review` skill on the whole branch -> no open finding of severity high or critical.

### Mutations to kill

- None (release task); `npm run test:mutation:gate` passes on the merged reports.

Done when: the PR `feat/tenant-guard` -> `main` is open, checks are green and a human approves.

How to verify yourself: `npm run verify`; `npm run test:integration`; `npm run test:e2e`; `npm run test:mutation:gate`.

Gates: the four commands above; the `gato-code-review` and `gato-security-review` skills.

## T8b. better-auth events and sign-up memberships belong to their own organization

Found by the review of the whole branch. better-auth writes through `authPrisma`, which has no request scope, but the event it emits is delivered in the scope of the caller. A project command in organization A that calls `auth.api.createInvitation` for organization B creates the invitation and loses its audit row in `"error"` mode, with only a log line. Same fault as C1.

Files: `src/shared/lib/tenant-scope/run-for-organization.ts` (new, exported from the index), `src/shared/lib/auth/events-plugin.ts` (`emitLogged`), `src/shared/lib/auth/user-create-hooks.ts` (`applySignupMembership`, `undoSignup` and the event loop at the end of `userCreateAfter`; the sign-up handlers keep the caller's scope), `src/shared/lib/auth/impersonation-emit.ts` and `announce-removed-memberships.ts` (use the helper, no change of behavior).

Signature: `runForOrganization<T>(organizationId: string, reason: string, fn: () => Promise<T>): Promise<T>`. It runs `fn` in the request scope of `organizationId`, whatever request scope or exit is around it. Use it only where the server knows the organization, never with an id from input.

Behaviors ("error" mode unless said otherwise; A = `org-a`, B = `org-b`):

1. In the scope of A, `runForOrganization("org-b", "reason", fn)`: a query on B inside `fn` passes, a query on A inside `fn` throws `TenantScopeError`; after it the scope is A again, also when `fn` throws.
2. Outside any scope: the same inside `fn`; afterwards no scope.
3. `runForOrganization` returns what `fn` returns and rejects with the error `fn` rejects with.
4. In the job scope of A: work for A inside `fn` passes; work for B throws `TenantScopeError`. The helper is no exit from a job: there it runs `fn` in the job's own scope, because `withoutTenantScope` throws inside a job.
5. Postgres, real audit subscriber: in the scope of A, `auth.api.createInvitation` for B gives one `member.invited` audit row with `organizationId` B and none in A. The same in `"warn"`, and without a scope.
6. Postgres: `auth.api.createInvitation` for A in the scope of A gives one audit row in A.
7. An account event without an organization (`account.password-changed`, `organizationId: null`) is emitted once with the same origin as before, in the scope of the caller.
8. A subscriber error in an auth event is still logged as `Auth event failed` and does not fail the call.
9. Postgres: in the scope of A, `auth.api.signUpEmail` with a valid invitation to B creates the user and one membership in B; `auth.signed-up` events reach the subscriber with their own organization. No membership in A.
10. Impersonation and removed memberships behave as their existing tests say.
11. Postgres: in the scope of A, `auth.api.signUpEmail` with a valid invitation to B and a sign-up handler that fails: the call fails, the user and the membership in B are gone, and the invitation is pending again, as without a scope (`undoSignup` runs in the helper too).

Not covered: creating an organization (`createOrganizationWithOwnerCommand`, also a self-service sign-up with `MULTI_ORG=true`) from code that already runs in the scope of another organization is refused in `"error"`. There is no id to open a scope with, so the caller uses `withoutTenantScope`.

Mutations to kill: `runForOrganization` without the exit; with the caller's organization instead of its argument; `emitLogged` without the helper; `applySignupMembership` outside the helper.

## T8c. Architecture checks read more import forms

Found by the CodeRabbit review of #620. The checks in `scripts/lib/architecture/` missed one form and refused two correct ones.

Files: `organization-entrypoints.ts`, `raw-sql.ts`, `source-imports.ts`; the test `integration-tests-state-the-tenant-guard-mode.test.ts`; the wrapper example in `.agents/skills/gato-new-module/SKILL.md`.

### Behaviors

1. A barrel with `export * as access from "@/shared/lib/auth/org-context"` and a route that calls `access.getOrgContext()` without a wrapper -> a finding. With `export type * as access from …` -> the barrel adds nothing to the walk.
2. A route with `const { runInRequestOrganization } = await import("@/shared/lib/tenant-scope")`, also renamed (`{ runInRequestOrganization: run }`), that runs its work in it -> no finding. A value captured from an enclosing page is still not followed.
3. `import * as tenantScope from "@/shared/lib/tenant-scope"` and raw SQL in `tenantScope.withoutTenantScope("reason", …)` or `tenantScope["withoutTenantScope"]("reason", …)` -> no finding. In `tenantScope.runInRequestOrganization(context, …)` inside that exit -> a finding. The same method name on an object that is not the module -> a finding.
4. `const { "authPrisma": client } = await import("@/shared/lib/prisma")` and `const { ["authPrisma"]: client }` outside the allowed setup -> a finding. A computed key that cannot be read (`{ [name]: client }`) -> counts as the whole module, so a finding. `{ prisma: client }` -> no finding.
5. A config replacement that states the mode only outside `default.security`, such as `{ default: {}, other: { requestTenantGuard: "error" } }` -> `statesMode: false`.
6. The checks on the repository itself -> no finding.

## T9. gatojs-docs

**Branch:** in `webamigos/gatojs-docs` · Depends on: T8 merged · Status: todo · Who: junior · Estimate: 0.5 day

Why: a project author meets the guard first as an error message.

Versions: none.

Content: the page `concepts/organizations` (what is checked, the scope, exits, to-one relations, known gaps), the configuration page (`security.requestTenantGuard`), the upgrade note with the three steps from T8, one example of a route handler with the wrapper.

### Behaviors

1. The docs build and its link check -> green.
2. The handler example pasted into a new project -> `npm run typecheck` and the T6 test pass.

### Mutations to kill

- None: documentation.

Done when: the pages are merged and `AGENTS.md` links resolve. Gates: the checks of that repository.

## T10. `"error"` by default

**Branch:** `feat/tenant-guard-default-error` · Depends on: T8, then at least one minor release and at least four weeks (both) · Status: todo · Who: senior · Estimate: 0.5 day

Why: `"warn"` protects nobody. It is a step for existing projects, not a place to stay. Spec D10.

Versions: core minor.

Seams: `requestTenantGuardOf` in `src/shared/lib/modules/gato-config-security.ts`. The release note has a `BREAKING CHANGE:` footer and says how to keep `"warn"` for a while.

### Behaviors

1. `requestTenantGuardOf({})` -> `"error"`; with `"warn"` -> `"warn"`.
2. A project without the key, a query for another organization in a command -> the command's failure code, and the query does not run.
3. The upgrade job with a project of the previous release -> `npm run verify` green.

### Mutations to kill

- The default left at `"warn"`, or an explicit `"warn"` ignored -> behavior 1.

Done when: behaviors pass and the owner has agreed to the release. How to verify yourself: remove the key in a scratch project and repeat behavior 2.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## Versions

One bump, in T8, on top of `main` at 0.129.1.

| Package or module                                           | From           | To        | `requiresCore` | Why                                                                                  |
| ----------------------------------------------------------- | -------------- | --------- | -------------- | ------------------------------------------------------------------------------------ |
| core                                                        | 0.80.0         | 0.81.0    | -              | request scope, `security.requestTenantGuard`, `authPrisma`, three architecture tests |
| `api-keys`                                                  | 0.9.2          | 0.9.3     | `>=0.81.0`     | `lockForOrganization`, one wrapper                                                   |
| `audit-logs`                                                | 0.10.1         | 0.10.2    | `>=0.81.0`     | only tests changed; they ship and use the request scope                              |
| `jobs`                                                      | 0.15.1         | 0.15.2    | `>=0.81.0`     | exits, one wrapper                                                                   |
| `uploads`                                                   | 0.12.0         | 0.12.1    | `>=0.81.0`     | wrappers                                                                             |
| `webhooks`                                                  | 0.1.0          | 0.1.1     | `>=0.81.0`     | wrappers of two inline actions, a filter on the attempts                             |
| `encryption`, `legal`, `mail-resend`, `mail-ses`, `storage` | -              | unchanged | unchanged      | no shipped file changed                                                              |
| `gatoFormat`                                                | 24             | unchanged | -              | no generated file, region or state field changes                                     |
| `gato-cli`, `create-gato-app`                               | 0.40.0, 0.6.13 | unchanged | -              | see C6                                                                               |

`mutation-gate.json`: no new critical path. If the reviewer finds an equivalent mutant, an agent proposes the `allowed` entry and a human adds it.

## Not verified

Verified since the plan was written:

- C1: the audit row of an impersonation lands in the target's organization, on real Postgres (T3 behavior 10). Taking out the exit or the inner scope fails a test.
- The two better-auth clients share one connection, on real Postgres (T3 behavior 14).

Still open:

- No page of the real app was rendered with the check on. T5 behavior 12 does it, in the E2E run before the merge. In the T5 review 15 reads of the layout and pages ran in `"error"` mode and none was refused, but without rendering the pages.
- Whether the production build really has several copies of `request-auth.ts` was not checked. The set of readers is safe either way.
- Under `use cache` the cell is empty, by the Next.js docs, so such a function gets today's check only. The repository does not use it.

## Open questions

For the owner. None blocks T1 or T2.

1. [open] Webhooks first, then T3 to T6? Recommendation: yes, see "Overlap with feat/webhooks".
2. [answered 2026-12-22: yes] May the two architecture tests fail `npm test` in an updated project that is still in `"warn"`? Recommendation: yes. It stops a build, not a customer's page, and the project can add a reason in `tenant-guard.project.json`. The command events test of webhooks works the same way.
3. [answered 2026-12-22: at least one minor release and four weeks after T8] When does T10 ship? The spec says "a later release". Recommendation: at least one minor release and four weeks after T8, once the projects of Web Amigos run in `"error"`.
