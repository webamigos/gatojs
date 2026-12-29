# Approve a workflow step from a seed script: plan

Source request: the owner, 2026-12-28. A demo seed in the `requests` example (`webamigos/gatojs-examples` #7) had to import the internal file `src/features/workflows/services/approval-round` and build an `OrgContext` by hand to give approvals. Design a public way for a script run with `tsx` to approve a step or run a transition as a member, with the same rules as the app. No spec. Base: `main` at `1f099799b` (`workflows` 0.7.0, `core` 0.109.4). Task mode: strict (`npm run task:mode`).

Integration branch: none. Status: proposed.

## Goal

- A seed calls one public function to run any transition of a workflow, approvals included, as a real member of an organization.
- The member's permissions, the workflow's rules, the event and the audit apply as in the app. No bypass.
- The function runs only in a script outside production, never in a request or a job.

## Verified current state

| #   | Claim of the request                             | Verdict                                                       | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | The public way to approve loads next-intl        | Not quite. The write path is free of it; the **round** is not | `@/features/workflows/api` exports `applyTransition`, `auditTransition`, `deleteStatusHistory`, `restartWaiting`, `runSystemTransition`, `runTransition`, `startWorkflow` (`src/features/workflows/api.ts:1-7`). None of them reaches `next`, `next-intl`, `react` or `server-only`; `src/features/workflows/__tests__/api-worker-safety.test.ts:42-53` checks it for the worker graph. An approval needs `input.round` (`services/approval-round.ts:37-44`, `assertSameRound`), and the only public source of the round is `availableTransitions` in `server.ts:10`, which imports `services/available-transitions.ts:1` (`import "server-only"`) and `workflow-labels.ts:1` (`next-intl/server`). `tsx` has no stub for either; the worker has (`src/features/jobs/worker/esbuild-options.ts:12-21`) |
| 2   | The seed imports an internal file                | Confirmed                                                     | `requests/scripts/lib/demo-requests.ts:6` in the examples repository imports `approvalRound` from `services/approval-round`, and its comment at `:161-162` gives the reason of row 1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 3   | The seed's actor is trusted, not checked         | Confirmed, and it is the bigger problem                       | `demoContext` builds an `OrgContext` with any `orgRole` (`demo-requests.ts:143-159`). `actorRefusal` asks `can(actor, permission)` (`services/transition-rules.ts:5-27`), which reads the role from the object (`src/shared/lib/auth/permissions.ts:189`); nobody checks that the user is a member. Fine after `getOrgContext()`, wrong for a script                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 4   | The seed writes no event and no audit            | Confirmed                                                     | It calls `applyTransition` in its own `$transaction` (`demo-requests.ts:183-189`). The event and the audit come only from `commitTransition` (`services/commit-transition.ts:20-46`), through `runTransition` (needs an `OrgContext` from a session) or `runSystemTransition` (only in a job, `run-system-transition.ts:17-19`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 5   | A job cannot approve                             | Confirmed, by design                                          | `acceptApproval` refuses a job actor with `workflows.transition-not-allowed` (`services/record-approval.ts:65-67`); decided in `docs/plans/2026-12-27-workflow-approvals.md` (T2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 6   | A worker-safe member context exists              | Yes, private                                                  | `memberContext` in `services/digest-recipients.ts:16-31` builds an `OrgContext` from a `Member` row with `resolveMemberRole(roleCatalog, role)`, `serviceMode: false`, `impersonatedBy: null`; members are read with `activeUserWhere(now)` (`:38-42`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 7   | `assertSeedAllowed`                              | Exists, unused                                                | `src/shared/lib/seed/assert-seed-allowed.ts:11`: allows `TARGET_ENV` `local`, `test`, `e2e`, `ci`, `staging`; otherwise throws `seeding is not allowed in TARGET_ENV=<env>`. No caller in `src` or `scripts`. The example uses its own `assertLocal` (`requests/scripts/seed-demo.ts:14`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 8   | An entry with restricted callers exists          | Yes: `import.ts`                                              | `src/features/workflows/import.ts` exports `importStatusHistory`; `__tests__/history-import-callers.test.ts` forbids it in `src/app/`, `"use server"` and `"use client"` files and in re-exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 9   | The audit channel of a script                    | `WEB` today                                                   | `auditActor` sets no channel (`src/shared/lib/audit.ts:66-80`); `withDefaultOrigin` sets `SYSTEM` only in a job or an import (`:104-113`); the column defaults to `WEB` (`prisma/schema/audit-logs.prisma:17`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 10  | "The docs say a seed cannot approve such a step" | Not found in this repository                                  | No such sentence in `docs/`, `.agents/skills/` or `gato/`. The only statement is the example's comment (row 2). `gatojs-docs` `modules/workflows.mdx` has no seed section. The skill names the three public ways (`.agents/skills/gato-new-module/SKILL.md:254-263`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Decisions with options

1. **The API.** (a) Export `approvalRound` from `api.ts`; the seed keeps building its own context. (b) `applyTransition` with an explicit `{ organizationId, actorUserId }`. (c) A new function that takes a member, loads and checks it, computes the round, and commits with the event and the audit. **Chosen: (c)**, `seedTransition`. (a) keeps the trusted, unchecked actor of row 3 and still writes no event or audit. (b) changes a function that request code uses after `getOrgContext()`; a seed-only shape does not belong there.
2. **Where.** A separate entry `src/features/workflows/seed.ts`, like `import.ts`, with a callers test. A function that acts as any member must not be one import away from a server action.
3. **Who may call it at runtime.** `assertSeedAllowed(resolveTargetEnv(process.env))`, and a refusal inside any organization scope (a request, a command, `runForOrganization`) and inside a job. A job keeps its own rule: it cannot approve (row 5).
4. **The actor.** The `Member` row of `(organizationId, userId)` with an active user, turned into an `OrgContext` by `memberContext` (moved out of `digest-recipients.ts` into `services/member-context.ts`, used by both). `userRole: "user"`, `serviceMode: false`, `impersonatedBy: null`: a seed never acts in service mode or as an impersonator, so those rules have nothing to confirm, and a superadmin without a membership is refused.
5. **The round.** Computed inside `seedTransition` from the record, with the same `approvalRound`; `acceptApproval` checks it again under the lock, as for a person.
6. **Event and audit.** Through `commitTransition` with the caller's `announce`, as `runTransition`. The audit row gets `channel: "SYSTEM"`: the change was not made in the web app. `commitTransition` gains an optional audit channel; no core change.
7. **Messages.** None new. A refusal is a `DomainError` with the existing code; a script prints the code.

## Decisions (owner delegated: "best for both repositories")

All three questions take the recommended option: (1) `seedTransition` in `@/features/workflows/seed`; (2) the caller's `announce` decides about events; (3) `assertSeedAllowed` keeps refusing `TARGET_ENV=production`; a public demo instance uses its own target (`demo`) or is seeded before the switch.

Original questions:

1. Name and place: `seedTransition` in `@/features/workflows/seed` (recommended), or a name without "seed" (for example `transitionAsMember`) for other scripts such as a one-time data fix?
2. Events: the caller's `announce` decides (recommended; a demo may want the waiting list and its mail to fill), or always dropped, as in an import?
3. A public demo instance runs with `TARGET_ENV=production`, so `assertSeedAllowed` refuses it there. Keep that (recommended: seed the demo from a `staging` target or before the switch), or add a separate opt-in?

## Pull requests

| Task | Repository                  | Branch                           |
| ---- | --------------------------- | -------------------------------- |
| T1   | `webamigos/gatojs`          | `feat/workflows-seed-transition` |
| T2   | `webamigos/gatojs-docs`     | `docs/workflows-seed`            |
| T3   | `webamigos/gatojs-examples` | `fix/requests-seed-public-api`   |

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <files>` (the integration tests through `npm run test:mutation:integration` for the service).
4. Gates, as listed in each task.

## Messages and locale

No new user-visible message. The refusals reuse existing codes with texts in `pl` and `en`: `core.denied`, `workflows.already-approved`, `workflows.approval-not-needed`, `workflows.status-changed`, `workflows.record-not-found`, `workflows.transition-not-allowed`. The two `Error` texts below are for developers running a script, in English, like `assertSeedAllowed`.

## Waves

| Wave | Tasks  | Notes                                        |
| ---- | ------ | -------------------------------------------- |
| 1    | T1     | The API                                      |
| 2    | T2, T3 | After T1 is released; different repositories |

## T1. `seedTransition` in `@/features/workflows/seed`

**Branch:** `feat/workflows-seed-transition` · Depends on: none · Status: todo

Versions: `workflows` minor (0.7.0 → 0.8.0); `requiresCore` unchanged (`>=0.109.3` already has `assertSeedAllowed` and `resolveTargetEnv`).

Seams:

- `src/features/workflows/seed.ts` (new entry): `export { seedTransition, type SeedMember, type SeedTransitionInput } from "./services/seed-transition";`.
- `src/features/workflows/services/seed-transition.ts` (new):
  - `export interface SeedMember { organizationId: string; userId: string }`
  - `export type SeedTransitionInput = Omit<TransitionInput, "round">`
  - `export async function seedTransition(workflow: Workflow, member: SeedMember, input: SeedTransitionInput, announce: Announce<void> | Announce<EmitResult>): Promise<StatusTransition>`
  - Order: `assertSeedAllowed`, the scope refusal, the member, the round (only for a transition with `approvals`), then `commitTransition(..., { auditChannel: "SYSTEM" })`, all inside `runInOrganizationScope(member.organizationId, …)` so the tenant guard sees one organization.
- `src/features/workflows/services/member-context.ts` (new): `export function memberContext(organization: { organizationId: string; timezone: string }, member: { userId: string; role: string }): OrgContext`; `services/digest-recipients.ts` imports it instead of its private copy.
- `src/features/workflows/services/commit-transition.ts`: `commitTransition(workflow, actor, input, announce, condition = {}, options: { auditChannel?: "SYSTEM" } = {})`; `services/audit-transition.ts`: `auditAppliedTransition(workflow, actor, applied, channel?: "SYSTEM")`.
- Tests: `src/features/workflows/services/__tests__/seed-transition.integration.test.ts`, `src/features/workflows/__tests__/seed-transition-callers.test.ts` (same method as `history-import-callers.test.ts`), one more case in `__tests__/api-worker-safety.test.ts`, `services/__tests__/member-context.test.ts`.
- `.agents/skills/gato-new-module/SKILL.md:254-263`: a fourth way, "a seed script: `seedTransition` from `@/features/workflows/seed`".

### Behaviors

The fixture: `invoiceWorkflow` (`src/features/workflows/__tests__/invoice-workflow-fixture.ts`; an `Invitation` plays the invoice, `role` = amount, `inviterId` = author). `approve` needs `invoices.approve-department` and `invoices.approve-finance` when the amount is above 10 000, and refuses the author with `invoices.own-invoice`. Organization A: author `U1` (custom role with `invoices.submit`), `D` (role with `invoices.decide` and `invoices.approve-department`), `F` (role with `invoices.decide` and `invoices.approve-finance`), `M` (plain `member`). Organization B: `X`, owner of B. Invoice `R` in A: status `submitted`, `role` `"20000"`, `inviterId` `U1`. `TARGET_ENV=test`, a recording `announce`.

1. `seedTransition(invoiceWorkflow, { organizationId: A, userId: D }, { recordId: R, transition: "approve", from: "submitted" }, announce)` → returns `{ workflow: "invoices.invoice", recordId: R, statusChangeId: <the new row's id>, transition: "approve", from: "submitted", to: "submitted" }`; `R.status` is `"submitted"`; one `StatusChange` row with `actorUserId` `D`, `approvalFor` `"invoices.approve-department"`, a 64-character `approvalRound`, `serviceMode` `false`; `announce` called 0 times; one audit row: `action` `"workflow.approval_recorded"`, `actorUserId` `D`, `channel` `"SYSTEM"`, `serviceMode` `false`, `impersonatedBy` `null`.
2. Then the same call for `F` → `to: "approved"`; `R.status` is `"approved"`; `announce` called once with the change `{ ..., transition: "approve", from: "submitted", to: "approved" }`; audit `action` `"workflow.status_changed"`, `channel` `"SYSTEM"`.
3. `D` again after Behavior 1 → rejects with a `DomainError` whose `code` is `"workflows.already-approved"`; still one `StatusChange` row for `R`.
4. `M` (no `invoices.decide`) → `"core.denied"`; no row.
5. `{ organizationId: A, userId: X }` (`X` is a member of B only) → `"core.denied"`; no row in A or B.
6. `{ organizationId: B, userId: X }` with `recordId: R` (A's record) → `"workflows.record-not-found"`; `R` unchanged, no row in A.
7. `U1` approving own `R` → `"invoices.own-invoice"`.
8. `D` with `from: "submitted"` while `R` is `approved` → `"workflows.status-changed"` (with `from: "draft"` the engine refuses first with `workflows.transition-not-allowed`, because `approve` starts only from `submitted`).
9. A member of A whose user is banned (`activeUserWhere` false) → `"core.denied"`.
10. A global `superadmin` without a membership in A → `"core.denied"`.
11. `U1` runs `submit` on a `draft` invoice (no approvals) → `to: "submitted"`, `announce` once, audit `"workflow.status_changed"` with `channel` `"SYSTEM"`.
12. `TARGET_ENV=production` → rejects with `Error` `seeding is not allowed in TARGET_ENV=production`; no query reaches `member` (no row anywhere).
13. Inside `runInJobScope(...)` → `Error` `seedTransition runs only in a script, outside a request, a command and a job`; no row.
14. Inside `runInOrganizationScope(A, ...)` → the same `Error`; no row.
    Inside `runInRequestOrganization({ organizationId: A }, ...)` and `runCommandInOrganization(...)` → the same `Error`; no row (a request and a command keep their organization in another store).
15. `memberContext({ organizationId: "o1", timezone: "Europe/Warsaw" }, { userId: "u1", role: "admin" })` → `{ userId: "u1", organizationId: "o1", orgRole: "admin", memberRole: "admin", userRole: "user", serviceMode: false, impersonatedBy: null, timezone: "Europe/Warsaw" }`.
16. Callers test: a fixture `src/app/x/page.ts` importing `@/features/workflows/seed` → `forbiddenCallers(root)` = `["src/app/x/page.ts"]`; a `"use server"` file and a `"use client"` file → listed; a file re-exporting it → listed; `src/features/x/scripts/seed.ts` and `scripts/seed-demo.ts` → `[]`; the real repository → `[]`.
17. Worker safety: a worker file importing `@/features/workflows/seed` → `findWorkerGraphViolations(root)` has no line for it; and the static import graph of `src/features/workflows/seed.ts` contains no `server-only` and no `next-intl` (a dynamic `import()` inside a job handler, as in `webhooks/jobs.ts`, never loads in a script) (a new assertion: `server-only` is not in the worker rules, `scripts/lib/architecture/worker-graph.ts:45-59`, and `tsx` cannot load it).
18. The existing tests of `digest-recipients` and `send-waiting-digests` pass unchanged.

### Mutations to kill

- The member query without the `organizationId` filter → Behavior 5 fails (`X` passes with B's role).
- `activeUserWhere` dropped → Behavior 9 fails.
- The `OrgContext` built from the input instead of the `Member` row (for example `orgRole: "owner"`) → Behaviors 4 and 10 fail.
- `assertSeedAllowed` skipped → Behavior 12 fails.
- The job or the organization-scope refusal removed → Behavior 13 or 14 fails.
- The round computed for another transition name, or not passed → Behavior 1 fails with `workflows.record-changed`.
- `auditChannel` ignored → Behavior 1 fails (`WEB`).
- `announce` called for a `from === to` change → Behavior 1 fails.
- `memberContext` with `serviceMode: true` or `impersonatedBy` set → Behavior 15 fails; with `impersonatedBy` set, Behavior 1 fails with `core.impersonation-blocked`.
- The callers test's directive check removed → Behavior 16 fails.

Gates: `npm run verify`; `npm run test:integration` (data code; `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL` pointed at the task's own containers); `npm run test:mutation:task -- src/features/workflows/services/seed-transition.ts,src/features/workflows/services/member-context.ts,src/features/workflows/services/commit-transition.ts,src/features/workflows/services/audit-transition.ts`; the `gato-code-review` skill; the `gato-security-review` skill (a function that acts as a member).

## T2. Documentation in `gatojs-docs`

**Branch:** `docs/workflows-seed` in `webamigos/gatojs-docs` · Depends on: T1 released · Status: todo

Versions: none.

- `modules/workflows.mdx`: a section "Demo data and seeds": `seedTransition` with a short script, what it checks (a real member, the same rules, the round, the event through `announce`, the audit as `SYSTEM`), where it refuses (`TARGET_ENV` `production`, a request, a command, a job), and why a job cannot approve.
- `release-notes.mdx`: the `workflows` 0.8.0 entry.

Gates: the checks of the `gatojs-docs` repository.

## T3. Follow-up: the `requests` example uses the public API

**Branch:** `fix/requests-seed-public-api` in `webamigos/gatojs-examples` · Depends on: T1 released · Status: todo

Versions: the example moves to the GatoJS release with `workflows` 0.8.0.

- `requests/scripts/lib/demo-requests.ts`: `seedTransition` from `@/features/workflows/seed` replaces `applyTransition`, the import of `services/approval-round` (`:6`), `demoContext` (`:143-159`), the local `approvalRound` (`:161-171`) and its comment.
- `requests/scripts/seed-demo.ts`: `assertSeedAllowed` replaces `assertLocal` when the owner agrees (question 3).
- The demo data must still show the same records: the example's own seed test (or a manual run against a fresh database) lists the same statuses and numbers of approvals as before.

Gates: the checks of the `gatojs-examples` repository; a run of the seed on a fresh local database.

## Gates

- `npm run verify` and `npm run test:integration` for T1.
- The `gato-security-review` skill for T1.

## Versions

| Pull request | `workflows` | `core` |
| ------------ | ----------- | ------ |
| T1           | 0.8.0       | -      |

The number is an example: the pull request takes the next free one when it merges. `.gato/state.json` changes with `gato state sync`.

## Sizes

| Task | Size | Why                                                                                                                                    |
| ---- | ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| T1   | M    | One service of about 80 lines, a moved helper, a small change in two files; most of the work is 18 behaviors, half of them on Postgres |
| T2   | S    | One section                                                                                                                            |
| T3   | S    | One file shrinks                                                                                                                       |

## Not checked

- Whether the `requests` example has a test of its seed. If it has none, T3 is checked by a run on a fresh database.
