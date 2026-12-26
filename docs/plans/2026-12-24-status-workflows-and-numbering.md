# Status workflows and document numbering: plan

Status: **accepted by the owner on 2026-12-24**, with every recommendation in "Questions for the owner". N1 to N3 are released, W1 to W6 are done and wait for the release. Decisions: [ADR-116](../adrs/116-a-document-number-comes-from-a-counter-row-in-the-callers-transaction-and-the-database-decides-about-uniqueness.md) and [ADR-118](../adrs/118-a-status-change-is-an-update-with-a-condition-on-the-old-status-made-by-one-engine-through-the-projects-own-command.md). Spec: [`2026-12-16-business-records.md`](../specs/2026-12-16-business-records.md), sections 1 and 2 only. The owner accepted that scope on 2026-12-22. Everything else in the spec is out.

Base when written: `afba83b9` (branch `feat/lists-last-gaps`, GatoJS 0.134.0, core 0.89.0, audit-logs 0.13.0, gato-cli 0.41.0, create-gato-app 0.6.16, `gatoFormat` 25). Line numbers are from it. Task mode: strict.

Integration branches: `feat/numbering` for N1 to N3, `feat/workflows` for W1 to W6. Both start from `origin/main`. `main` gets each module once, complete.

**Changes after the plan was accepted (numbering).** A manual number may be at most `maxSkip` (default 10,000) ahead of the counter; a larger one is refused with `numbering.number-too-far-ahead`. A period without free numbers gives `numbering.numbers-used-up`. Two keys with the same model, field and format are refused. The functions that move the counter do not accept the root Prisma client, only a transaction. Where a task below says something else, this paragraph is right.

**Changes after the plan was accepted (workflows).** Where a decision or a task below says something else, this list is right.

- `refuse` gets the old status and the `updatedAt` from before the change. The name `updatedAt` is the convention.
- `onTransition(tx, change, { organizationId, actorUserId })` has a third argument.
- `auditTransition(workflow, actor, change)` is part of `api.ts`, for a command that uses `applyTransition`.
- `runSystemTransition` returns the `StatusTransition`, not an `OperationResult`, and throws its refusals. Like `applyTransition` with the context of a job, it works only inside a job.
- In a job the callback must return the result of `emitEvent`; the types check it. In `runTransition` it may return nothing, because `emit` of a command returns nothing. A project that calls `emitEvent` there must return its result, otherwise `afterCommit` is lost.
- The user of a job was deleted in the meantime: `actorUserId` is empty in the history and in the audit log.
- `Member`, `StatusChange` and the field `Invitation.role` cannot be used in a workflow. Several workflows on one model and field are allowed; a record belongs to one of them.
- A change in service mode shows only "Support" in the history, without a name. A change during impersonation shows the name of the account and "Support" (D11).
- A project deletes the record first and then its history, in one transaction (D8).
- The menu stays disabled until the page has refreshed, and `TransitionActions` has an optional `recordLabel`.
- Two more texts: `workflows.errors.reason-too-long` and `workflows.history-changed-to`.

## The plan in short

- Two optional modules, `numbering` and `workflows`. Neither needs the other.
- A project describes a workflow or a number format as a **typed object in its own code** and passes that object to module functions. There is no registry, no new generated file and no new `gatoFormat`. This differs from the spec, see D2.
- The project owns the command (`requests.transition`). The module owns the rules, the lock, the history and the UI pieces.
- 9 tasks, about 19 working days of one person. The smallest useful release is `numbering` alone: 6 days.

## Who this plan is for

A developer who joins in January 2027 should be able to take any task. Read first: `AGENTS.md` ("Data and organizations", "Tests that try to break the code"), "Decisions" and "Example" below, "Rules for every task", then the task. Useful skills: `gato-task` (how a task runs), `gato-ship` (task to pull request), `gato-new-module`, `gato-code-review`, `gato-security-review`.

Words used here:

- **Record**: a row of the project's own model, for example one `Request`.
- **Workflow**: the statuses of one kind of record and the allowed transitions between them.
- **Transition**: a named step, for example `approve`, from one or more statuses to one status.
- **History**: the rows of `StatusChange`, one for each transition.
- **Sequence**: the counter behind numbers, one row per organization, key and period.
- **Period**: the time in which a counter runs before it starts again at 1, for example `2027-01`.
- **Fixture**: a small project module kept in this repository for tests. CI copies it into a generated project.

## Tasks

Days are working days of one person, tests and review included. **S**: senior. **J**: junior with a senior review.

| Task | What                                                      | Depends on | Who | Days   | Goes to          |
| ---- | --------------------------------------------------------- | ---------- | --- | ------ | ---------------- |
| N1   | `numbering` module: format, periods, definition           | none       | J   | 2      | `feat/numbering` |
| N2   | `numbering`: counter, manual numbers, preview             | N1         | S   | 2      | `feat/numbering` |
| N3   | `numbering`: fixture, generated project, docs, release    | N2         | J   | 2      | `main`           |
|      | **Release A: numbering**                                  |            |     | **6**  |                  |
| W1   | `workflows` module: definition, types, history table      | none       | S   | 2      | `feat/workflows` |
| W2   | `workflows`: the transition engine                        | W1         | S   | 3      | `feat/workflows` |
| W3   | `workflows`: available transitions, status views, history | W2         | J   | 1.5    | `feat/workflows` |
| W4   | `workflows`: badge, action menu with reason, history list | W3         | J   | 2.5    | `feat/workflows` |
| W5   | Fixture with a workflow, browser tests, generated project | W4, N3     | S   | 2.5    | `feat/workflows` |
| W6   | `workflows`: docs, ADR, skills, release                   | W5         | J   | 1.5    | `main`           |
|      | **Release B: workflows**                                  |            |     | **13** |                  |
|      | **Both**                                                  |            |     | **19** |                  |

| Wave | Tasks  | Notes                                                                   |
| ---- | ------ | ----------------------------------------------------------------------- |
| 1    | N1, W1 | Different modules. Both change `.gato/state.json`: the second one syncs |
| 2    | N2, W2 | The two tasks with locks. Give both to a senior                         |
| 3    | N3, W3 | N3 releases numbering                                                   |
| 4    | W4     |                                                                         |
| 5    | W5     | Merge `main` into `feat/workflows` first: W5 extends the fixture of N3  |
| 6    | W6     | Releases workflows                                                      |

The spec guessed 8 to 11 days. It did not count the generated project, browser tests, manual numbers, history of deleted accounts, documentation and two releases.

**Smallest first release: numbering (N1 to N3).** It has no UI and no dependency, and any app with invoices, orders or requests can use it at once. It also builds the fixture that W5 needs. If time before the 1.0 milestone is short, release workflows without the action menu: drop the menu from W4 (1 day less). A project then writes its own buttons, and the rules and the history are the same.

## Example: what a project writes

A project module `requests` with a status, transitions and a number. The fixture of N3 and W5 is this code, so the example is compiled and tested in CI.

**1. Install.** `npm run gato -- add numbering` and `npm run gato -- add workflows`, then a migration.

**2. Model**, `prisma/schema/requests.prisma`:

```prisma
model Request {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  number         String
  title          String
  status         String   @default("draft")
  createdById    String?  @map("created_by_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  createdBy    User?        @relation(fields: [createdById], references: [id], onDelete: SetNull)

  @@unique([organizationId, number])
  @@index([organizationId, status])
  @@map("requests")
}
```

**3. Number**, `src/features/requests/request-numbers.ts`:

```ts
import { defineNumbering } from "@/features/numbering/define-numbering";

export const requestNumbers = defineNumbering({
  key: "requests.request",
  model: "Request",
  field: "number",
  format: "REQ/{n}/{MM}/{YYYY}",
  reset: "monthly",
});
```

**4. Workflow**, `src/features/requests/request-workflow.ts`:

```ts
import { defineWorkflow } from "@/features/workflows/define-workflow";

export const requestWorkflow = defineWorkflow({
  key: "requests.request",
  model: "Request",
  field: "status",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
    cancelled: { labelKey: "status-cancelled", badge: "destructive" },
  },
  transitions: {
    submit: {
      from: ["draft"],
      to: "submitted",
      permission: "requests.submit",
      labelKey: "transition-submit",
    },
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: "requests.approve",
      labelKey: "transition-approve",
      refuse: (request, { userId }) =>
        userId !== null && request.createdById === userId
          ? "requests.own-request"
          : null,
    },
    cancel: {
      from: ["draft", "submitted", "approved"],
      to: "cancelled",
      permission: "requests.cancel",
      labelKey: "transition-cancel",
      reason: "required",
      destructive: true,
    },
  },
});
```

**5. Module and events.** `module.ts` has `requires: ["workflows", "numbering"]`, `commands: ["requests.create", "requests.transition"]` and the three permissions. `extension-points.json` describes the permissions, commands and events. `events.ts`:

```ts
import { z } from "zod";
import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "requests.created": z.object({ requestId: z.string() }),
  "requests.request-transitioned": statusTransitionEvent,
});
```

**6. Create command**, the part inside `run`:

```ts
const request = await prisma.$transaction(async (tx) => {
  const { number } = await nextNumber(tx, context, requestNumbers);
  const created = await tx.request.create({
    data: {
      organizationId: context.organizationId,
      createdById: context.userId,
      number,
      title,
    },
    select: { id: true, number: true },
  });
  await startWorkflow(tx, requestWorkflow, context, created.id);
  await emit("requests.created", { requestId: created.id }, { tx });
  return created;
});
```

**7. Transition command**, the whole file `src/features/requests/services/commands/transition-request-command.ts`:

```ts
"use server";

import { runTransition } from "@/features/workflows/api";
import {
  transitionInputSchema,
  type StatusTransition,
} from "@/features/workflows/contracts/transition.schemas";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { requestWorkflow } from "../../request-workflow";

const transitionRequest = defineCommand({
  key: "requests.transition",
  module: "requests",
  access: "module",
  input: transitionInputSchema,
  failureCode: "requests.transition-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.request-transitioned"],
  run: (input, context, emit) =>
    runTransition(requestWorkflow, context, input, (tx, change) =>
      emit("requests.request-transitioned", change, { tx }),
    ),
});

export async function transitionRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<StatusTransition>> {
  return runCommand(transitionRequest, input, confirmation);
}
```

**8. Page**, the part that shows the status:

```tsx
<StatusBadge view={statusView(views, request.status)} />
<TransitionActions
  action={transitionRequestCommand}
  recordId={request.id}
  recordLabel={request.number}
  status={request.status}
  transitions={await availableTransitions(requestWorkflow, context, request)}
/>
<StatusHistory workflow={requestWorkflow} recordId={request.id} />
```

## What the code gives us today (checked)

| Need                                 | What is there                                                                                                                                                                                                                                                                | What it means for this plan                                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Command with guards and confirmation | `runCommand`, `src/shared/lib/commands/run-command.ts:401-431`: session, impersonation block, service-mode confirmation, input, permission, organization scope, `before` hooks, `run`, events                                                                                | We reuse all of it. One command has one `permission`, so a permission per transition is checked inside `run` |
| One command object per key           | `assertSingleObjectPerKey`, `run-command.ts:122`. The key must start with its module (`define-command.ts:228`) and be listed in `module.ts`                                                                                                                                  | A project command is one constant in one file, not made on each call                                         |
| Hooks                                | Only `before` hooks (ADR-62). Reactions are events                                                                                                                                                                                                                           | Other modules can stop `requests.transition` in `command-hooks.ts`                                           |
| Events                               | The name must start with the module that declares it (`src/shared/lib/events/event-bus.ts:171`). Names and payloads are static types                                                                                                                                         | A shared command in `workflows` cannot emit `requests.request-transitioned`. This is the main reason for D2  |
| Emit in the transaction              | `emit(name, payload, { tx })`, `run-command.ts:308-329`. Queued subscribers join the transaction (`event-bus.ts:455`); the others run after `run` succeeds                                                                                                                   | A webhook or a job for a transition cannot get lost                                                          |
| Every writing command emits an event | `src/__tests__/command-events-guard.test.ts` (ADR-106)                                                                                                                                                                                                                       | The example emits. The test does not see writes inside another feature, so the review checks it              |
| Audit                                | `trackAudit` and `auditActor`, `src/shared/lib/audit.ts:45-98`. In a job the channel is `SYSTEM`                                                                                                                                                                             | One audit row per transition. `<AuditTrail>` works for a record                                              |
| Permissions                          | `can(context, key)`, `src/shared/lib/auth/permissions.ts:189`; it throws for an undeclared key. The type `PermissionKey` is generated from `extension-points.json`                                                                                                           | `permission` in a transition has the type `PermissionKey`: a typing mistake does not compile                 |
| Tenant guard                         | ADR-110. Raw SQL is refused in a request. A compound key such as `organizationId_key_period` is understood (`src/shared/lib/tenant-scope/organization-scope-check.ts:172`)                                                                                                   | Locks come from normal Prisma writes, not from `SELECT … FOR UPDATE`                                         |
| Advisory lock                        | `lockForOrganization`, `src/shared/lib/tenant-scope/organization-lock.ts:35`, used in `api-key-commands.ts:73`                                                                                                                                                               | Not needed. A row lock is enough for both modules                                                            |
| Timezone                             | `context.timezone` in `OrgContext` (`src/shared/lib/auth/org-context.ts:31`) and in a job context (`src/shared/lib/jobs/define-jobs.ts:39`). No function gives "the calendar day in a zone": `api-keys` has a private one (`src/features/api-keys/services/expiry-day.ts:3`) | N1 adds `calendarDayInTimeZone` to the shared timezone library                                               |
| Module texts                         | `src/features/<x>/i18n/<locale>.json`; an error code `requests.own-request` is read from `requests` → `errors.own-request` for any module (`src/shared/lib/commands/command-errors.ts`)                                                                                      | Labels and refusal texts stay in the project's own files                                                     |
| Lists                                | ADR-114: `readListParams`, `loadPage`, `DataTable`                                                                                                                                                                                                                           | The status filter of a list is the project's own condition. Badges and actions fit in table cells            |
| Audit log view                       | `src/features/audit-logs/components/audit-trail.tsx:41` shows "System" for every row without an actor, also after an account was deleted                                                                                                                                     | The history must keep the two cases apart (D9)                                                               |
| Jobs                                 | `jobOrigin`, `src/shared/lib/jobs/origin.ts:11`, carries the actor and service mode but **not** `impersonatedBy`                                                                                                                                                             | A transition made by a job cannot say that the person who started it was impersonated. Known limit           |
| MCP                                  | Not on `main`. The [MCP plan](2026-11-28-mcp-module.md) is read-only first. Its principal comes through `getOrgContext()`                                                                                                                                                    | Nothing to build now. A later write tool calls the project's command and gets the same rules                 |

### Tried before writing

These were run on 2026-12-24 with Prisma 7.10 and Postgres 16, in a throwaway database:

- 40 transactions at once took a number with `upsert` and `increment`; 4 of them rolled back. The other 36 got exactly 1 to 36. Prisma sent one `INSERT … ON CONFLICT … DO UPDATE`. (An `upsert` with an **empty** `update` behaves differently, see [the lesson](../lessons/prisma-upsert-with-an-empty-update-races-on-postgres.md).)
- Two transitions at once on one record with `updateMany({ where: { id, organizationId, status: "submitted" } })`: one changed 1 row, the other 0.
- The types of `defineWorkflow` and `defineNumbering` compile against the generated Prisma client. They refuse a model without `organizationId`, a field that is not text, an unknown status, a value outside a Prisma enum, and a number field without `@@unique([organizationId, <field>])`.

## Decisions

"Recommended" is what the tasks below build.

### Shape

| #   | Question                         | Recommended                                                                                                          | Alternative, and why not                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Core or modules, one or two      | Two optional modules, `numbering` and `workflows` (spec B2)                                                          | **Core**: every project would get two tables it may not use. **One module**: an app with invoice numbers and no approvals would carry the history table and the UI. The two share no code                                                                                                                                                                                                                                                          |
| D2  | Registry or plain object         | `defineWorkflow({...})` and `defineNumbering({...})` return an object. The project imports it where it is needed     | The spec has `defineWorkflows` and one shared command found by key. It needs a new file kind, see the list below. The shared command cannot emit an event named after the record, cannot use the record module's access rule or its hooks, and webhook users could not choose "request approved" without getting every other record. The gain, changing another module's workflow without ejecting, has no user: no GatoJS module ships a workflow |
| D3  | How the engine reaches the model | The definition names the Prisma model and field. The engine calls that model and always adds `organizationId` itself | **Functions written by the project** (`find`, `update`): more code in each project, and each one can forget the organization or the status condition                                                                                                                                                                                                                                                                                               |
| D4  | Which columns                    | Status is a text column or a Prisma enum. History columns are text                                                   | **Enum only**: a Prisma enum value cannot contain `-`, and removing one is hard in Postgres. With an enum the types still check the names                                                                                                                                                                                                                                                                                                          |

What the registry in D2 would cost, about 2.5 days: `detectFeature` in `packages/gato-cli/src/generate/index.ts:95`, the import and the list in `registry.ts:297` and `:465`, a new kind in `CATALOG_KINDS` and `FILE_KEY_TO_KIND` (`extension-points.ts:32`, `:55`), the worker file pattern in `scripts/lib/architecture/worker-graph.ts:7`, `gatoFormat` 26 in `gato/gato.json`, `packages/gato-cli/src/source/format.ts` and `packages/create-gato-app/src/gato-format.ts`, the CLI bundle, both npm packages, the CLI fixtures and an ADR. It can be added later without breaking projects: a registry would collect the same objects.

### Workflows

| #   | Question                               | Recommended                                                                                                                                                                                                                                                                                                                                                                                                                                           | Alternative, and why not                                                                                                                     |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| D5  | Two transitions at once                | The caller sends the status it saw (`from`). The engine updates with `where: { id, organizationId, status: from }`. The first wins, the second gets `workflows.status-changed`. No retry                                                                                                                                                                                                                                                              | **Read, check, write**: both can win. **Not sending `from`**: a person who saw "draft" could cancel a request that was approved a second ago |
| D6  | Conditions on the record               | `refuse(record, { userId })` returns an error code or `null`. It runs **after** the update, in the same transaction, so the row is locked and cannot change. A refusal rolls back. The UI uses the same function to hide an action. It must be a pure function                                                                                                                                                                                        | **Before the update**: another request can change the record between the check and the write                                                 |
| D7  | Hooks before and after                 | Before: `before` hooks on the project's command. In the transaction: `onTransition(tx, change)`, for writes that must succeed together. After: event subscribers                                                                                                                                                                                                                                                                                      | A new hook system: a third way to do the same                                                                                                |
| D8  | A record or an organization is deleted | Organization: history goes with it (`onDelete: Cascade`). Record: the project's delete command calls `deleteStatusHistory(tx, workflow, context, recordId)` in the same transaction                                                                                                                                                                                                                                                                   | **Foreign key to the record**: impossible with one table for all models. **Keep forever**: reasons can hold personal data                    |
| D9  | The actor's account is deleted         | The row stays, `actorUserId` becomes empty (`onDelete: SetNull`), the list shows "Deleted account". A column `source` (`user` or `system`) keeps it apart from a job                                                                                                                                                                                                                                                                                  | **Copy the name into the row**: it would survive the deletion of the account                                                                 |
| D10 | A status is renamed or removed         | New label: change the text, the status name stays. New name: one SQL migration for the record table and `status_changes` (the docs have the text). Removed but still in rows: nothing breaks; the badge shows the raw name in `outline`, there are no actions, and the log gets one `WORKFLOW_STATUS_UNKNOWN` per process and name. To let records leave an old status, keep it with `retired: true`: it can be in `from`, never in `to` or `initial` | **Fail on an unknown status**: one old row would break a whole list page                                                                     |
| D11 | Service mode and impersonation         | The history stores `serviceMode` and `impersonatedBy`. The list shows "Support" next to the name, without the name of the impersonating person; that name is in the audit log. A transition can set `blockedWhenImpersonating: true`, for example for approvals                                                                                                                                                                                       | **Show the name to everyone**: every member with access to the module would see it. The audit log is for owners and admins                   |
| D12 | Transitions from a job                 | `runSystemTransition` takes the job context. It checks the statuses, `reason` and `refuse`, but no permission: a job has no session. `source` is `system`                                                                                                                                                                                                                                                                                             | **A made-up admin context**: the history would show a person who did nothing                                                                 |
| D13 | Transitions from MCP                   | Nothing now. The column `source` is text, so `mcp` can be added without a migration                                                                                                                                                                                                                                                                                                                                                                   | An enum: needs a migration later                                                                                                             |
| D14 | Permission of a transition             | Required in each transition: a `PermissionKey`, or `null` for "everyone who can open the module". It is checked first, before the record is read                                                                                                                                                                                                                                                                                                      | **Optional**: a forgotten permission would open the transition to everybody                                                                  |
| D15 | Labels and colours                     | `labelKey` points to the texts of the project module, like `auditActions` and `permissions` do. `badge` is one of 8 variants of `src/components/ui/badge.tsx`: `secondary`, `info`, `warning`, `success`, `destructive`, `outline`, `violet`, `cyan`                                                                                                                                                                                                  | **Free colours**: they would not follow the theme or dark mode                                                                               |
| D16 | How much UI now                        | Badge, action menu with a reason dialog, history list (last 100 rows). No editor of workflows, no board, no diagram, no bulk action                                                                                                                                                                                                                                                                                                                   | **No UI**: each project would write the service-mode and focus handling again                                                                |
| D17 | The first row of the history           | `startWorkflow` writes a row with an empty `fromStatus` when a record is created or imported. It reads the status from the record                                                                                                                                                                                                                                                                                                                     | **No first row**: the history would not say who created the record                                                                           |
| D18 | Code that writes `status` directly     | Rule in the `gato-code-review` skill and in the docs. No automatic check now                                                                                                                                                                                                                                                                                                                                                                          | **A guard in Prisma**: it also has to allow imports and fixes. Add it when a project gets this wrong                                         |

### Numbering

| #   | Question                                      | Recommended                                                                                                                                                                                                                                                                             | Alternative, and why not                                                                                          |
| --- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| D19 | Gaps on rollback                              | None. The counter moves in the caller's transaction (`upsert` with `increment`, a row lock). Creating records with the same key and period waits in line, so the transaction must be short: no mail or HTTP in it                                                                       | **A Postgres sequence**: fast, but every rollback leaves a gap                                                    |
| D20 | A record is deleted                           | Its number is not used again. A project that must not have gaps cancels the record instead of deleting it                                                                                                                                                                               | Reusing numbers: two documents in the world could carry one number                                                |
| D21 | Manual numbers                                | Off unless the definition says `manual`. `"format"`: the text must match the format. `"free"`: any text up to 64 characters, for old documents. The project's command decides who may do it                                                                                             | Always on: a definition would allow it by accident                                                                |
| D22 | A manual number equals or passes the next one | The counter moves up to it and never down. Next is 6: manual 6 makes the next one 7; manual 100 makes the next one 101. The result has `skipped: 94`, so a form can ask "Skip 94 numbers?". A manual 3 only fills a gap; if 3 is taken, the database refuses it                         | **Do not move the counter**: number 100 would fail months later, for a person who did nothing wrong               |
| D23 | Import of old numbers                         | Insert rows with their own numbers, then call `raiseSequence` once per period with the highest value                                                                                                                                                                                    | A special import: the project's import already creates the rows                                                   |
| D24 | The format changes in mid-period              | The counter is tied to the key and period, not to the format, so it continues. A change of `reset` in mid-period can produce a number that exists; the database refuses it. The docs say: change `reset` when a period starts, or call `raiseSequence`                                  | **Store the format in the counter**: after a fix of the prefix, numbers would start again at 1                    |
| D25 | Fiscal year                                   | `yearStartsIn: 1..12` in the definition, default 1, the same for all organizations. Tokens `{FY}` (the year in which it starts) and `{FYE}` (the year in which it ends). With `yearStartsIn` other than 1, `{YYYY}` alone is refused: it would give the same number in two fiscal years | **A setting per organization**: needs a table, a form and a rule for changing it. See question 3                  |
| D26 | Which date                                    | `day: "2027-01-31"`, the date on the document. Without it: today in the organization's timezone                                                                                                                                                                                         | **Accept a `Date`**: a date column is midnight UTC, which is the day before in half of the world                  |
| D27 | Preview                                       | `previewNextNumber` reads and does not reserve. The UI must say that the number can change until the record is saved                                                                                                                                                                    | **Reserve on opening a form**: every closed form leaves a gap                                                     |
| D28 | Longest number                                | 64 characters, 9 digits for the counter. `defineNumbering` refuses a format that could be longer                                                                                                                                                                                        | No limit: one manual `2147483647` would block the counter forever                                                 |
| D29 | Uniqueness                                    | `@@unique([organizationId, <field>])` in the project's model. The type of `defineNumbering` requires it: without the constraint the project does not compile. The database has the last word                                                                                            | **Check in code**: two requests at once pass it. **A table of issued numbers in the module**: the same data twice |

## Data model

`prisma/schema/numbering.prisma`:

```prisma
model NumberSequence {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  key            String
  period         String
  lastValue      Int      @map("last_value")
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@unique([organizationId, key, period])
  @@map("number_sequences")
}
```

`prisma/schema/workflows.prisma`:

```prisma
model StatusChange {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  workflow       String
  recordId       String   @map("record_id") @db.Uuid
  transition     String?
  fromStatus     String?  @map("from_status")
  toStatus       String   @map("to_status")
  reason         String?
  source         String   @default("user")
  actorUserId    String?  @map("actor_user_id") @db.Uuid
  serviceMode    Boolean  @default(false) @map("service_mode")
  impersonatedBy String?  @map("impersonated_by") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  actor        User?        @relation(fields: [actorUserId], references: [id], onDelete: SetNull)

  @@index([organizationId, workflow, recordId, createdAt])
  @@index([actorUserId])
  @@map("status_changes")
}
```

GatoJS ships no migrations. A project makes its own after `gato add`.

## Messages

Texts of the two modules. The labels of a project's statuses and transitions are in the project.

| Key                                       | pl                                                               | en                                                             |
| ----------------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| `numbering.errors.number-taken`           | Ten numer jest już zajęty                                        | This number is already taken                                   |
| `numbering.errors.number-invalid`         | Numer nie pasuje do wymaganego formatu                           | The number does not match the required format                  |
| `numbering.errors.manual-not-allowed`     | Tego numeru nie można wpisać ręcznie                             | This number cannot be entered by hand                          |
| `workflows.errors.record-not-found`       | Nie znaleziono rekordu                                           | The record was not found                                       |
| `workflows.errors.status-changed`         | Status zmienił się w międzyczasie. Sprawdź go i spróbuj ponownie | The status has changed in the meantime. Check it and try again |
| `workflows.errors.transition-not-allowed` | Tej zmiany nie można wykonać w obecnym statusie                  | This change is not possible in the current status              |
| `workflows.errors.reason-required`        | Podaj powód                                                      | Enter a reason                                                 |
| `workflows.errors.reason-too-long`        | Powód może mieć najwyżej 1000 znaków                             | The reason can have at most 1,000 characters                   |
| `workflows.change-status`                 | Zmień status                                                     | Change status                                                  |
| `workflows.change-status-of`              | Zmień status: {record}                                           | Change status: {record}                                        |
| `workflows.no-more-changes`               | Brak dalszych zmian statusu                                      | No more status changes                                         |
| `workflows.no-more-changes-of`            | Brak dalszych zmian statusu: {record}                            | No more status changes: {record}                               |
| `workflows.toast-changed`                 | Status zmieniony                                                 | Status changed                                                 |
| `workflows.reason-label`                  | Powód                                                            | Reason                                                         |
| `workflows.go-back`                       | Wróć                                                             | Go back                                                        |
| `workflows.history-empty`                 | Brak historii                                                    | No history yet                                                 |
| `workflows.history-created`               | Utworzono                                                        | Created                                                        |
| `workflows.history-changed-to`            | zmieniono na                                                     | changed to                                                     |
| `workflows.history-limited`               | Pokazano ostatnie 100 zmian                                      | The last 100 changes are shown                                 |
| `workflows.actor-system`                  | System                                                           | System                                                         |
| `workflows.actor-deleted`                 | Usunięte konto                                                   | Deleted account                                                |
| `workflows.support-badge`                 | Wsparcie                                                         | Support                                                        |
| `workflows.action-status-changed`         | Zmiana statusu                                                   | Status changed                                                 |

## Rules for every task

1. `test-writer` writes the tests from "Behaviors" before the code and shows them fail for the right reason. The implementer does not change tests.
2. Expected values are literals. Never compute them with production code.
3. Mutations: `npm run test:mutation:task -- <files>`, then `npm run test:mutation:gate`. A human adds `allowed` entries.
4. Integration tests use the task's own containers: set `INTEGRATION_DATABASE_URL` (and `INTEGRATION_REDIS_URL` when jobs are used).
5. Tests inside `src/features/numbering/` and `src/features/workflows/` ship to projects, also to a project with only that module. They may use only core models and core permissions. Use `Invitation.status` as a sample status, `OrganizationModuleSetup.moduleKey` as a sample number (it has `@@unique([organizationId, moduleKey])`) and `organizations.manage-settings` as a sample permission. Tests that read `gato/` or `.github/` go to `scripts/gato/__tests__/`.
6. No comments in code, except `// WHY:`. Texts in `pl` and `en` from the first commit.
7. After a change in `gato/modules/*.json`: `npm run gato -- state sync` and `npm run gato -- generate`.
8. Tasks on an integration branch do not bump versions, except that a new module starts at `0.1.0`. N3 and W6 bump the rest.
9. No rule or example of one country. No token, text or test may need one.

Gates for every task: `npm run verify`, `npm run test:integration` for data code, the `gato-code-review` skill. Extra gates are in the task.

In the behaviors below, `A` and `B` are organizations, ANNA is `owner` of `A`, BASIA is `member` of `A`, CELINA is `owner` of `B`.

## N1. `numbering` module: format, periods, definition

**Branch** `feat/numbering-format` · Depends on: none · Status: done, released · J, 2 days · D25, D26, D28, D29

**Why.** All later code trusts the format. A wrong format must stop the app at start, not give two documents the same number a year later.

**Files**

- `gato/modules/numbering.json` (new). Use `gato/modules/webhooks.json` as a model: `requires: []`, `files`: `prisma/schema/numbering.prisma` and `src/features/numbering/**`, one `schemaRelations` entry `numberSequences NumberSequence[]` on `Organization`.
- `prisma/schema/numbering.prisma` (new), see "Data model".
- `src/features/numbering/module.ts` (new): key `numbering`, no navigation, no routes. `extension-points.json`, `i18n/pl.json`, `i18n/en.json`.
- `src/features/numbering/define-numbering.ts` (new): the definition and its types. Only type imports from Prisma, so jobs can load it.
- `src/features/numbering/services/number-format.ts` (new): parsing and writing numbers.
- `src/features/numbering/services/period.ts` (new).
- `src/shared/lib/timezone/timezone.ts` and `index.ts`: `calendarDayInTimeZone`. Core change, own commit.
- `mutation-gate.json`: add `src/features/numbering/` to `critical`.
- `.github/workflows/gatojs.yml`: a new `assemble` combination `numbering`, and the module in the four lists of combination `all` (lines 203, 381, 565, 568). `src/__tests__/gatojs-workflow-matrix.test.ts` checks the matrix.

**Seams**

- `defineNumbering({ key, model, field, format, reset, yearStartsIn?, manual? }): Numbering<Model>`. `reset` is `"monthly" | "yearly" | "never"`. `manual` is `"format" | "free"`. The result is frozen.
- `type NumberedModel`: Prisma models whose `findUnique` accepts `organizationId_<field>` and whose `<field>` is text.
- `calendarDayInTimeZone(date: Date, timeZone: string): string`.
- `periodOf(numbering, day: string): string`: `"2027-01"`, `"2027"`, `"FY2027"` or `"all"`.
- `renderNumber(numbering, { value, day }): string`.
- `parseNumber(numbering, text): { value: number; period: string } | null`.

**How the format works**

| Token            | Meaning                                                        |
| ---------------- | -------------------------------------------------------------- |
| `{n}`, `{n:4}`   | The counter; `{n:4}` adds zeros up to 4 digits (1 to 9)        |
| `{MM}`           | Month, two digits                                              |
| `{YYYY}`, `{YY}` | Calendar year; `{YY}` means 2000 to 2099                       |
| `{FY}`, `{FYE}`  | The year in which the fiscal year starts, or ends; four digits |

| `reset`                       | The format must have                     |
| ----------------------------- | ---------------------------------------- |
| `monthly`                     | `{MM}` and one of `{YYYY}`, `{YY}`       |
| `yearly`, `yearStartsIn` 1    | one of `{YYYY}`, `{YY}`, `{FY}`, `{FYE}` |
| `yearly`, `yearStartsIn` 2–12 | `{FY}` or `{FYE}`                        |
| `never`                       | nothing more                             |

Every format has `{n}` exactly once. All other parts have a fixed width, so a number can be read back in one way only.

### Behaviors: format

1. `REQ/{n}/{MM}/{YYYY}`, value 12, day `2027-01-05` → `REQ/12/01/2027`.
2. `{n:4}`: value 12 → `0012`; value 12345 → `12345`.
3. `R{YY}-{n:3}`, value 7, day `2027-11-30` → `R27-007`.
4. `reset: "yearly"`, `yearStartsIn: 4`, `INV/{n}/{FY}`: day `2028-03-31` → `INV/1/2027`; day `2028-04-01` → `INV/1/2028`. With `{FYE}` → `INV/1/2028` and `INV/1/2029`.
5. `yearStartsIn: 1`, `{FY}` and `{FYE}`, day `2027-06-01` → both `2027`.

### Behaviors: definition errors

Every error starts with `numbering requests.request: `.

6. No `{n}`, or two of them → `the format needs {n} exactly once`.
7. `REQ/{n}/{YYYY}` with `monthly` → `a monthly reset needs {MM} and {YYYY} or {YY}`.
8. `REQ/{n}` with `yearly` → `a yearly reset needs a year token`.
9. `REQ/{n}/{YYYY}` with `yearly` and `yearStartsIn: 4` → `a year that starts in month 4 needs {FY} or {FYE}`.
10. `{DD}` → `unknown token {DD}`. A lone `{` or `}` → `unknown token`.
11. `yearStartsIn: 4` with `monthly` → `yearStartsIn needs a yearly reset`. `yearStartsIn` 0, 13 or 1.5 → `yearStartsIn must be a month from 1 to 12`.
12. A format that is 65 characters long with a 9-digit counter → `a number can have at most 64 characters`; 64 → accepted.
13. A key without a dot (`requests`) → `the key must look like <module>.<name>`.
14. Two definitions with one key and a different `model`, `field` or `format` → `two definitions use this key`. Not in development, because a reload defines again.
15. Types (`// @ts-expect-error` tests): a model without `@@unique([organizationId, <field>])`, and a field that is not text → do not compile.

### Behaviors: periods and days

16. `calendarDayInTimeZone(new Date("2026-12-31T23:30:00Z"), "Europe/Warsaw")` → `"2027-01-01"`; with `"UTC"` → `"2026-12-31"`; `new Date("2027-01-01T03:00:00Z")` with `"America/New_York"` → `"2026-12-31"`.
17. `periodOf`, day `2027-01-31`: monthly → `"2027-01"`; yearly → `"2027"`; yearly from April → `"FY2026"`; never → `"all"`.
18. Day `2027-02-30` or `31.01.2027` → `RangeError`. A day in 1999 or 2100 with `{YY}` → `RangeError`.

### Behaviors: reading a number

19. `REQ/12/01/2027` → `{ value: 12, period: "2027-01" }`.
20. `REQ/012/01/2027` (extra zero), `req/12/01/2027`, `REQ/12/13/2027`, `REQ/0/01/2027`, `REQ/1234567890/01/2027` → `null`.
21. For every value from 1 to 999,999,999 and every day from 2000 to 2099, reading a written number gives the same value and period (`test.prop`).
22. For any two different pairs of value and period, the numbers differ (`test.prop`).

### Mutations to kill

- Taking the month in UTC and not in the given zone.
- `<=` and `<` swapped at the start of the fiscal year.
- Dropping the comparison of the text with the written number (behavior 20).
- Leaving out one row of the table "The format must have".

**Permissions:** none. **Tests:** unit, type and property tests. `scripts/gato/__tests__/numbering-module.test.ts` checks the manifest, like `webhooks-module.test.ts`.

**Done when** the module is in the repository, `npm run gato -- list` shows it, and no code uses the table yet. **How to verify:** `npm run verify`; create a project with only this module: `npx tsx scripts/gato/verify-assembled.ts numbering`.

## N2. `numbering`: counter, manual numbers, preview

**Branch** `feat/numbering-counter` · Depends on: N1 · Status: done, released · S, 2 days · D19 to D24, D27, D29

**Why.** This is the promise of the module: no duplicates and no gaps, also when many people save at once.

**Files**

- `src/features/numbering/api.ts` (new): the only file a project imports besides `define-numbering.ts`.
- `src/features/numbering/services/next-number.ts`, `claim-number.ts`, `preview-number.ts`, `raise-sequence.ts`, `number-taken.ts` (new).
- `stryker.integration.config.json` already covers `src/features/*/services/**`.

**Seams.** `Tx` is the client of `prisma.$transaction`. `NumberingContext` is `Pick<OrgContext, "organizationId" | "timezone">`; the context of an organization job fits too.

- `nextNumber(tx, context, numbering, { day }?): Promise<{ number: string; value: number; period: string }>`.
- `claimNumber(tx, context, numbering, text): Promise<{ number: string; value: number | null; skipped: number }>`. For a manual number.
- `previewNextNumber(context, numbering, { day }?): Promise<{ number: string; value: number }>`.
- `raiseSequence(tx, context, numbering, { day, value }): Promise<void>`.
- `withUniqueNumber(numbering, fn: () => Promise<T>): Promise<T>`. Goes **around** the transaction. It turns the unique violation of this field into a `DomainError` with the code `numbering.number-taken`.

**How it works.** `nextNumber` is one `upsert` with the key `organizationId_key_period`: create with 1, update with `increment: 1`. `claimNumber` first makes sure the row exists (`createMany` with `skipDuplicates`), then locks and reads it (`increment: 0`), then raises it when needed. It never uses an `upsert` with an empty `update`.

**Take care.** A failed statement makes a Postgres transaction unusable, so `number-taken` cannot be handled inside it. Check first what `error.meta` holds for `P2002` with the `@prisma/adapter-pg` driver, and write that into the test. Another unique field of the same model must not become "number taken".

### Behaviors

Definition: `REQ/{n}/{MM}/{YYYY}`, monthly. Zone of `A`: `Europe/Warsaw`.

1. First number on `2027-01-05` → `REQ/1/01/2027`, then `REQ/2/01/2027`. On `2027-02-01` → `REQ/1/02/2027`.
2. A document dated `2027-01-20`, saved in February → continues January: `REQ/3/01/2027`.
3. No `day`, the clock is `2026-12-31T23:30:00Z` → `REQ/1/01/2027` in `A`; an organization in `America/New_York` → `REQ/1/12/2026`.
4. `A` has used 5 numbers, `B` none → the next in `B` is `REQ/1/01/2027`, and the row of `A` stays at 5.
5. **Real concurrency:** 40 transactions at once, every fifth one throws → the 32 saved records have exactly 1 to 32. The first of them also creates the counter row.
6. A transaction takes a number and waits; a second one starts → the second one waits. The first rolls back → the second gets the same value.
7. Two different keys at once → neither waits.
8. `claimNumber("REQ/6/01/2027")`, counter at 5 → value 6, `skipped: 0`; the next automatic one is 7.
9. `claimNumber("REQ/100/01/2027")`, counter at 5 → `skipped: 94`; next is 101.
10. `claimNumber("REQ/3/01/2027")`, counter at 5 → `skipped: 0`; the counter stays at 5. If 3 exists → saving fails with `numbering.number-taken`.
11. `claimNumber("REQ/9/03/2027")` in January → raises March, not January.
12. No `manual` in the definition → `numbering.manual-not-allowed`, nothing written.
13. `manual: "format"`, text `OLD-17` → `numbering.number-invalid`. `manual: "free"` → `{ number: "OLD-17", value: null, skipped: 0 }`, no counter row.
14. `" OLD-17 "` → stored as `OLD-17`. Empty text, 65 characters, a line break or a null character → `numbering.number-invalid`.
15. Concurrency: `claimNumber` for 6 and `nextNumber` at once, counter at 5 → both succeed with 6 and 7, or the manual one fails with `numbering.number-taken`. Never two records with 6.
16. `previewNextNumber` with the counter at 5 → `REQ/6/01/2027`; called twice → the same, and the counter stays at 5. Without a row → `REQ/1/01/2027`.
17. `raiseSequence` to 57 with the counter at 5 → next 58. To 3 → next stays 6. A value of 0, 1.5 or 1,000,000,000 → `RangeError`.
18. Format changed from `REQ/{n}/{MM}/{YYYY}` to `R-{n}-{MM}-{YYYY}` with the counter at 5 → `R-6-01-2027`.
19. The counter is at 999,999,999 → `nextNumber` throws, and the transaction rolls back.
20. `B` is deleted → its counter rows are gone, those of `A` stay.
21. In a request of `A`, a call with the context of `B` → `TenantScopeError`.
22. `withUniqueNumber`, a violation of another unique field → the original error, not `number-taken`.

### Mutations to kill

- `create: { lastValue: 0 }`, or reading the value before the increment.
- Dropping `organizationId`, `key` or `period` from the key.
- `set` in place of `increment`; `lte` in place of `lt` when the counter is raised.
- `claimNumber` that raises the period of today and not the one in the number.
- `withUniqueNumber` that accepts every `P2002`.

**Permissions:** the module checks none. The docs and the fixture show `can(context, "requests.set-number")` before `claimNumber`. **Extra gate:** `gato-security-review`. **How to verify:** `npm run test:integration -- src/features/numbering`, 10 times in a row without a failure.

## N3. `numbering`: fixture, generated project, docs, release

**Branch** `feat/numbering-release` · Depends on: N2 · Status: done, released · J, 2 days

**Why.** The module is for generated projects. It is done when a new project can use it, not when the tests here are green.

**Files**

- `packages/gato-cli/src/__tests__/fixtures/requests-module/` (new): `manifest.json`, the model, `module.ts`, `extension-points.json`, texts, `request-numbers.ts`, `requests.create` with an optional manual number, a list page built from the shared list pieces, and its tests. Take the shape from `fixtures/invoices-module/`. No status yet: the column has its default.
- `scripts/gato/ci/assemble-fixtures.sh`: `apply_requests`, the name in the `case` list, migration, integration tests and build for it.
- `.github/workflows/gatojs.yml`, job `assemble-fixtures`: a combination `numbering` with the fixture `requests`; add the fixture to `all`.
- `docs/adrs/`: "A document number comes from a counter row in the caller's transaction, and the database decides about uniqueness". Next free number, 115 today.
- `.agents/skills/gato-new-module/SKILL.md`: a short section "A document number". `.agents/skills/gato-code-review/SKILL.md`: no slow work after `nextNumber`, no check of uniqueness in code.
- `README.md`, `.github/README.md`, `gato/README.md`: only where optional modules are listed.
- `AGENTS.md`: one row in the Task Router. The file has 30,599 of 31,744 bytes. Do not run prettier on it.
- Repository `gatojs-docs`: a page `modules/numbering` with the example, the token table, manual numbers, import, changing the format, fiscal years, gaps after a delete, sorting (sort by `createdAt`: as text, `REQ/10` comes before `REQ/2`), and "the number can change until you save".

### Behaviors (in the generated project)

1. `requests.create` with the title `Desk` as ANNA → `REQ/1/<month>/<year>`; the test sets the clock to `2027-01-05T10:00:00Z`, so `REQ/1/01/2027`.
2. The same as CELINA in `B` → `REQ/1/01/2027` too. ANNA's list has one row.
3. 20 creates at once in `A` → 20 rows, numbers 1 to 20.
4. BASIA sends a manual number → `core.denied`, no row, counter unchanged. ANNA sends `REQ/50/01/2027` → saved, next is `REQ/51/01/2027`.
5. ANNA sends a number that exists → `This number is already taken`, no second row.
6. ANNA enters `B` in service mode without the confirmation → `core.service-mode-confirmation-required`.
7. `gato generate` leaves no diff; `doctor --files` says `GatoJS files: no changes`.
8. A project made with the previous release: `gato update`, then `gato add numbering`, a migration, `npm run verify` → passes.
9. `@@unique([organizationId, number])` removed from the model → `npm run typecheck` fails in `request-numbers.ts`.

### Mutations to kill

- In the fixture command: `nextNumber` outside the transaction; no permission check before `claimNumber`.

**Versions.** `numbering` 0.1.0, core minor (`calendarDayInTimeZone`), `requiresCore` of the module set to that core. `gatoFormat` stays 25, `gato-cli` and `create-gato-app` stay as they are: the wizard reads the module list from the release (`packages/create-gato-app/src/source-modules.ts`). The bundle does not change.

**Release note.** What it does, the example, "run `gato add numbering` and a migration", and the rule about short transactions.

**Permissions:** fixture only: `requests.set-number`, default `owner` and `admin`. **Done when** the release is out, the docs page is published, and a project created with `npm create gato-app` lists `numbering` and saves a numbered record. **How to verify:** put the commands and their output into the pull request.

## W1. `workflows` module: definition, types, history table

**Branch** `feat/workflows-definition` · Depends on: none · Status: done · S, 2 days · D1 to D4, D10, D14, D15

**Why.** Everything else reads the definition. Strict types here mean that a wrong status name is a compile error in the project.

**Files**

- `gato/modules/workflows.json` (new): `requires: []`, `prisma/schema/workflows.prisma`, `src/features/workflows/**`, relations `statusChanges StatusChange[]` on `Organization` and on `User`.
- `prisma/schema/workflows.prisma` (new).
- `src/features/workflows/module.ts` (new): key `workflows`, no navigation, `auditActions: [{ action: "workflow.status_changed", labelKey: "action-status-changed" }]`. `extension-points.json`, `i18n/pl.json`, `i18n/en.json`.
- `src/features/workflows/define-workflow.ts` (new): types and checks, only type imports from Prisma.
- `src/features/workflows/contracts/transition.schemas.ts` (new): `transitionInputSchema`, `statusTransitionEvent`, `type StatusTransition`. Safe for the browser and the worker.
- `src/features/workflows/testing.ts` (new): `missingWorkflowMessages(workflow, messages): string[]`, for the project's own test.
- `mutation-gate.json` (`critical`), `.github/workflows/gatojs.yml` (combination `workflows`, the four `all` lists).

**Seams**

- `defineWorkflow({ key, model, field, initial, statuses, transitions }): Workflow`. The result also has `module`, the part of `key` before the dot. It is frozen.
- A status: `{ labelKey: string; badge: WorkflowBadge; retired?: true }`.
- A transition: `{ from, to, permission: PermissionKey | null, labelKey, reason?: "required" | "optional", destructive?: true, blockedWhenImpersonating?: true, refuse?(record, { userId }): string | null, onTransition?(tx, change, { organizationId, actorUserId }): Promise<void> }`.
- `type WorkflowModel`: Prisma models with `id` and `organizationId`, without `Member` and `StatusChange`; `field` must be text or an enum, and not `Invitation.role`.
- `transitionInputSchema`: `{ recordId: idSchema, transition, from, reason? }`; names up to 64 characters, `reason` trimmed, up to 1,000.
- `statusTransitionEvent`: `{ workflow, recordId, statusChangeId, transition, from, to }`. The reason is **not** in the event, because it can hold personal data and events can go to webhooks.

### Behaviors

Every error starts with `workflow requests.request: `.

1. The definition of the example → accepted; `requestWorkflow.module` is `"requests"`.
2. The key `request` → `the key must look like <module>.<name>`.
3. A transition from `submitted` to `submitted` → `transition approve must change the status`.
4. `from: []` → `transition approve needs at least one status in from`.
5. `initial` or `to` is a retired status → `retired status old cannot be initial` and `transition reopen cannot lead to retired status old`. A retired status in `from` → accepted.
6. A status or transition name such as `in progress`, `""` or with 65 characters → `use letters, digits, - and _ in names, up to 64 characters`. `in-progress`, `in_progress` and `DONE` → accepted.
7. A status in no transition → accepted: imports can use it.
8. Two definitions with one key and a different `model` or `field` → `two definitions use this key`. Not in development.
9. Two workflows on two fields of one model (`status`, `paymentStatus`) → accepted.
10. Types: an unknown status in `from`, `to` or `initial`, a permission that is not a `PermissionKey`, no `permission`, the model `User`, a number field, a name outside a Prisma enum → do not compile.
11. `transitionInputSchema`: `reason: "  late  "` → `"late"`; 1,001 characters → refused; `recordId: "1"` → refused. The parsed value parses again to the same value (`runCommand` parses twice).
12. `missingWorkflowMessages(requestWorkflow, { "status-draft": "Draft" })` → the other 6 keys of the example, sorted.
13. Each of the 8 badge names is a variant of `badgeVariants`.
14. A user is deleted → the row stays with an empty `actorUserId`. An organization is deleted → its rows are gone, the rows of the other one stay.

### Mutations to kill

- Leaving out one check of behaviors 2 to 6.
- Putting `reason` into the event.
- `Cascade` in place of `SetNull` on the actor.

**Permissions:** none. **Done when** the module is in the repository and a definition can be written. **How to verify:** `npm run verify` and `npx tsx scripts/gato/verify-assembled.ts workflows`.

## W2. `workflows`: the transition engine

**Branch** `feat/workflows-engine` · Depends on: W1 · Status: done · S, 3 days · D3, D5 to D9, D11 to D14, D17

**Why.** This is the security rule of the module. Who may approve what is decided here and nowhere else.

**Files**

- `src/features/workflows/api.ts` (new): what a project imports on the server.
- `src/features/workflows/services/apply-transition.ts`, `run-transition.ts`, `run-system-transition.ts`, `start-workflow.ts`, `delete-status-history.ts`, `status-model.ts` (new).

**Seams**

- `applyTransition(tx, workflow, actor, input): Promise<StatusTransition>`. Throws a `DomainError` with a code. For a project command that changes more than the status in one transaction. With the context of a job outside a job it throws a plain `Error` before the first query, like `runSystemTransition`; the context of a person is not affected.
- `runTransition(workflow, context: OrgContext, input, announce): Promise<OperationResult<StatusTransition>>`. Opens the transaction, applies, calls `announce(tx, change)`, commits, writes the audit row. The audit row uses the user id that was checked inside the transaction, so nothing is read after the commit and a database failure there does not stop `afterCommit`. Neither the result nor the event has this id.
- `runSystemTransition(workflow, ctx: OrganizationJobContext, input, announce): Promise<StatusTransition>`: the same for a job, but a refusal is thrown. Outside a job it throws a plain `Error`.
- `auditTransition(workflow, actor, change): Promise<void>`: the audit row for a command that uses `applyTransition`; call it after the commit.
- `announce(tx, change)` returns nothing (`emit` of a command) or `{ afterCommit }` (`emitEvent` in a job); the engine calls `afterCommit` after the commit.
- `startWorkflow(tx, workflow, actor, recordId): Promise<void>`.
- `deleteStatusHistory(tx, workflow, context, recordId): Promise<void>`.
- `status-model.ts` is the only file that turns a model name into a Prisma delegate, and the only one with a type cast.

**The order inside `applyTransition`**

1. Find the transition with `Object.hasOwn`. Not found → `workflows.transition-not-allowed`.
2. `can(context, permission)`, unless `null` or a job. Denied → `core.denied`. Nothing was read yet.
3. `blockedWhenImpersonating` → `core.impersonation-blocked`.
4. `reason: "required"` and no text → `workflows.reason-required`.
5. `input.from` is not in `from` → `workflows.transition-not-allowed`.
6. Only when the transition has `refuse`: read the record and keep its `updatedAt`, if the model has a field with this name. The record does not exist → `workflows.record-not-found`.
7. `updateMany({ where: { id, organizationId, [field]: input.from }, data: { [field]: to } })`. If the count is 0: the record exists in this organization → `workflows.status-changed`, else `workflows.record-not-found`.
8. Read the record. The row is locked by step 7. Call `refuse` with this record, the old status and the `updatedAt` from step 6. A code → throw it.
9. Insert `StatusChange`.
10. `onTransition(tx, change, { organizationId, actorUserId })`.

The name `updatedAt` is the convention: the update in step 7 sets an `@updatedAt` field, so without step 6 `refuse` would always see the current time. A field with `@updatedAt` and another name shows the time of this transition.

`api.ts` must load in the worker: no import of Next, React or `src/shared/lib/commands/command-errors.ts` (it imports `next-intl/server`). Throw `new DomainError(code, { code })` from `src/shared/utils/error-handling.ts`.

### Behaviors

Statuses and transitions of the example. `requests.approve` is for `owner` and `admin`.

1. ANNA submits a draft of BASIA's → `submitted`, one history row: `draft`, `submitted`, `submit`, ANNA, `source: "user"`, `serviceMode: false`, `impersonatedBy: null`. The event has the same data and the id of the row.
2. BASIA approves → `core.denied`; no query on the record, the status stays.
3. A custom role based on `member` with `requests.approve` → may approve.
4. `permission: null` and BASIA → allowed.
5. ANNA approves a request that ANNA created → `requests.own-request`; status, history, event and audit unchanged.
6. Cancel without a reason, or with `"   "` → `workflows.reason-required`. With `Duplicate` → the row has the reason, the event does not.
7. `approve` with `from: "draft"` → `workflows.transition-not-allowed`. The same for the transitions `nope`, `constructor` and `toString`.
8. The record is `approved`, the caller sends `from: "submitted"` and `cancel` → `workflows.status-changed`, although `cancel` is also allowed from `approved`.
9. A record of `B`, called by ANNA → `workflows.record-not-found`. The record and history of `B` do not change. The answer is the same for an id that does not exist.
10. **Real concurrency:** `approve` and `cancel` at once from `submitted`, 20 rounds → each time exactly one succeeds, the other gets `workflows.status-changed`, and there is one new history row and one event.
11. A first transaction has updated the record and waits; a second transition starts → it waits, then gets `workflows.status-changed`. The first rolls back → the second succeeds.
12. The project changes `createdById` to ANNA in a parallel transaction that commits first → `refuse` sees the new value.
13. `onTransition` throws → status and history are as before, no event. It writes a row → the row is in the same transaction.
14. A queued subscriber cannot be enqueued → the transition rolls back. A normal subscriber throws → the transition stays, the error is in the log.
15. Superadmin in service mode, with the confirmation → `serviceMode: true`. Without → `core.service-mode-confirmation-required` from `runCommand`, no change.
16. Impersonated session → `impersonatedBy` is the id of the support person. With `blockedWhenImpersonating` → `core.impersonation-blocked`.
17. `runSystemTransition` in a job of `A` → `source: "system"`, `actorUserId` from the job, audit channel `SYSTEM`. No permission is asked; `refuse` gets `userId: null`. A record of `B` → `workflows.record-not-found`.
18. One audit row: `workflow.status_changed`, `entityType: "requests.request"`, the record id, old `{ status: "draft" }`, new `{ status: "submitted", transition: "submit" }`. The reason is not in it. Without the `audit-logs` module nothing fails.
19. `startWorkflow` on a new record → a row with `fromStatus: null`, `toStatus: "draft"`, `transition: null`. On an imported record with `approved` → `toStatus: "approved"`. On a status that is not declared → throws. On a record of `B` → `workflows.record-not-found`.
20. `deleteStatusHistory` → the rows of this record and workflow are gone; those of other records, of another workflow on the same record and of `B` stay.
21. A workflow on an enum field → the same results.
22. The module `workflows` is disabled in `src/gato.config.ts` while `requests` requires it → the app does not start (existing check).

### Mutations to kill

- Removing `organizationId` or the status from the `updateMany` condition.
- Permission after the first query, or no permission check.
- `refuse` before the update, or its result ignored.
- `in` in place of `Object.hasOwn`.
- `status-changed` for a record of another organization.
- `announce` outside the transaction; the audit row before the commit.
- `source: "user"` in a job.
- `serviceMode` or `impersonatedBy` dropped.
- `workflow` missing in the condition of `deleteStatusHistory`.

**Permissions:** checked here, one per transition. **Tests:** unit with a fake Prisma only for steps 1 to 5; everything else on Postgres, on `Invitation`. **Extra gate:** `gato-security-review`. **How to verify:** `npm run test:integration -- src/features/workflows`, 10 times in a row; `npm run test:mutation:task -- <files>` without survivors.

## W3. `workflows`: available transitions, status views, history

**Branch** `feat/workflows-reads` · Depends on: W2 · Status: done · J, 1.5 days · D6, D9 to D11, D15, D16

**Why.** The UI must show only what the engine will accept, with texts in the user's language.

**Files**

- `src/features/workflows/services/available-transitions.ts` (new).
- `src/features/workflows/services/status-views.ts` (new).
- `src/features/workflows/services/queries/status-history-query.ts` (new).
- `src/features/workflows/contracts/status-view.types.ts` (new).
- `src/features/workflows/server.ts` (new): these functions use `next-intl/server`, so they are not in `api.ts`, which the worker loads.

**Seams**

- `availableTransitions(workflow, context, record): Promise<TransitionView[]>`, `TransitionView` is `{ name, label, reason: "required" | "optional" | null, destructive }`, in the order of the definition. It needs the whole record, because `refuse` can read any field; pass only the fields that the page shows to the client.
- `getStatusViews(workflow): Promise<Partial<Record<string, StatusView>>>`, `StatusView` is `{ label, badge }`. A status can be missing, so `views[row.status].label` does not compile. For a table, call `statusView(views, row.status)` for each row on the server and pass only the result to the client.
- `statusView(views, status): StatusView`, also for an unknown status.
- `getStatusHistoryQuery(workflow, recordId): Promise<{ rows: StatusHistoryRow[]; limited: boolean }>`. Calls `requireModuleAccess(workflow.module)`, filters by `organizationId`, `workflow` and `recordId`, newest first, 100 rows.

The query knows the module, not the row rules of the project. If a project hides some records from some members, its page must check the record before it renders the history. The docs say this.

### Behaviors

1. ANNA, `submitted`, created by BASIA → `approve`, `cancel`, in this order. Created by ANNA → only `cancel`.
2. BASIA without the permissions → `[]`. Status `cancelled` → `[]`. An unknown status → `[]`.
3. Impersonated session and `blockedWhenImpersonating` → that transition is not in the list.
4. Labels: `pl` → `Zatwierdź`, `en` → `Approve`, from the texts of the `requests` module.
5. `statusView(views, "draft")` in `en` → `{ label: "Draft", badge: "secondary" }`. `"old"` → `{ label: "old", badge: "outline" }` and one log entry with the code `WORKFLOW_STATUS_UNKNOWN`, not one per row. `"constructor"` → the same as `"old"`.
6. History of a record with 101 changes → 100 rows, newest first, `limited: true`; with 100 → `limited: false`.
7. The record id of `B`, asked by ANNA → no rows.
8. BASIA has no access to the module → `notFound()`.
9. Actor deleted → `{ kind: "deleted" }`; a change in service mode → `{ kind: "support" }`, without a name; a job → `{ kind: "system" }`; a person → `{ kind: "user", name: "Anna" }`. The email is never in the row.
10. `serviceMode` or `impersonatedBy` set → `support: true`; the id and name of the support person are not in the row.
11. A history row with a status that is no longer declared → shown with its raw name.

### Mutations to kill

- Dropping one of the three conditions of the query, or `requireModuleAccess`.
- `support` only from `serviceMode`.
- `system` for a deleted account.
- `take: 100` without reading one more row for `limited`.

**Permissions:** module access for the history; `can` per transition. **How to verify:** `npm run verify`, `npm run test:integration -- src/features/workflows`.

## W4. `workflows`: badge, action menu with reason, history list

**Branch** `feat/workflows-ui` · Depends on: W3 · Status: done · J, 2.5 days · D11, D15, D16

**Why.** Service mode, focus and errors are easy to get wrong. One tested piece saves this work in every project.

**Files** (all new, in `src/features/workflows/components/`)

- `status-badge.tsx`: `<StatusBadge view={StatusView} />`. Works on the server and in a client table.
- `transition-actions.tsx`: client component, `{ action, recordId, recordLabel?, status, transitions, onChanged? }`. A menu "Change status" with one item per transition. With `recordLabel` (`REQ/1/01/2027`) the button is named "Change status: REQ/1/01/2027" and the label is the description of the dialog.
- `transition-reason-dialog.tsx`: opens for `reason: "required"` or `"optional"`, and for `destructive` as a confirmation. Take the form from `src/features/users/components/suspend-user-dialog.tsx`. The button that closes it says "Go back" ("Wróć"), because "Cancel" next to a transition such as "Cancel request" is unclear. A dialog higher than the screen scrolls (`DialogContent` in `src/components/ui/dialog.tsx`).
- `status-history.tsx`: server component, `{ workflow, recordId }`.

**How it works.** The menu calls the action through `useServiceModeAction().run` and sends the `status` it shows as `from`. Success: a toast, `onChanged`, `router.refresh()`. Failure: a toast with `result.error` and also `router.refresh()`, so the page shows the real status. The menu stays disabled until the refresh ends.

The dialog remembers the record, its label and its status from the moment it opened. It closes after a success and after a refusal where a retry cannot help: `workflows.status-changed`, `workflows.transition-not-allowed`, `workflows.record-not-found`, `core.denied`, `core.impersonation-blocked`. After any other refusal it stays open with its text.

Before each refresh the menu calls `useRowMayLeave()(recordId, "menu")`. A list uses `useRowFocus` from ADR-114 and puts its `rowMayLeave` in `RowMayLeaveProvider`; it does not need `onChanged` for the focus. When no transition is left after a change or a refusal, an element with `tabIndex={-1}` in the place of the menu takes the focus, unless the focus is elsewhere. It has text for a screen reader: "No more status changes" ("Brak dalszych zmian statusu"), and with `recordLabel` "No more status changes: REQ/1/01/2027".

### Behaviors

1. No transitions from the start → nothing is rendered.
2. Click on "Approve" → the action gets `{ recordId, transition: "approve", from: "submitted" }`.
3. "Cancel" with a required reason → the dialog opens and the action is not called. Empty reason → "Enter a reason", the field has `aria-invalid`. `Duplicate` → the action gets `reason: "Duplicate"`.
4. Optional reason left empty → the action gets no `reason` key.
5. Service mode → first the service mode dialog; "Cancel" there → the action is not called, and the text of the reason stays.
6. The answer `The status has changed in the meantime. Check it and try again` → a toast with this text, and one refresh.
7. The connection fails → a toast with the existing `errors.connection` text; the menu can be used again.
8. A double click → one call. The menu is disabled while a call runs and until the refresh ends.
9. Keyboard: Enter opens the menu, arrows move, Escape closes; after the dialog closes, the focus is on the menu button.
10. History row in `en` for a cancel by Anna in `America/New_York`, `2027-01-05T15:00:00Z` → the time `1/5/27, 10:00 AM`, `Submitted` → `Cancelled`, `Anna`, `Duplicate`. The first row of a record → `Created`.
11. Deleted account → `Deleted account`; job → `System`; support → the badge `Support`. In `pl`: `Usunięte konto`, `System`, `Wsparcie`.
12. A reason with `<b>` → shown as text. No rows → `No history yet`.

### Mutations to kill

- Calling the action without `useServiceModeAction`.
- Not sending `from`, or sending the target status.
- No refresh after a failure.
- Time in the zone of the server.

**Permissions:** none here; the list from W3 is already filtered, and the engine checks again. **Extra gate:** the `gato-ui-screenshots` skill: badge colours, menu, reason dialog and history, light and dark, desktop and mobile, in English. The repository has no page with a workflow, so take them from the fixture app of W5; until then use a local page and do not commit it. **How to verify:** `npm run verify`, then the screenshots in the pull request.

## W5. Fixture with a workflow, browser tests, generated project

**Branch** `test/workflows-fixture` · Depends on: W4, N3 · Status: done · S, 2.5 days

**Why.** The repository has no page that uses these modules. Without this task nothing proves that the example works in a real app.

**Files**

- `packages/gato-cli/src/__tests__/fixtures/requests-module/`: add the workflow, the transition command, a delete command, a job that submits a request, a detail page, and badges and actions in the list. The code is the example above.
- `scripts/gato/ci/assemble-fixtures.sh` and `.github/workflows/gatojs.yml`: the combination `numbering` of N3 becomes `workflows+numbering`. The job part runs only when `jobs` is installed, in `all`.
- `scripts/gato/e2e/build-app.mjs`: copy this fixture into the test app and register it, as it does with `src/test/fixtures/signup-module` (lines 17 and 66 to 70). Copy its Prisma file too; today only `src` is copied.
- `e2e/global-setup.ts:32`: after the reset, run `prisma db push --schema <directory>` when `E2E_PRISMA_SCHEMA` is set. `build-app.mjs` sets it to `.e2e-build/prisma/schema`. Without this the table `requests` is missing. The variable is empty in projects, so nothing changes there.
- `e2e/gato/requests.spec.ts` (new) and `playwright.config.ts`: in the project `core-auth`, only with the overlay. It runs in the CI job `e2e-gato-overlay`.

### Behaviors: browser

1. ANNA creates "Desk" → the list shows a number that ends with `/<month>/<year>` and the badge "Draft".
2. BASIA submits it → "Submitted". The page does not show BASIA "Approve".
3. ANNA approves → "Approved"; the history has 3 rows: created, submitted by Basia, approved by Anna.
4. ANNA opens the page in two tabs, approves in the first and cancels in the second with a reason → the second shows the "status has changed" message, then "Approved".
5. ANNA cancels → the dialog asks for a reason; the reason is in the history.
6. A superadmin without a membership approves → the service mode dialog comes first; the history shows "Support".

### Behaviors: generated project

7. `requests.transition` in two organizations → behaviors 9 and 10 of W2, on the project's own table.
8. A `before` hook of another module on `requests.transition` that throws → the status stays.
9. `requests.delete` → the record and its history are gone in one transaction.
10. The job `requests.auto-submit` → `System` in the history (only with `jobs`).
11. `webhook: true` and `stable` on `requests.request-transitioned` in `extension-points.json` (ADR-106) → the event can be selected, and a delivery has no reason (only with `webhooks`).
12. `missingWorkflowMessages` for `pl` and `en` → `[]`. A status renamed in the definition only → the list page still renders, with the raw name.
13. `npm run verify`, `npm run test:integration` and `npm run build` pass; `generate` leaves no diff; `doctor --files` finds no change.
14. A project made with the previous release: update, `gato add workflows`, migration, verify → passes.

### Mutations to kill

- In the fixture: `emit` without `tx`; the delete command without `deleteStatusHistory`.

**Permissions:** fixture only: `requests.submit` and `requests.cancel` (owner, admin, member), `requests.approve` (owner, admin). **Done when** `e2e-gato-overlay` and `assemble-fixtures` are green in CI. **How to verify:** `npm run test:e2e:gato -- requests` with your own database and ports.

## W6. `workflows`: docs, ADR, skills, release

**Branch** `docs/workflows-release` · Depends on: W5 · Status: done in this repository; the docs page and the release follow · J, 1.5 days

**Files**

- `docs/adrs/`: "A status change is an update with a condition on the old status, made by one engine through the project's own command". It records D1 to D18 and the known limits: [ADR-118](../adrs/118-a-status-change-is-an-update-with-a-condition-on-the-old-status-made-by-one-engine-through-the-projects-own-command.md).
- `.agents/skills/gato-new-module/SKILL.md`: a section "A record with a status". `.agents/skills/gato-code-review/SKILL.md`: a direct write to a workflow status is a finding; `refuse` has no side effects; a delete command removes the history after the record; the callback of `runTransition` returns the result of `emitEvent`.
- `AGENTS.md`: one Task Router row, together with numbering if the byte limit is close. No prettier.
- [The spec](../specs/2026-12-16-business-records.md): sections 1 and 2 point to this plan and to the ADR.
- Repository `gatojs-docs`: a page `modules/workflows`: the example, permissions, `refuse` and `onTransition`, jobs, events and webhooks, UI (`statusView` for each row on the server; `availableTransitions` with the whole record, only selected fields to the client; `recordLabel`), deleting records (the record first, then the history), who can read the reasons, a mistake in the module part of the key (404 in `StatusHistory`), and the SQL for a new status name:

  ```sql
  UPDATE requests SET status = 'accepted' WHERE status = 'approved';
  UPDATE status_changes SET from_status = 'accepted'
    WHERE workflow = 'requests.request' AND from_status = 'approved';
  UPDATE status_changes SET to_status = 'accepted'
    WHERE workflow = 'requests.request' AND to_status = 'approved';
  ```

**Versions.** `workflows` 0.1.0 with `requiresCore` >=0.99.7; core 0.99.7 (`e2e/global-setup.ts` and `src/test/browser-focus.ts`; 0.99.6 belongs to another change). `gatoFormat` stays 25; `gato-cli` and `create-gato-app` stay. Fixtures are not part of the npm packages.

**Tests:** `cited-paths-exist` and `documented-commands-exist` in `src/__tests__/architecture/`, `agent-instructions-fit-the-budget`. No behaviors and no mutations: this task adds no code. **Permissions:** none.

**Done when** the release is out, the docs page is published, a new project from `npm create gato-app` with both modules passes `npm run verify`, and a person who did not work on this has built the example from the docs page alone. Write down where they stopped.

## Versions

| Release      | Bumped                         | Stays                                          |
| ------------ | ------------------------------ | ---------------------------------------------- |
| A: numbering | `numbering` 0.1.0, core minor  | `gatoFormat` 25, `gato-cli`, `create-gato-app` |
| B: workflows | `workflows` 0.1.0, core 0.99.7 | the same                                       |

Semantic-release makes one GatoJS minor release from each `feat` merge.

## Known limits

- **History order across servers.** Rows are ordered by the time of the app server. With several servers and a wrong clock, two changes in the same second can be shown in the wrong order. The status itself is always right.
- **Impersonation in jobs.** `JobOrigin` has no `impersonatedBy`. A transition by a job that an impersonated user started does not show it. This is an older gap for all jobs.
- **Direct writes.** Code that writes `status` with Prisma skips the rules and the history (D18).
- **Row rules of a project.** The history query checks the module and the organization, not who may see one record (W3). Everyone with access to the module can read the reasons.
- **One counter is one line.** Saving many records with one key waits in line. Thousands of records in one import should use `raiseSequence` and set the numbers themselves.

## Not in this plan

Archive, company and person identifiers, document generation, transitions driven by time, workflows edited in the browser, parallel branches, approvals by several people, a number format per organization, a `gato new workflow` command, MCP write tools.

## Questions for the owner

Answered on 2026-12-24: yes to all seven recommendations.

"Yes to all" accepts every recommendation.

1. **Plain objects and a project command, not a registry and one shared command (D2)?** This changes the shape in the accepted spec. Recommendation: yes. It saves about 2.5 days and a format change, gives each kind of record its own event and webhook, and a registry can come later.
2. **Two modules, numbering first (D1)?** Recommendation: yes. Numbering is useful alone after 6 days.
3. **Format and start of the fiscal year in code, the same for all organizations of a project (D25)?** The spec speaks of a format and a fiscal year per organization. Recommendation: yes for 1.0. Settings per organization are about 3 days more and can be added without changing data.
4. **A manual number above the next one moves the counter, with the number of skipped ones returned (D22)?** Recommendation: yes.
5. **When a record is deleted, its history goes too (D8)?** Recommendation: yes. The audit log keeps that the status changed, without the reason.
6. **The history shows "Support", not the name of the support person (D11)?** Recommendation: yes. Owners and admins see the name in the audit log.
7. **Ship the action menu in the first workflows release (D16)?** Recommendation: yes. Without it: 1 day less.
