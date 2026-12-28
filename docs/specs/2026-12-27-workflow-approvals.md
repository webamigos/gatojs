# Approvals, waiting list, deadlines and a generator for workflows: spec

Date: 2026-12-27 · Status: accepted by the owner on 2026-12-27; extended the same day with fields on a transition, `check` and imported history (D21 to D25)

The `workflows` module moves a record from one status to the next when one person decides. This spec adds approvals by several people, one list of records that wait for me with an e-mail, deadlines, `npx gato new workflow`, extra fields and an async condition on a transition, and history rows written by a data import. The owner put them into the 1.0 scope on 2026-12-27. The plan is [here](../plans/2026-12-27-workflow-approvals.md).

## Goals

1. **Several approvals.** A transition can need several people, in any order: "head of department and finance", or "any two with this permission". The number can depend on the record, for example on the amount.
2. **Approvals stay honest.** Nobody approves twice. An approval counts only for the submission and the content that the person saw. Two last approvals at the same moment change the status once.
3. **Waiting for me.** One page lists the records of the active organization in which the signed-in person can decide now, from all workflows.
4. **Mail without spam.** A person gets at most one mail per run, and only when something new waits or a reminder is due.
5. **Deadlines.** A reminder after N days in a status, and an automatic transition after N days.
6. **A generator.** `npx gato new workflow` writes the files that the documentation asks people to copy today.
7. **Fields on a transition.** "Mark as paid" can ask for the date and the method, check them on the server and save them together with the status.
8. **A condition that reads the database.** It runs in the transaction and refuses with an error code.
9. **Imported history.** A data import can write old changes with their date and author. No public action can.
10. **Nothing changes for others.** A workflow that uses none of this has the same types, queries, rows and screens as today.

## Non-goals

After 1.0: an editor in the browser, a different workflow per organization, parallel branches or BPMN, substitutes, MCP write tools. [What we cut](#what-we-cut) lists the smaller things left out.

## Current state

Checked at `ad88c1ffa` (GatoJS 0.147.1, `workflows` 0.1.0).

| Claim | Status | Evidence or correction |
| --- | --- | --- |
| A transition is made by one person, and its `permission` is required (`null` = everyone in the module) | verified | `src/features/workflows/define-workflow.ts:58-78` |
| A transition can never lead to a status in its own `from`, so no history row has `from_status = to_status` | verified | `src/features/workflows/define-workflow.ts:125` |
| The change is an update with a condition on the old status; `refuse` runs after it, on the locked row | verified | `src/features/workflows/services/apply-transition.ts:71-97`, `services/status-model.ts:68-79` |
| A job skips the permission check | verified | `src/features/workflows/services/transition-rules.ts:12` |
| `availableTransitions` makes no query | verified | `src/features/workflows/services/available-transitions.ts:28-49` |
| The history has no "entered at" that can be searched: its only record index starts with the organization, workflow and record | verified | `prisma/schema/workflows.prisma:19` |
| The module knows no list of definitions | verified | A project passes the object to each function. `fieldsByKey` (`define-workflow.ts:115`) knows only the files loaded so far |
| A registry can collect the same objects later without breaking projects | verified | [Plan of 2026-12-24](../plans/2026-12-24-status-workflows-and-numbering.md), D2 and the paragraph under it, with the list of files it touches |
| A row can be locked with `SELECT … FOR UPDATE` | wrong | Raw SQL is refused in an organization job and reported in a request (`src/shared/lib/tenant-scope/tenant-scope-extension.ts:180-197`). `lockForOrganization` (`organization-lock.ts:35`) is the one allowed lock |
| A module can declare jobs without requiring `jobs` | verified | `src/features/audit-logs/jobs.ts`, `gato/modules/audit-logs.json:6`. Without a worker they never run |
| A schedule can run in the timezone of each organization, once per slot | verified | `src/features/jobs/runtime/organization-schedules.ts:98-124` |
| A slot that was missed is made up later | wrong | Only up to two hours (`organization-schedules.ts:7`). After a longer outage the slot is skipped, so a run must catch up by itself |
| Mail can be queued in the caller's transaction | verified | `tx` in `src/shared/lib/mail/send-email.ts:72`; used in `src/features/webhooks/services/endpoint-disabled-mail.ts:49-74` |
| Mail knows the language of the recipient | wrong | Users have no stored language. Webhook mail uses `defaultLocale` (`endpoint-disabled-mail.ts:60`) |
| Roles that hold a permission, custom ones included, can be listed | verified | `managerRoles` in `endpoint-disabled-mail.ts:21-36` |
| `gato new` never writes tests | verified | [ADR-105](../adrs/105-gato-new-scaffolds-project-building-blocks-from-templates-in-the-cli-bundle.md), enforced in `packages/gato-cli/src/scaffold/paths.ts:62` |
| `gato new model` writes no status field | verified | `packages/gato-cli/src/scaffold/templates/prisma-model.ts` |
| `workflows` has no page and no link in the menu | verified | `src/features/workflows/module.ts` |
| The planned archive will hide archived records from every query that does not mention `archivedAt` | verified | In the text of the archive plan of the same day (proposed, on another branch, no code yet): the Prisma client fills in the filter. This design never mentions `archivedAt`, so the list, the mail and the deadlines get it for free |

Checked for the extension of 2026-12-27:

| Claim | Status | Evidence or correction |
| --- | --- | --- |
| `refuse` gets the record and `{ userId }`, is not async, and has two callers: the engine and `availableTransitions` | verified | `src/features/workflows/define-workflow.ts:69-72`, `services/apply-transition.ts:91`, `services/available-transitions.ts:24` |
| `refuse` could simply become async | wrong | Everything that is not a text counts as "allowed" (`services/transition-rules.ts:35-36`), so a promise would allow the change. The menu also calls it once per record and action |
| `onTransition` has three parameters | verified | `define-workflow.ts:73-77`. A fourth one does not affect existing functions |
| A reason sent to a transition without `reason` is dropped, not refused | verified | `services/apply-transition.ts:52-61` |
| An error result can name the wrong field | wrong | `OperationResult` has one `error` and one `code`, no field errors (`src/shared/types/common.ts:1-6`) |
| Zod can describe a schema as JSON Schema | verified | `z.toJSONSchema` is used in `src/shared/lib/mcp-tools/registry.ts:96` |
| `source` is text, so a new value needs no migration | verified | `prisma/schema/workflows.prisma:10` |
| No input of a caller can set `source`, the date or the author | verified | `services/status-history.ts:12-23`; `transitionInputSchema` has only the record, transition, `from` and reason |

## The design in short

- `approvals` on a transition lists **permissions, one person for each**. The same permission twice means two different people.
- Each approval is a row in the **existing history table**. The last one is the ordinary status change.
- A record gets one date field, for example `statusSince`: when it entered its status. Approvals, the list, reminders and expiry all use it.
- A feature **registers** its workflows in a new file `workflows.ts`. Only the waiting list, the mail and the deadlines need this.
- A transition can have `input` (a Zod schema with labels) and `check` (async, in the transaction). `refuse` stays as it is.
- Old history is written by a separate function that works only in a job.
- The mail is a **digest**. One row per person remembers when the last one was sent.

## What a developer writes

A complete example: an invoice up to 10,000 needs the head of department. Above that it needs the head of department and finance. It expires after 30 days.

The model gets one field and one index:

```prisma
model Invoice {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  number         String
  supplier       String
  amount         Decimal  @db.Decimal(12, 2)
  status         String   @default("draft")
  statusSince    DateTime @default(now()) @map("status_since") @db.Timestamptz
  createdById    String?  @map("created_by_id") @db.Uuid

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId, status, statusSince])
  @@map("invoices")
}
```

The definition. New parts: `since`, `remindAfterDays`, `decision`, `approvals`, `afterDays`.

```ts
// src/features/invoices/invoice-workflow.ts
import { defineWorkflow } from "@/features/workflows/define-workflow";

export const invoiceWorkflow = defineWorkflow({
  key: "invoices.invoice",
  model: "Invoice",
  field: "status",
  since: "statusSince",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: {
      labelKey: "status-submitted",
      badge: "info",
      remindAfterDays: 3,
    },
    approved: { labelKey: "status-approved", badge: "success" },
    rejected: { labelKey: "status-rejected", badge: "destructive" },
    expired: { labelKey: "status-expired", badge: "outline" },
  },
  transitions: {
    submit: {
      from: ["draft", "rejected"],
      to: "submitted",
      permission: "invoices.submit",
      labelKey: "transition-submit",
    },
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: "invoices.decide",
      labelKey: "transition-approve",
      approvals: {
        covers: ["amount", "supplier", "createdById"],
        needs: ({ amount }) =>
          amount.gt(10_000)
            ? ["invoices.approve-department", "invoices.approve-finance"]
            : ["invoices.approve-department"],
      },
      refuse: (invoice, { userId }) =>
        invoice.createdById === userId ? "invoices.own-invoice" : null,
    },
    reject: {
      from: ["submitted"],
      to: "rejected",
      permission: "invoices.decide",
      labelKey: "transition-reject",
      decision: true,
      reason: "required",
      destructive: true,
    },
    withdraw: {
      from: ["submitted"],
      to: "draft",
      permission: "invoices.submit",
      labelKey: "transition-withdraw",
    },
    expire: {
      from: ["submitted"],
      to: "expired",
      permission: null,
      labelKey: "transition-expire",
      afterDays: 30,
      refuse: (_invoice, { userId }) =>
        userId === null ? null : "invoices.only-automatic",
    },
  },
});
```

`createdById` is in `covers`, because otherwise a person could approve, become the author, and their approval of an invoice that is now their own would still count.

"Any two people with this permission" is `needs: () => ["invoices.decide", "invoices.decide"]`.

The registration, for the list, the mail and the deadlines:

```ts
// src/features/invoices/workflows.ts
import { defineWorkflows, registered } from "@/features/workflows/register";
import { invoiceWorkflow } from "./invoice-workflow";

export const workflows = defineWorkflows([
  registered({
    workflow: invoiceWorkflow,
    labelKey: "invoice",
    event: "invoices.invoice-transitioned",
    describe: ({ id, number }) => ({ label: number, href: `/invoices/${id}` }),
  }),
]);
```

The schedules are off until the project turns them on, in `src/gato.config.ts`:

```ts
modules: {
  workflows: {
    schedules: {
      "workflows.waiting-digest-daily": { enabled: true },
      "workflows.expire-overdue": { enabled: true },
    },
  },
},
```

The transition command, the event, the pages and the delete command stay as they are in the documentation today. In a list, two calls are new:

```ts
const approvals = await loadApprovals(invoiceWorkflow, context, invoices);
// for each invoice:
transitions: await availableTransitions(invoiceWorkflow, context, invoice, approvals),
progress: await approvalProgress(invoiceWorkflow, context, invoice, approvals),
```

`<StatusBadge view={row.statusView} note={row.progress?.label} />` then shows "Submitted · 1 of 2". When one approval is enough, there is no count, and the screen looks as today.

### Fields and a condition on a transition

A second example. An approved invoice is marked as paid. The dialog asks for the date, the method and a note:

```ts
"mark-paid": {
  from: ["approved"],
  to: "paid",
  permission: "invoices.mark-paid",
  labelKey: "transition-mark-paid",
  input: {
    schema: z.object({
      paidOn: z.iso.date(),
      method: z.enum(["transfer", "card"]),
      note: z.string().trim().max(500).optional(),
    }),
    fields: {
      paidOn: { labelKey: "field-paid-on" },
      method: {
        labelKey: "field-method",
        options: { transfer: "method-transfer", card: "method-card" },
      },
      note: { labelKey: "field-note", multiline: true },
    },
    keep: ["paidOn", "method"],
  },
  check: async (tx, { record, organizationId }) => {
    const open = await tx.creditNote.count({
      where: { invoiceId: record.id, organizationId, status: "open" },
    });
    return open > 0 ? "invoices.open-credit-note" : null;
  },
  onTransition: async (tx, { recordId }, { organizationId }, input) => {
    await tx.invoice.updateMany({
      where: { id: recordId, organizationId },
      data: { paidOn: new Date(input.paidOn), paymentMethod: input.method },
    });
  },
},
```

The command, the page and the list do not change. A caller without the dialog sends the same values:

```ts
{ recordId, transition: "mark-paid", from: "approved",
  values: { paidOn: "2027-03-05", method: "transfer" } }
```

## Decisions

### Approvals

#### D1. How is the requirement declared?

Alternatives: (a) a list of permissions, one person for each, returned by a function of the record; (b) groups with a count, `[{ permission, count: 2 }]`; (c) a separate "approval policy" object.
Recommendation: (a). One rule covers both of the owner's cases, and the keys are checked by TypeScript. A function also covers the fixed case, so there is one form, not two. The list must not be empty; the engine refuses an empty one.

`permission` stays required and keeps its meaning: who takes part at all. It is checked before the record is read, as today. A definition error is thrown when `approvals` or `decision` is used without `since`.

#### D2. Can one person fill two places?

Alternatives: (a) no, one person gives one approval; (b) yes, an owner who holds both permissions approves for both.
Recommendation: (a). "Two approvals" then always means two people. If a project wants less for small amounts, `needs` returns a shorter list.

The row keeps every needed permission that the person held. When counting, the engine finds the best way to assign people to places. Without this, an owner who holds both permissions could take the place of the only head of department, and the invoice would be stuck. A person can approve only when that fills one more place.

**Never while impersonating.** A transition with `approvals` refuses an impersonated session with `core.impersonation-blocked`, whatever `blockedWhenImpersonating` says, also when one approval is enough. Otherwise one support person could sign in as the head of department, then as finance, and fill both places. Other transitions keep their own setting.

An approval stays valid when the person later loses the role or is suspended: it was a correct decision on that day.

#### D3. Where are approvals stored?

Alternatives: (a) rows of `status_changes` with `from_status = to_status` and two new columns; (b) a new table `approvals`.
Recommendation: (a). The last approval **is** the status change, so a second table would store it twice. The history list, the deletion with the record, the removal of an account, the "Support" badge, the reason and the tenant guard then work as they are. No existing row looks like this, because a transition cannot lead to its own status.

The price: a row no longer always means "the status changed". Project code that reads the table itself must skip rows where both are equal, but only if it uses approvals. (b) becomes better if approvals ever need their own life, such as comments or taking one back.

New columns: `approval_round` (text, empty for ordinary changes) and `approval_for` (text array: the needed permissions that the person held). Unique: organization, round, person. Rows live as long as the history of the record; `deleteStatusHistory` removes them.

#### D4. What makes old approvals invalid?

Alternatives: (a) a fingerprint of the submission and of the named fields; (b) any change of `updatedAt`; (c) the project calls a function after each edit.
Recommendation: (a). The round is a SHA-256 of the workflow, record, transition, `since`, the values in `covers` and the needed permissions. Only approvals with the current round count.

- **Withdrawn and submitted again:** `since` is new, so the round is new.
- **The amount changed:** the round is new. If somebody sets the old amount back, the old approvals count again. That is right: people approved exactly this.
- **The rule changed in a new release:** records with another requirement start again.
- **A note changed:** nothing happens, because the note is not in `covers`.

**The author:** the engine does not know which field holds the author, so the project names it in `covers`. If the author changes, also when the account is deleted and the field becomes empty, the approvals start again.

`covers` is required, also when it is `[]`. A forgotten list would let people change an approved amount, so the code must say it. The status, `since` and `updatedAt` are not allowed in it.

(b) is too broad: every small edit would throw decisions away. (c) is easy to forget, so it stays only for data in other tables, such as invoice lines. There the project calls `restartWaiting(tx, workflow, context, { recordId, from })`, which sets `since` to now: old approvals stop counting, and the deadline starts again. `from` is the status that the edit read. If the last approval came in meanwhile, the call throws `workflows.status-changed` and the edit rolls back, so nobody approves lines they did not see.

**The person must have seen this content.** The menu sends the round it was built with. If the amount changed after the page was loaded, the approval is refused with `workflows.record-changed`, and the page refreshes.

#### D5. What does a rejection do?

Alternatives: (a) `reject` is an ordinary transition, so one rejection changes the status at once; (b) rejections are counted like approvals.
Recommendation: (a). It needs no code: the status changes, and the approvals of that round no longer count. The history keeps them. The project decides where a rejection leads: `rejected`, or back to `draft`. A person who approved can still reject while the record waits.

#### D6. Two last approvals at once

Alternatives: (a) one lock per record around "add and count"; (b) count after the insert without a lock; (c) serializable transactions.
Recommendation: (a), with the existing `lockForOrganization`. With (b), each of the two transactions does not see the other's row, both stay at "1 of 2", and the status never changes. (c) needs retries in every project command.

The order: lock, read, check, then either add a row or make the ordinary status change. The change repeats the checks on the locked row and also compares `since`, so a record that was withdrawn and submitted again in between is not approved.

Only a transition with `approvals` takes the lock. The transaction must use the default isolation level of Postgres.

#### D7. What do callers see for an approval that is not the last?

Alternatives: (a) the same result type, with `from` equal to `to`; (b) a new result type.
Recommendation: (a). Existing commands and components keep their types. `runTransition` does **not** call the event callback, and `onTransition` does not run: the status did not change, so nobody must be told that it did. The audit log gets `workflow.approval_recorded`. There is no event for a single approval in 1.0.

A project that calls `applyTransition` in its own transaction emits the event itself. For a transition with `approvals` it must check `change.from !== change.to` first. The documentation says so.

A job cannot make a transition with `approvals`: it is no person. The engine refuses it.

### Waiting for me

#### D8. Registry or not?

Alternatives:

- (a) A new file per feature, `src/features/<x>/workflows.ts`, collected by `npx gato generate` into `src/server-registry.generated.ts`.
- (b) No registry: the project builds a page and jobs of its own and passes an array of its workflows.
- (c) The definitions go into `module.ts`.
- (d) `defineWorkflow` registers itself when its file is loaded.

Recommendation: (a). In the first plan (D2) nobody needed the list of definitions. Now three things do: the page, the mail and the deadlines, and two of them run in the worker. With (b) every project writes a page, a mail job, a schedule and settings again, and a forgotten workflow is silent. (c) puts functions such as `onTransition` into the browser bundle, because `module.ts` is loaded there. (d) knows only the files that happened to be loaded.

What stays from D2: a workflow is a plain object, the project has its own command and its own event, and `defineWorkflow` works without a registration. The registration adds only what the list needs:

| Field | Meaning |
| --- | --- |
| `workflow` | The definition |
| `labelKey` | What kind of record this is, from the texts of the feature |
| `event` | The event of the transition. TypeScript accepts only an event with the payload of `statusTransitionEvent`. Expiry emits it |
| `describe(record)` | The name and the link of one record |
| `where({ userId })` | Optional: a Prisma condition. It separates two workflows on the same field, or keeps only the records this person decides about. `userId` is `null` in a job |

The file is part of the worker, so it must not import Next.js or React. The existing architecture test covers it after one more file name in its list. The generator change needs a new `gatoFormat` (28).

#### D9. Which records wait for a person?

A record waits for a person when it has a transition with `decision: true` or `approvals` that `availableTransitions` would offer to this person now. The list and the menu use the same function, so they cannot disagree. Without a mark, every draft would wait for its author, because "Submit" is possible.

If a status has a transition with `approvals`, only those transitions put a record in the list; otherwise the transitions with `decision: true` do. A person who can only reject a record that waits for approvals does not see it.

So the list leaves out: records the person already approved, their own when `refuse` says so, records whose place is already filled, other organizations, disabled modules, and archived records. The archive filter of the Prisma client hides those by itself. A project that archives in its own way uses `where`.

#### D10. Live query or a table of open tasks?

Alternatives: (a) read the project's records by organization, status and `since`; (b) a table with one row for each waiting record.
Recommendation: (a). It is always right, also after a direct write, an import or a new definition. (b) needs a fill for existing records and a repair when the two disagree. The index `(organizationId, status, statusSince)` makes (a) cheap.

`refuse` and approvals are checked in code after the query. The page reads the oldest records first, in blocks of 100, until it has 50 rows or has read 500 records of one workflow. Then it says that there may be more. A project where most records are refused for a person uses `where({ userId })`.

#### D11. Page and link

The module ships the page `/waiting`: kind, name with a link, status, "1 of 2", waiting since. The person opens the record and decides there, after reading it. There are no decision buttons in the list.

The module adds **no link to the menu** by itself, because every project with `workflows` would get one after an update. The project adds it to `nav` of a feature. `npx gato new workflow` prints the lines.

#### D12. The mail

Alternatives: (a) a digest; (b) one mail per person and record at once; (c) one mail to the first free person.
Recommendation: (a). In a team of 30 with one permission, 20 invoices would send 600 mails with (b). (c) needs assignment, which the module does not have.

- **When.** On working days at 8:00 in the organization's timezone. The project can change the cron in `gato.config.ts`, for example to every hour.
- **To whom.** Members who can decide something. Not suspended accounts, not support staff without a membership. Custom roles count with their permissions. A global admin who is a member counts with the role in the organization, not as an admin of everything.
- **What.** Only records that started to wait since the last mail, and records whose reminder is due. Up to 10 with links, then "and N more". No new record means no mail, however often the job runs.
- **Off switch.** Each person can turn it off on `/waiting`.
- **Language.** The default language of the project, as for other mail to members.

Each person has a row in the new table `workflow_mail_settings`: on or off, and `last_sent_at`. The job moves `last_sent_at` and queues the mail in one transaction, so a second run sends nothing. After an outage the period since the last mail is simply longer. If nothing was sent, the date stays, so a person who gets a role later still hears about older records.

Known limit: a record that starts to wait for a person for another reason than its status, for example because a colleague left, is mailed with the reminder, not at once. The page shows it at once.

### Deadlines

#### D13. How is an overdue record found?

Alternatives: (a) a date field on the project's record; (b) the newest row of `status_changes` per record; (c) a table of deadlines.
Recommendation: (a), the field named in `since`. The engine writes it in the same update as the status. With (b) the database reads the whole history. (c) stores computed dates that are wrong after a change from 30 to 14 days, and needs a fill for existing records.

The deadline is computed at each run from the definition, so a changed number of days counts at once, for old records too. The field is optional; without it nothing changes. An existing project adds it in its own migration and can fill it from the history with SQL that the documentation has.

Postgres stores microseconds and JavaScript reads milliseconds. So the engine never compares `since` for equality; it uses the range of one millisecond.

#### D14. What does "after N days" mean?

Whole days in the organization's timezone. A record submitted on 1 March:

- `remindAfterDays: 3`: it is in the first digest from 4 March on.
- `afterDays: 30`: 31 March is the last day, and the record expires on 1 April.

So a deadline is never shorter than the promised number of days, and a clock change does not matter. Working days and holidays are not counted.

#### D15. The automatic transition

The job `workflows.expire` runs four times a day in each organization. It reads overdue records in blocks and moves each one in its own transaction with the registered event. It does not use the public `runSystemTransition`: it calls the engine inside the module, with the deadline and `where` as conditions of the update. The history shows "System".

- **Twice at once:** the second gets `workflows.status-changed` and goes on.
- **Withdrawn and submitted again after the search:** the update also requires that `since` is still overdue.
- **Refused by `refuse`:** it stays, and the job goes on with the next record.
- **Worker was down:** the next run finds everything that is overdue.
- **Archived:** hidden by the archive filter. After a restore an old record can be overdue at once; the restore command calls `restartWaiting` when it should get a new period.

`afterDays` cannot be combined with `approvals` or `reason: "required"`; the definition throws. The reminder is part of the digest, so it needs no job of its own.

#### D16. Without the `jobs` module

| Part | Without `jobs` |
| --- | --- |
| Approvals, history, "1 of 2" | Works |
| Page `/waiting` | Works |
| Mail and reminders | Never sent. The switch is not shown |
| Automatic transition | Never happens |
| `gato new workflow` | Works |

`workflows` does not start to require `jobs`. But a deadline that never comes must not be silent. A shipped test reads the registry and fails when a registered workflow has `remindAfterDays` or `afterDays`, and `jobs` is missing or the schedule is not set in `gato.config.ts`. `enabled: false` is a valid answer: then somebody decided it.

Both schedules are off by default. Otherwise each organization of each project with `workflows` would get jobs that do nothing.

### Generator

#### D17. What does `npx gato new workflow <feature> <name>` write?

It needs the module `workflows` and a model of the feature (`--model` when there are several). It writes:

- the definition with `draft`, `submitted`, `approved` and `rejected`, and the transitions `submit`, `approve`, `reject` and `withdraw`; `approve` and `reject` are decisions of one person,
- the transition command, the event, two permissions, the extension points and the texts for each project language,
- the registration in `workflows.ts`, and `workflows` in `requires`,
- the fields `status` and `statusSince` with the index, when the model has none,
- one test.

It prints what it cannot do safely: the migration, `startWorkflow` in the create command, `deleteStatusHistory` in the delete command, the check for one's own record, the menu link. Like the other kinds it never overwrites, and writes all or nothing. When it cannot read a file safely, it refuses and shows the lines to add.

#### D18. A test, although ADR-105 forbids it?

Alternatives: (a) one test that every label has a text in every language; (b) no test, only a hint.
Recommendation: (a), with a note in ADR-105. The ban is there because a generated test of logic repeats the template's own assumptions. This one compares two files that people edit later, and a missing label does not stop the build. Tests of permissions, `refuse` and isolation stay hints for the `test-writer`.

### Fields, conditions and imported history

#### D21. Fields on a transition

**Where they are declared.** On the transition, as `input: { schema, fields, keep }`. The schema is the only rule. It runs on the server in the engine, so it holds for every caller. The result is typed and goes to `check` and, as a fourth argument, to `onTransition`, in the transaction of the change. `refuse` does not get it, because the menu calls `refuse` before anybody has entered anything.

`transitionInputSchema` gets one optional property, `values`, so the project's command stays as it is. Unknown fields are dropped. Values for a transition without `input` are ignored, as a reason is today. A wrong value gives `workflows.input-invalid`; if the message of the Zod rule is an error code of the feature, for example `invoices.date-in-future`, the person sees that text. All values together have at most 10,000 characters as JSON.

**Which fields the dialog shows.** Alternatives: (a) a small fixed set, read from the schema; (b) a form builder; (c) no dialog, each project writes a form.
Recommendation: (a), with (c) as the way out.

| Schema | Field |
| --- | --- |
| `z.string()` | Text; with `multiline: true` a text area |
| `z.number()`, `z.int()` | Number |
| `z.iso.date()` | Date |
| `z.enum([...])` | Choice; `options` has a text for each value |
| `z.boolean()` | Checkbox |

Required, the lengths and the limits of a number come from the schema through `z.toJSONSchema`, so nothing is written twice. The browser gets this description, not the schema: the definition file also holds server code. An amount of money is text with a pattern, not a number.

For everything else, such as a file, a search for a record, a list of lines or fields that depend on each other, the project writes `form: "custom"` instead of `fields` and passes its own component:

```tsx
<TransitionActions … forms={{ "mark-paid": PaymentFields }} />
```

The component gets `{ values, onChange, disabled }` and is shown in the same dialog. The dialog keeps the reason, the buttons, the focus and service mode. The server uses the same schema. A schema that the table cannot show, without `form: "custom"`, is a definition error.

#### D22. Are the values kept in the history?

Alternatives: (a) nothing, unless the definition names the field in `keep`; (b) everything; (c) everything except fields marked as private.
Recommendation: (a). Everyone who can open the feature reads the history, and people write names and bank details into free text. With (b) and (c) a forgotten mark publishes it. The project saves what it needs in its own model with `onTransition`; `keep` is for showing it next to the decision.

- Kept values are in a new column `kept_values` (JSON) of the history row, after the schema has cleaned them. At most 4,000 characters; more is refused with `workflows.input-too-large`, not cut.
- They live and disappear with the history of the record. To erase one value, a project updates the column itself; the documentation shows it.
- `keep` refuses names that look like a secret, with the rule that logs use.
- **No value ever goes into the event, a webhook, the audit log, the application log or the mail**, also when it is kept. This is the rule for the reason today.
- The history shows label and value. A field that is no longer in the definition shows its raw name.

#### D23. Fields and several approvals

Alternatives: (a) not together: `input` and `approvals` on one transition are a definition error; (b) the first person enters the values, the others see and approve them, the last approval applies them; (c) each person enters values, and those of the last one count.
Recommendation: (a) for 1.0. With (c) people approve something they never saw. (b) needs a place for unfinished values, a screen that shows them, and rules for a correction, and it would keep personal data that nobody has approved yet.

What a project does instead covers both real cases:

- **The values are what people approve.** Put `input` on `submit`. The author enters them, `onTransition` saves them in the record, and `covers` names the fields. Everybody then approves exactly these values, and a change makes the approvals invalid.
- **The values belong to the time after the decision.** Put `input` on the next transition, as in `mark-paid`.

On a refusal: if `submit` is refused by the schema, `refuse` or `check`, nothing is saved and the dialog stays open with the values. If somebody later **rejects** the record, the saved values stay in it, and the author corrects them and submits again. `reject` can have its own `input`, because one person makes it.

`check` works with `approvals`: it runs for each approval, so the first person learns about the problem, not the last.

**Callers without a screen.**

| Caller | How |
| --- | --- |
| A job | `runSystemTransition` with `values`; the same schema and `check` |
| Many records at once | The project calls the command, or `applyTransition`, for each record with the same `values`. Each record is checked on its own. The module has no bulk screen |
| API key | The engine accepts a person's context or a job's, and a key is neither. An endpoint puts a job into the queue, as today. The values are checked in the job, so the endpoint checks them with the same schema first |
| MCP | No write tools in 1.0. A later tool can use the schema as its input |
| An automatic transition (`afterDays`) | Cannot have `input`: nobody enters it. Definition error |

#### D24. An async condition: `check`

Alternatives: (a) a new optional `check`; (b) `refuse` may return a promise; (c) only `onTransition`, which can already throw.
Recommendation: (a). (b) breaks the menu, which calls `refuse` for each record, and is dangerous: today a promise counts as "allowed". (c) stays possible, but mixes "may I" with "do it", and each project has to know which error to throw.

`check(tx, { record, input, organizationId, userId })` returns an error code or `null`. It runs after `refuse`, on the locked row, before the history row and `onTransition`. `record` is what `refuse` gets: the old status and the old `updatedAt`. `userId` is `null` in a job. A code undoes the whole change. Any other result, such as `undefined`, throws: a forgotten `return` must not allow a change. For an approval that is not the last, the record is read under the lock of the approvals, but its row is not locked; the last approval checks again.

It only reads. The menu does not run it, because that would be a query for each row and action. So the action stays visible, and the person sees the reason after choosing it. For the same reason a record can be in "Waiting for me" although `check` would refuse it. What can be decided from the record alone belongs in `refuse`.

`check` locks only the record. If two records compete for one thing, for example the last free place, the project locks the shared row in `check` or uses a unique constraint.

#### D25. Imported history

Alternatives: (a) one separate function that works only in an organization job; (b) optional date and author in `startWorkflow` and `applyTransition`; (c) the project writes to `status_changes` itself.
Recommendation: (a). With (b) a command that passes its input on would let anybody forge a decision. (c) has no checks.

`importStatusHistory(tx, workflow, ctx, recordId, changes)`, from `@/features/workflows/import`, not from `api`:

- **Who may call it.** Only code in a job, with the context of an organization job; the same guard as `runSystemTransition`. A shipped test refuses an import of this file from a `"use server"` file, a route or a page. Who may start the job is the decision of the import command, in the separate import plan.
- **`source` is `import`.** The function sets it. No parameter and no input schema has `source`.
- **Date.** `created_at` is the original date. It must not be in the future.
- **Author.** The original author is **text** in the new column `imported_author`, up to 200 characters, or empty. It is never linked to an account, so an import cannot say that a user of the app did something. `actor_user_id` is the person who ran the import. The history shows the author with the badge "Imported".
- **Once per record.** It refuses a record that already has history. So a repeated import adds nothing, and nobody can slip an old row into a real history.
- **A complete chain.** The first change has no `from`. Each next one starts where the last ended, dates do not go back, all statuses are declared (a `retired` one is fine), and the last one is the status of the record. Equal dates get one millisecond each, so that the order stays.
- **No effects.** No permission check, `refuse`, `check`, `onTransition`, event or mail. Imported rows never count as approvals, because they have no round.

The author's name is personal data without an account. It is deleted with the record's history. The import should leave it empty when the name is not needed. The import calls this function instead of `startWorkflow`. The function does not touch `since`; the import sets that field when it creates the record. Old records with an old date can then expire in the next run, which the documentation says.

Mapping of files, preview, start and report of an import are in the separate plan.

### Data and texts

#### D19. Migrations

One migration for the module: four columns (`approval_round`, `approval_for`, `kept_values`, `imported_author`) and a unique index on `status_changes`, and the table `workflow_mail_settings`. All of it comes in the first task, so a project migrates the module once. The columns are empty or have a constant default, so Postgres does not rewrite the table. Building the index blocks writes to the history for a moment; on a very large table the project can create it concurrently by hand.

A project that uses `since` adds its field and index in a migration of its own.

#### D20. Texts

Texts are keys in `en` and `pl` from the start, in `src/features/workflows/i18n/`. The plan has the table.

## What we cut

| Cut | Why, or what to do instead |
| --- | --- |
| Substitutes | Needs a table (who, for whom, from, to), a rule in the count so that one person does not fill two places, "on behalf of" in the history, and mail to the substitute. Until then give a second person the permission |
| Assigning a record to one person | `where({ userId })` with a field of the project covers "my department" |
| Approvals in a fixed order | Use two statuses, for example `submitted` and `checked` |
| Taking one's own approval back | Reject, or the author withdraws |
| An event and a webhook for a single approval | The audit log has it. Add it when somebody needs it |
| Showing whose approval is missing | The menu shows the count, the history shows who approved |
| Deciding in the list, in bulk or from the mail | People should see the record first |
| Search, filters and pages in the list | 50 oldest records |
| Reminders to other people, such as the author | Write a [job](https://docs.gatojs.com/modules/jobs) |
| Several reminders, escalation, working days | One reminder per status |
| Mail settings per workflow, a language per person | One switch per person |
| A card on the dashboard, a number in the menu | Later |
| A check that enough people hold a permission | See risks in the plan |

| Fields together with `approvals` on one transition | Fields on `submit`, or on the step after the decision (D23) |
| Default values in the dialog, for example today | A project form |
| Files, record search, money and lists as shipped fields | A project form |
| An error next to the wrong field from the server | The browser checks required fields and limits; the server gives one text |
| Fields in a bulk change on the screen | One dialog per record; code can pass the same values to many |
| Imported authors linked to accounts | Text only (D25) |

## Open questions

1. [answered: yes] **A registry file `workflows.ts` per feature?** It reverses part of D2 of the first plan. Recommendation: yes (D8). Without it every project builds the list, the mail and the deadlines itself.
2. [answered: yes] **One mail on working days at 8:00, only when something is new or a reminder is due?** Recommendation: yes (D12), off until the project turns it on, and each person can opt out. Every hour is a one-line change in the project.
3. [answered: yes] **Does one person fill only one place, also an owner who holds both permissions?** Recommendation: yes (D2). In a company with one active approver, `needs` must return one permission.
4. [answered: yes] **No menu link from the module?** Recommendation: yes (D11). The other way, every project with `workflows` gets a new link after an update.
5. [answered: yes] **May the generator write one test about texts?** It changes ADR-105. Recommendation: yes (D18).
6. [answered: yes] **No `input` together with `approvals` in 1.0?** Recommendation: yes (D23). Fields on `submit` cover it honestly. Adding it later breaks nothing, because it is a definition error today.
7. [answered: yes] **Values are not kept in the history unless the definition names them?** Recommendation: yes (D22).
8. [answered: yes] **Is the author of an imported change only text, never an account?** Recommendation: yes (D25). Otherwise the history could say that a user of the app made a decision that nobody checked.
