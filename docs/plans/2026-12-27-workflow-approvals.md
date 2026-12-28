# Approvals, waiting list, deadlines and a generator for workflows: plan

Status: **accepted** by the owner on 2026-12-27. Spec: [`2026-12-27-workflow-approvals.md`](../specs/2026-12-27-workflow-approvals.md) (D1 to D25). Questions 1 to 8 of the spec are answered with the recommendation. Fields on a transition, `check` and imported history (T11, T12) were added to the scope on the same day; their questions 6 to 8 are open.

Base: `main` at `ad88c1ffa` (GatoJS 0.147.1, core 0.103.1, `workflows` 0.1.0, `gato-cli` 0.47.1, `gatoFormat` 27). Task mode: strict, because this is the GatoJS repository. No dependencies were installed for this plan: the code was read, nothing was run.

Integration branch: none. Each phase ends with a release that is useful alone.

## The plan in short

| Phase | Tasks | What the owner gets |
| --- | --- | --- |
| 1. Approvals | T1 to T4 | An invoice needs two people. "1 of 2" on the page, each decision in the history |
| 2. Fields and conditions | T11, T12 | "Mark as paid" asks for a date and a method. A condition can read the database. An import can write old history |
| 3. Waiting for me | T5, T6 | The page `/waiting` |
| 4. Mail and deadlines | T7, T8 | A digest with reminders, records that expire |
| 5. Generator | T9 | `npx gato new workflow` |
| 6. Proof and documentation | T10 | The whole thing in a generated project, documentation, release |

Phase 1 comes first because projects cannot build it well themselves: the race of two last approvals is easy to get wrong. Phase 2 comes next because it needs no new `gatoFormat`, and the import plan needs its function. If time is short, stop after any phase.

The extension adds two tasks (one L, one M) to the ten. T1 grows by two columns and stays M; T10 grows by a part of the fixture and the documentation and stays M. In total: 4 L, 8 M.

## Tasks

Size: **S** is a few files with one idea, **M** is a normal PR, **L** is the largest PR we accept. These are sizes, not days.

| Task | What | Depends on | Size | Status |
| --- | --- | --- | --- | --- |
| T1 | Schema, new parts of the definition, `since` | none | M | done |
| T2 | The approval engine | T1 | L | done |
| T3 | Reads and screens: menu, badge note, history | T2 | M | done |
| T4 | Fixture with approvals, browser test, ADR, release | T3 | M | done |
| T5 | File kind `workflows.ts` and the registration | T1 | M | done |
| T6 | "Waiting for me": query and page | T3, T5 | M | done |
| T7 | Digest with reminders, personal switch | T6 | L | todo |
| T8 | Automatic transition | T5 | M | todo |
| T9 | `npx gato new workflow` | T5 | L | todo |
| T10 | Generated project, documentation, release | T4, T7, T8, T9, T12 | M | todo |
| T11 | Engine: `input`, `check`, imported history | T2 | L | todo |
| T12 | Screens: fields in the dialog, kept values, imported rows | T3, T11 | M | todo |
| T13 | Trial: a short `AGENTS.md` inside the module | T11 | S | todo |

| Wave | Tasks | Notes |
| --- | --- | --- |
| 1 | T1 | Everything uses its types |
| 2 | T2, T5 | Different files: engine, and generator |
| 3 | T3, T11, T8, T9 | T3 edits screens and reads, T11 the engine. T8 and T2 both edit `services/status-model.ts`, so T8 starts after T2 is merged. With at most two people: T3 and T11 first |
| 4 | T4, T12, T6 | T12 and T4 need T3. T6 needs the screens of T3 |
| 5 | T7 | |
| 6 | T10 | |
| any, after T11 | T13 | Does not block T10 or a release |

The archive plan of the same day changes the same fixture (`requests-module`), the scaffold templates and `gato-cli`. Whoever merges second rebuilds the CLI bundle and takes the next version number. Neither plan needs code of the other.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs the checklist and mutation testing on the changed files. `src/features/workflows/` is on the critical list (`mutation-gate.json:44`), so each surviving mutant is killed or explained.
4. Gates: `npm run verify`, `npm run test:integration` with your own `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL`, the `gato-code-review` skill.

## Example data

Organization ACME, timezone `Europe/Warsaw`. The workflow is the invoice of the spec. Up to 10,000 needs `invoices.approve-department`; above that also `invoices.approve-finance`.

| Person | Role | Holds |
| --- | --- | --- |
| ANNA | member | `submit`. Author of all invoices |
| HEAD | custom role on `member` | `decide`, `approve-department` |
| HEAD2 | the same role as HEAD | the same |
| FIN | custom role on `member` | `decide`, `approve-finance` |
| OLA | owner | all of them |

Invoice BIG has the amount 12,000, invoice SMALL has 500. "Round" is the fingerprint of spec D4.

## Data model

One schema change of the module, made in T1. The repository commits no migration ([ADR 13](../adrs/13-the-kit-commits-no-migrations-and-the-project-does.md)); each project creates its own:

```prisma
model StatusChange {
  // …
  approvalRound  String?  @map("approval_round")
  approvalFor    String[] @default([]) @map("approval_for")
  keptValues     Json?    @map("kept_values")
  importedAuthor String?  @map("imported_author")

  @@unique([organizationId, approvalRound, actorUserId])
}

model WorkflowMailSetting {
  id             String    @id @default(uuid(7)) @db.Uuid
  organizationId String    @map("organization_id") @db.Uuid
  userId         String    @map("user_id") @db.Uuid
  enabled        Boolean   @default(true)
  lastSentAt     DateTime? @map("last_sent_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  user         User         @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([organizationId, userId])
  @@index([userId])
  @@map("workflow_mail_settings")
}
```

Ordinary changes have an empty round. Postgres treats empty values as different, so the unique index does not touch them. `source` gets the third value `import`; the column is text, so this needs no migration.

A project that uses `since` adds the field and `@@index([organizationId, status, statusSince])` itself. For existing records the documentation gives this SQL:

```sql
UPDATE invoices i SET status_since = c.created_at
FROM (
  SELECT DISTINCT ON (record_id) record_id, created_at
  FROM status_changes
  WHERE workflow = 'invoices.invoice' AND from_status IS DISTINCT FROM to_status
  ORDER BY record_id, created_at DESC
) c
WHERE c.record_id = i.id;
```

Without the SQL all existing records count from the day of the migration.

## Messages

In `src/features/workflows/i18n/`, both files from the first commit.

| Key | en | pl | Task |
| --- | --- | --- | --- |
| `errors.already-approved` | You have already approved this | Już to zatwierdzono z Twojego konta | T2 |
| `errors.approval-not-needed` | Your approval is not needed here | Twoje zatwierdzenie nie jest tu potrzebne | T2 |
| `errors.record-changed` | The record has changed in the meantime. Check it and try again | Rekord zmienił się w międzyczasie. Sprawdź go i spróbuj ponownie | T2 |
| `action-approval-recorded` | Approval recorded | Zapisano zatwierdzenie | T2 |
| `errors.input-invalid` | Check the entered data | Sprawdź wprowadzone dane | T11 |
| `errors.input-too-large` | The entered data is too long | Wprowadzone dane są za długie | T11 |
| `field-required` | This field is required | To pole jest wymagane | T12 |
| `field-invalid` | Check this value | Sprawdź tę wartość | T12 |
| `field-choose` | Choose | Wybierz | T12 |
| `value-yes` | Yes | Tak | T12 |
| `value-no` | No | Nie | T12 |
| `history-imported` | Imported | Import | T12 |
| `history-author-unknown` | Unknown author | Nieznany autor | T12 |
| `approval-progress` | {given} of {needed} | {given} z {needed} | T3 |
| `toast-approval-saved` | Approval saved. Others still have to approve | Zatwierdzenie zapisane. Muszą zatwierdzić jeszcze inne osoby | T3 |
| `history-approval` | Approval given: {transition} | Zatwierdzenie: {transition} | T3 |
| `no-more-changes` (new text) | Nothing more to do here right now | Nie masz tu teraz nic więcej do zrobienia | T3 |
| `no-more-changes-of` (new text) | Nothing more to do here right now: {record} | Nie masz tu teraz nic więcej do zrobienia: {record} | T3 |
| `waiting-title` | Waiting for me | Czeka na mnie | T6 |
| `waiting-empty` | Nothing is waiting for you | Nic na Ciebie nie czeka | T6 |
| `waiting-kind` | Type | Rodzaj | T6 |
| `waiting-record` | Record | Rekord | T6 |
| `waiting-status` | Status | Status | T6 |
| `waiting-since` | Waiting since | Czeka od | T6 |
| `waiting-limited` | The oldest records are shown. There may be more | Pokazano najstarsze rekordy. Może być ich więcej | T6 |
| `waiting-incomplete` | Some records could not be loaded, so this list is not complete. | Nie udało się wczytać części rekordów, więc ta lista jest niepełna. | T6 |
| `waiting-mail` | E-mail me when something new is waiting | Wysyłaj mi e-mail, gdy czeka coś nowego | T7 |
| `errors.mail-setting-failed` | The setting could not be saved | Nie udało się zapisać ustawienia | T7 |
| `emails.waiting-digest.subject` | {count, plural, one {# record is waiting for you} other {# records are waiting for you}} | {count, plural, one {# rekord czeka na Ciebie} few {# rekordy czekają na Ciebie} many {# rekordów czeka na Ciebie} other {# rekordu czeka na Ciebie}} | T7 |
| `emails.waiting-digest.days` | {days, plural, =0 {since today} one {for # day} other {for # days}} | {days, plural, =0 {od dziś} one {od # dnia} other {od # dni}} | T7 |
| `emails.waiting-digest.more` | and {count} more | i jeszcze {count} | T7 |
| `emails.waiting-digest.cta` | Open the list | Otwórz listę | T7 |
| `emails.waiting-digest.subject-limited` | Records are waiting for you | Rekordy czekają na Ciebie | T7 |
| `emails.waiting-digest.intro` | These records are waiting for your decision: | Te rekordy czekają na Twoją decyzję: | T7 |
| `emails.waiting-digest.turn-off` | You can turn this e-mail off at the top of the list. | Ten e-mail możesz wyłączyć u góry listy. | T7 |
| `emails.waiting-digest.more-limited` | There may be more | Może być ich więcej | T7 |
| `emails.waiting-digest.incomplete` | Some records could not be loaded. Open the list to check. | Części rekordów nie udało się wczytać. Otwórz listę, aby sprawdzić. | T7 |
| `errors.mail-setting-members-only` | Only members of this organization get this e-mail | Ten e-mail dostają tylko członkowie tej organizacji | T7 |

The mail keys sit under `emails`, as in `src/features/webhooks/i18n/en.json`. Mail texts support plurals (`src/shared/lib/mail/email-messages.ts:40`).

## T1. Schema, definition and `since`

**Branch** `feat/workflow-since` · Depends on: none · Status: done · M · D1, D13, D15, D19

Versions: `workflows` 0.2.0.

T1, T2 and T3 are released together. T1 already accepts `approvals` in a definition, but nothing enforces them before T2, so one person could change the status alone. Until T3 the menu sends no round, so T2 alone refuses every approval from the screen.

Seams:

- `prisma/schema/workflows.prisma` (one schema change, no committed migration, ADR 13); `gato/modules/workflows.json`: relations `workflowMailSettings WorkflowMailSetting[]` for `Organization` and `User`.
- `src/features/workflows/define-workflow.ts`, all additions optional:
  - `WorkflowDefinition.since?: SinceField<Model>`: a required `DateTime` field, not `createdAt` or `updatedAt`.
  - `Workflow.since?: string`: `defineWorkflow` returns it, and the engine reads it.
  - `WorkflowStatus.remindAfterDays?: number`.
  - `WorkflowTransition.decision?: true`, `afterDays?: number`, `approvals?: WorkflowApprovals<Model>`.
  - `WorkflowApprovals<Model> { covers: readonly CoveredField<Model>[]; needs(record: RecordOf<Model>): readonly PermissionKey[] }`. `CoveredField` excludes `id`, `organizationId`, `updatedAt`. It must be distributive, `Model extends WorkflowModel ? Exclude<…> : never`; with a plain `Exclude` no `Workflow<"Invoice">` fits the parameter type `Workflow`. The status and `since` fields are refused by the definition check.
- `src/features/workflows/services/status-model.ts`: `moveStatus` also writes `since` when the definition has it, and its `where` also requires the `since` that was read before the update.
- `src/features/workflows/services/restart-waiting.ts` (new), exported from `api.ts`: `restartWaiting(tx, workflow, actor, { recordId, from }): Promise<void>`. `from` is the status that the caller read before its edit. The row changes only when the status is still `from`.

### Behaviors

1. A workflow without `since` → `moveStatus` calls `updateMany` with exactly the `where` and `data` of today.
2. With `since: "statusSince"`, submit at `2027-03-01T10:00:00.000Z` → `statusSince` is `2027-03-01T10:00:00.000Z` and the status is `submitted`, in one `updateMany`. Its `where` is the one of today plus the date that was read, as a range of one millisecond: `statusSince: { gte: <read>, lt: <read + 1 ms> }`.
3. `approvals`, `decision`, `remindAfterDays` or `afterDays` without `since` → throws `workflow invoices.invoice: transition approve needs since`, or `… status submitted needs since`.
4. `afterDays: 0`, `1.5` or `-1` → throws `workflow invoices.invoice: afterDays of expire must be a whole number of at least 1`. The same rule and text for `remindAfterDays` of a status.
5. `afterDays` with `approvals`, or with `reason: "required"` → throws `workflow invoices.invoice: transition expire is automatic and cannot need approvals or a reason`. `afterDays` with `decision` → throws `workflow invoices.invoice: transition expire is automatic and cannot be a decision`.
6. `covers: ["status"]` or `["statusSince"]` → throws `workflow invoices.invoice: approve cannot cover status` (or `statusSince`).
7. `remindAfterDays` on `approved`, from which no transition has `decision` or `approvals` → throws `workflow invoices.invoice: nobody decides in status approved, so remindAfterDays has no effect`.
8. Types: `since: "updatedAt"`, `since: "number"`, `covers: ["amonut"]`, `needs: () => ["invoices.unknown"]` and `approvals` without `covers` do not compile. All existing type tests pass unchanged.
9. `restartWaiting` on a submitted invoice of ACME → `statusSince` is now, the status is the same, and there is no history row. For an invoice of another organization → `workflows.record-not-found`, nothing changed. When the status is not `from`, or `from` is missing → `workflows.status-changed`, nothing changed. Without `since` in the definition → throws `workflow requests.request: restartWaiting needs since`.
10. All existing tests of `src/features/workflows` keep their expectations about behavior. Only three places learn the new schema: `historyOf` in `transition-world-fixture.ts` leaves out the four columns, "fills in a first row" in `status-change-table.integration.test.ts` expects them empty, and `scripts/gato/__tests__/workflows-module.test.ts` has the new schema, relations and version.
11. After the schema change an old history row has `kept_values` and `imported_author` empty and `approval_for` `[]`.
12. Another transaction runs `restartWaiting` on a draft and has not committed; ANNA submits the draft and waits for the row; the other one commits → `workflows.status-changed`, the status stays `draft`, `statusSince` is the date of `restartWaiting`, no history row, and `refuse` is not asked. The other one rolls back → the submit works. This holds for every transition of a workflow with `since`, also without `refuse`. The code is the existing one; `workflows.record-changed` comes only with T2.
13. `status_since` in the database is `08:00:00.123456` or `08:00:00.999999`, written by SQL → the transition works.

### Mutations to kill

- `since` written in a second query; `since` written when the definition has none.
- One of the definition checks removed; `< 1` changed to `< 0`.
- `restartWaiting` without `organizationId` or without `from`; the status compared in a separate read and not in the update; an update of no record accepted.
- The date that was read left out of the `where`, or required only when the transition has `refuse`; equality or a missing upper limit instead of the range.

## T2. The approval engine

**Branch** `feat/workflow-approvals` · Depends on: T1 · Status: done · L · D1 to D7

Versions: `workflows` patch.

Seams:

- `contracts/transition.schemas.ts`: `transitionInputSchema` gets `round: z.string().max(64).optional()`.
- `services/approval-round.ts` (new): `approvalRound(workflow, name, record): { round: string; needs: readonly PermissionKey[] }`. SHA-256, hex, of the JSON of workflow key, transition, record id, `since`, the covered values by field name in sorted order, and the sorted `needs`: `[key, transition, id, since, [[field, value], …], [permission, …]]`. `Date` as ISO text, `Decimal` and `bigint` as text. The format is fixed: another one restarts every open approval, so a test holds one literal hash.
- `services/filled-places.ts` (new, pure): `filledPlaces(needs: readonly string[], approvals: readonly (readonly string[])[]): number`. The largest number of places that can be filled when each approval fills one.
- `services/record-approval.ts` (new): called by `applyTransitionWithActor` when the transition has `approvals`.
- `services/apply-transition.ts`, `commit-transition.ts` (no announcement when `from === to`), `audit-transition.ts` (`workflow.approval_recorded`), `module.ts` (audit label).

A transition with `approvals` always refuses an impersonated session, whatever `blockedWhenImpersonating` says. The check stays where it is today: after the permission, before the reason and the first query.

The order inside the transaction: permission and impersonation, `lockForOrganization(tx, organizationId, "workflow:<key>:<recordId>")`, read the record, compare the status, `refuse`, compute the round, compare it with the input, read the approvals of this round, count. Then either add a row with `from_status = to_status`, or make the ordinary change with the round in its row. The change repeats `refuse` and compares the round again, on the locked row and with the old `since`.

### Behaviors

1. HEAD approves BIG → result `{ from: "submitted", to: "submitted", transition: "approve" }`. The status stays `submitted`. One row with `from_status` and `to_status` `submitted` and `approval_for` `["invoices.approve-department"]`. No event, no `onTransition`. Audit: `workflow.approval_recorded`.
2. Then FIN approves → `to: "approved"`, one event, `onTransition` once, audit `workflow.status_changed`. The history has 4 rows: created, submitted, HEAD, FIN.
3. FIN first, HEAD second → the same end.
4. HEAD approves SMALL → `approved` at once.
5. HEAD approves BIG twice → the second gets `workflows.already-approved`; still one row.
6. HEAD, then HEAD2 on BIG → HEAD2 gets `workflows.approval-not-needed`.
7. `needs` is `["invoices.decide", "invoices.decide"]`: HEAD and HEAD2 → `approved`. HEAD alone → `submitted`.
8. OLA approves BIG first, then HEAD → `approved`: OLA counts for finance. OLA, then FIN → `approved` too.
9. OLA alone on BIG → `submitted`, one filled place.
10. ANNA → `core.denied`, and the record is not read. With all permissions she gets `invoices.own-invoice`.
11. HEAD and FIN approve BIG at the same moment, 20 times on 20 records → each record is `approved`, with exactly one event and one row from `submitted` to `approved`.
12. HEAD approves BIG. ANNA withdraws and submits it again. FIN approves → `submitted`: only FIN counts. HEAD can approve again → `approved`.
13. HEAD approves BIG. The amount becomes 13,000. FIN approves with the new round → `submitted`, only FIN counts.
14. As 13, but the amount goes back to 12,000 before FIN approves → `approved`.
15. HEAD approves BIG, a note outside `covers` changes, FIN approves → `approved`.
16. FIN sends the round of a page that showed 12,000 after the amount became 90,000 → `workflows.record-changed`, no row. Without a round → the same.
17. The amount changes, in another transaction, between the read and the update of the last approval → `workflows.record-changed`, the status stays `submitted`. The range for `since` is in place from T1 and does not see this change, so the second comparison of the round is needed. When the other transaction runs `restartWaiting` instead, the range of T1 refuses the change with `workflows.status-changed`, and the status stays `submitted`.
18. FIN rejects after HEAD approved → `rejected` at once. HEAD's row stays in the history.
19. `needs` returns `[]` → throws `workflow invoices.invoice: approve needs at least one approval`. Nothing changes.
20. `runSystemTransition` with `approve` → `workflows.transition-not-allowed`. An impersonated HEAD → `core.impersonation-blocked`, see 28. The job is refused before any query.
21. An invoice of another organization → `workflows.record-not-found`, no row. Two records with the same amount, supplier and `since` have different rounds.
22. HEAD approves and the account is deleted; FIN approves → `approved`. HEAD's row has no person.
23. The event callback of the last approval throws → no status change and no row for FIN; HEAD's row stays.
24. `status_since` in the database is `10:00:00.123456` → the last approval still works.
25. Superadmin in service mode without a confirmation → the command refuses, as today. With it → one place, `service_mode` is true.
26. `filledPlaces(["a","b"], [["a","b"],["a"]])` → `2`; `(["a","b"], [["a"],["a"]])` → `1`; `(["a","a"], [["a"],["a"]])` → `2`; `(["a"], [])` → `0`.
27. Property: the order of the approvals never changes `filledPlaces`, and one more approval never lowers it.
28. Without `blockedWhenImpersonating` on `approve`: a support person impersonates HEAD, then FIN, on BIG → both get `core.impersonation-blocked`, no row, the status stays `submitted`. The same for HEAD on SMALL. `reject` without the setting still works while impersonating.
29. `covers` has the author. HEAD approves BIG, the author becomes HEAD, FIN approves → `submitted`, only FIN counts.
30. A person with `invoices.decide` and none of the needed permissions → `workflows.approval-not-needed`. A person who waited for the lock while somebody else took the last place → `workflows.status-changed`.
31. `applyTransition` and `runTransition` called with the id in upper case behave as with lower case. HEAD (lower) and FIN (upper) approve BIG at the same moment → `approved`, one event. HEAD twice, once with each form → `workflows.already-approved`, one row. The result, the event and the audit log have the id in lower case.
32. An edit reads `submitted`, changes the invoice lines and calls `restartWaiting` with `from: "submitted"`, while the last approval is open. The approval commits → the edit gets `workflows.status-changed`, the lines stay as they were, the status is `approved`. The approval rolls back → the edit is saved, and the approvals start again.
33. The edit of 32 comes first and the last approval waits for it → `workflows.status-changed`, the status stays `submitted`, and the lines are the new ones. HEAD and FIN must both approve again.
34. `filledPlaces(["b","a","a"], [["b"],["a","b"],["b"]])` → `2`.

### Mutations to kill

- No lock; the lock taken after the approvals are read.
- `organizationId` removed from the query of approvals or from the lock.
- Workflow or record id removed from the round, or from the query of approvals.
- `covers`, `since` or `needs` left out of the round.
- Greedy counting instead of the best assignment.
- The announcement or `onTransition` for a single approval.
- The second comparison of the round removed; a comparison of `since` for equality.
- The refusal of a job removed.
- The id used as it came, in the lock or in the event.
- A person moved to a place that is not free in `filledPlaces`; another format of the round.
- An impersonated approval refused only with `blockedWhenImpersonating`, or only when several approvals are needed; the refusal extended to transitions without `approvals`.

## T3. Reads and screens

**Branch** `feat/workflow-approvals-ui` · Depends on: T2 · Status: done · M · D3, D7

Versions: `workflows` patch.

Seams:

- `server.ts`: `loadApprovals(workflow, context, records): Promise<Approvals>`; `availableTransitions(workflow, context, record, approvals?)`; `approvalProgress(workflow, context, record, approvals?): Promise<{ given: number; needed: number; label: string } | null>`.
- `contracts/status-view.types.ts`: `TransitionView.to: string`, the status after the transition, and `TransitionView.approval?: { given: number; needed: number; round: string }`; `StatusHistoryRow` stays.
- `components/transition-actions.tsx`, `status-badge.tsx` (`note?: string`), `status-history.tsx`. `onChanged` of `TransitionActions` gets the change, `(change: { from: string; to: string }) => void`; a handler without an argument still fits.

The covered values reach the browser only as the round, a hash. Somebody who can guess an amount could confirm it with the hash, but only people who may approve the record get it.

### Behaviors

1. BIG with HEAD's approval, for FIN → `approve` with `{ given: 1, needed: 2 }` and a round of 64 characters. For HEAD and HEAD2 → no `approve`, but `reject`. For an impersonated FIN → no `approve` either.
2. `approvalProgress` for ANNA on BIG → `{ given: 1, needed: 2, label: "1 of 2" }`, in Polish `"1 z 2"`. On an approved invoice → `null`.
3. The menu shows "Approve (1 of 2)". A transition without `approvals`, or SMALL with one needed approval, shows only its label, and `approvalProgress` is `null`. The round is still sent for SMALL.
4. HEAD chooses it on a fresh BIG → the command gets `round`. The toast is "Approval saved. Others still have to approve". `onChanged` runs, the page refreshes.
5. FIN is last → the toast is "Status changed".
6. `workflows.record-changed`, `workflows.already-approved` and `workflows.approval-not-needed` close the dialog and refresh the page.
7. `<StatusBadge view note="1 of 2" />` → text "Submitted · 1 of 2". Without `note` → the same HTML as today.
8. The history of BIG, newest first: "Submitted → Approved" by FIN, "Approval given: Approve" by HEAD, "Draft → Submitted", "Created". A removed transition shows its raw name.
9. 50 invoices with `loadApprovals` → one query of approvals. Without approvals in the workflow → no query.
10. A record of another organization → `[]` and `null`.
11. `approvals` that were loaded without this record → `availableTransitions` and `approvalProgress` throw `workflow invoices.invoice: the approvals of record <id> were not loaded`, in every status. A record that was loaded and has no approvals does not throw, also when its status needs none. The id in the text is in lower case.
12. HEAD approves BIG → `onChanged` gets `{ from: "submitted", to: "submitted" }`. The last approval → `{ from: "submitted", to: "approved" }`.
13. A record passed with an id in upper case → the same menu, round and progress as in lower case, also when its approvals were loaded in the other form.
14. Two transitions with `approvals` from one status → `approvalProgress` shows the first one in the order of the definition.
15. `needs` throws or returns `[]` for one record → only this approval of this record is hidden: the menu has no `approve`, `approvalProgress` is `null`, and the other records and transitions stay. `loadApprovals`, or a read without loaded approvals, logs one error for each such record and transition, with the workflow key, the transition key, the record id and the name of the error. The log has no text of the thrown error and no value of the record. The engine still throws, see T2, behavior 19.
16. The page refreshes behind an open dialog → the command gets the round that the person saw.
17. A record that was read again with another round after its approvals were loaded → `availableTransitions` and `approvalProgress` throw an error with the workflow key and the record id that says to load the approvals again. A change outside `covers` does not throw.
18. The command returns `{ success: true }` without data → the toast is "Status changed", the page refreshes, and `onChanged` gets the asked `from` and the `to` of the transition.
19. Nothing is left in the menu, after an approval or after a change → the text that takes the focus is "Nothing more to do here right now".
20. The dialog of an approval has the title "Approve (1 of 2)", with the progress that the person chose. Its button says "Approve".

### Mutations to kill

- The person's own approval not checked; `given` counts rows instead of filled places.
- `round` not sent; a wrong toast for `from === to`.
- `organizationId` removed from the query in `loadApprovals`.
- Approvals of other records shown as none; a loaded record without approvals refused.
- `onChanged` without the change; the id used as it came; the last transition with `approvals` instead of the first.
- A broken `needs` hidden without a log, or logged with its message; approvals of another round shown as none.

## T4. Fixture, browser test, ADR, release of phase 1

**Branch** `test/workflow-approvals-fixture` · Depends on: T3 · Status: done · M

Versions: none.

Release note of this first release, for people who work on GatoJS or on a project with `workflows`: `prisma db push` stops with a data-loss warning on an existing database, because `status_changes` gets a unique index. Drop the existing integration test database once. `npm run dev:local` also uses `prisma db push` when the project has no migrations, so its database stops in the same way: drop it, or accept the warning by hand after checking that it is only about this index.

Seams: `packages/gato-cli/src/__tests__/fixtures/requests-module/` gets `amount`, `statusSince`, two permissions and `approvals` on `approve`; two custom roles in the test app; `e2e/gato/requests.spec.ts`; `docs/adrs/` (next free number): "Approvals are rows of the status history and count for one round". ADR-118 gets a link and a changed sentence about what a row means. `gato-code-review`: `covers: []` needs a reason; an edit of child rows calls `restartWaiting`.

A form next to `TransitionActions` keeps the values that it loaded, and a refresh brings a new round. Without a guard somebody approves an amount that they did not see. So the page always shows the current amount next to the status, and the form of the fixture shows a notice when its values are older than the current ones. A different version alone is not a reason: a change of the status, for example the last approval, also changes it. With equal values the form takes the new version without a notice and keeps what the person typed.

The amount is locked after the approval: the update has the condition in its `where`, so an approval made at the same moment cannot be missed.

The documentation says this, and says that a list must pass the loaded approvals as the fourth argument of `availableTransitions` and `approvalProgress`. Otherwise every row makes its own queries.

### Behaviors

1. Browser: Basia submits a request for 12,000. Head approves → "Submitted · 1 of 2" and a toast. Finance approves → "Approved". The history shows both names.
2. Browser: Basia changes the amount after the first approval → the badge shows "0 of 2".
3. Browser: Finance has the old page open, the amount changes, Finance approves → "The record has changed in the meantime…", the status stays.
4. A request for 500 → one approval is enough. The existing browser tests of W5 pass unchanged with one-person amounts.
5. Generated project: update from the previous release, one module migration, `npm run verify` and `npm run test:integration` → pass.
6. `deleteRequestCommand` after one approval → no rows left for the record.
7. Browser or component test: Finance has the form open with 12,000, the amount becomes 13,000 and the page refreshes → the form shows the notice, or 13,000 as a read-only value. The old amount never stands next to the new round without the notice.

### Mutations to kill

- In the fixture: `loadApprovals` left out of the list; `covers` without `amount`; the notice about another version removed.

## T5. File kind `workflows.ts` and the registration

**Branch** `feat/workflow-registry` · Depends on: T1 · Status: todo · M · D8

Versions: `gatoFormat` 28; core minor; `gato-cli` minor; `create-gato-app` patch; `workflows` minor with the new `requiresCore`.

Seams:

- `src/features/workflows/register.ts` (new): `registered<Model>(entry: WorkflowRegistration<Model>): RegisteredWorkflow`, `defineWorkflows(entries): readonly RegisteredWorkflow[]`.
- `WorkflowRegistration<Model> { workflow; labelKey: string; event: TransitionEventName; describe(record): { label: string; href: string }; where?(actor: { userId: string | null }): WhereOf<Model> }`.
- `src/features/workflows/services/registry.ts` (new): `registeredWorkflows(): Promise<readonly RegisteredWorkflow[]>`. It loads the registry lazily, as `src/features/jobs/runtime/organization-schedules-job.ts:7` does.
- `packages/gato-cli/src/generate/index.ts` (`hasWorkflows`), `generate/registry.ts` (`moduleWorkflows`, through `enabledModuleList`, with a loader per feature as in `moduleMessages`), `source/format.ts`; `gato/gato.json`; `packages/create-gato-app`; the bundle; `scripts/lib/architecture/worker-graph.ts` (`WORKER_ROOT_FILES`).

### Behaviors

1. A feature with `workflows.ts` → `src/server-registry.generated.ts` has `{ module: "invoices", value: { load: () => import("@/features/invoices/workflows") } }` in `moduleWorkflows`, and no static import of `workflows.ts`. No feature has one → `export const moduleWorkflows: never[] = [];`.
2. A second `generate` → no diff.
3. The module `invoices` is disabled in `gato.config.ts` → its workflows are not in the list, and its `workflows.ts` is never loaded.
4. The same workflow twice → throws `workflow invoices.invoice is registered twice`. A workflow whose key belongs to another feature → throws `workflow invoices.invoice is registered by requests`.
5. `workflows.ts` imports `next/navigation` → the worker architecture test names the file, also when only the dynamic import of the registry leads to it.
6. Types: an event with another payload, an unknown event, `describe` with an unknown field, and `where: () => ({ amonut: 1 })` do not compile.
7. `defineWorkflow` without a registration works as before.
8. A project of format 27 updates to 28 → `gato update` and `verify` pass.
9. `gato-cli` 0.47.1 in a project of format 28 → the existing message that asks to update `gato-cli`.
10. A definition imports `@/shared/lib/audit`, `@/features/workflows/api`, `@/shared/lib/events/emit-event` or `@/env`, and is loaded before the registry → `registeredWorkflows()` still returns `invoices.invoice`. These files load the registry, so a static import of `workflows.ts` there would read a definition that is not ready.
11. `registeredWorkflows()` waits for all loaders and keeps the order of the registry. An error in a `workflows.ts` is passed on.
12. `workflows.ts` without an export named `workflows` → `generate` and `gato update` succeed, the file is not in the registry, and this note is printed: `src/features/invoices/workflows.ts is not registered: it does not export workflows. Write: export const workflows = defineWorkflows([...]), or rename the file if it registers no workflows.` The forms `export const workflows`, `export { workflows }`, `export { x as workflows }` and `export { workflows } from "./x"` count as the export. `export *` does not count.

### Mutations to kill

- Disabled modules not filtered; the check for duplicates or owners removed.
- A static import of `workflows.ts` in the registry; the loader of a disabled module called.
- The check for the export removed; the note lost.

## T6. "Waiting for me"

**Branch** `feat/workflow-waiting-list` · Depends on: T3, T5 · Status: todo · M · D9 to D11

Versions: `workflows` minor.

Seams:

- `services/waiting-records.ts` (new, worker-safe): `waitingRecords(context: OrgContext, options: { limit: number; enteredWithin?: EnteredWindow }): Promise<{ rows: WaitingRecord[]; limited: boolean; incomplete: boolean }>`, with `WaitingRecord { workflow: string; recordId: string; status: string; since: Date; label: string; href: string; progress: { given: number; needed: number } | null }`. It returns no translated text, because T7 calls it in the worker.
- The rule of `available-transitions.ts` moves to a worker-safe function that both use.
- `services/queries/waiting-query.ts` (new): `getWaitingQuery()` with `requireModuleAccess("workflows")`.
- `src/app/[locale]/(app)/waiting/page.tsx` (new, added to the manifest), `components/waiting-list.tsx`, `module.ts` (`routePrefixes: ["/waiting"]`, `nav` stays empty).

Per workflow: leave out modules this person cannot open; take the decision transitions that `permission` allows; query the project's model by organization, their `from` statuses and `where`, oldest first, in blocks of 100.

### Behaviors

1. BIG and SMALL are submitted. HEAD sees both, FIN only BIG, ANNA nothing: "Nothing is waiting for you".
2. HEAD approves BIG → BIG leaves HEAD's list and stays in FIN's, with "1 of 2".
3. HEAD submits an own invoice → HEAD does not see it, HEAD2 does.
4. A transition without `decision` or `approvals` → its records are never in the list, also when it is possible.
5. Two workflows → one list, oldest `since` first, each row with its kind.
6. HEAD is also a member of BETA. ACME is active → no record of BETA.
7. A custom role with `invoices.decide` and `invoices.approve-finance` in `gato.config.ts` → the same list as FIN.
8. The person cannot open `invoices` → its records are missing, and `describe` is not called.
9. 60 waiting records → 50 rows and "The oldest records are shown. There may be more".
10. 700 records that `refuse` hides, then one that is allowed → at most 500 are read, and the same sentence shows. With `where` → the one record.
11. `describe` throws for one record → the row is left out, the log gets `WORKFLOW_DESCRIBE_FAILED` with workflow and record id, and the other rows show.
12. No registered workflow → the empty text, no query of a record.
13. A status written directly with Prisma → the list is right at once.
14. An archived record is not in the list. This test comes with whichever of the two plans merges second.
15. No session → redirect to the sign-in page. Service mode → the list of that organization.
16. A record or a workflow fails while the list is made (`refuse`, `needs`, `describe` or `where` throws, or a permission is not declared) → only that record or workflow is left out, the log gets one error for it, and the page says "Some records could not be loaded, so this list is not complete.", also when no row is left. A database error still shows the error page.

### Mutations to kill

- `organizationId` or `where` removed; module access not checked.
- `decision` ignored; the person's own approval ignored; the limit of 500 removed; order reversed.

## T7. Digest with reminders

**Branch** `feat/workflow-waiting-mail` · Depends on: T6 · Status: todo · L · D12, D14, D16

Versions: `workflows` minor.

Seams:

- `jobs.ts` (new): job `workflows.waiting-digest` (scope `organization`), schedule `workflows.waiting-digest-daily`: `0 8 * * 1-5`, timezone `organization`, `enabledByDefault: false`. Handlers load lazily, as in `src/features/webhooks/jobs.ts:12`.
- `services/jobs/send-waiting-digests.ts`, `services/digest-window.ts` (pure): `reminderWindow(days, lastSentAt, now, timezone): { from: Date | null; before: Date }`, with `calendarDayInTimeZone` and `startOfDayInTimeZone`.
- `emails/waiting-digest.tsx`, `contracts/waiting-digest.schemas.ts`.
- `services/commands/set-waiting-mail-command.ts`: command `workflows.set-waiting-mail`, input `{ enabled: boolean }`, access `module`, event `workflows.waiting-mail-changed` with the payload `{ enabled }`. The input is strict: an unknown field is refused. The person comes from the context, never from the input. An impersonated session may change it, as with `account.update-name`; the event says who did it. A superadmin without a membership gets `workflows.mail-setting-members-only`.
- `components/waiting-mail-switch.tsx`: `WaitingMailSwitch({ enabled })` on `/waiting`. It is shown only when a job runtime is installed, the schedule is on in the project, and the person is a member.
- `src/features/workflows/__tests__/registered-deadlines.project.test.ts`: the shipped check of D16. The name must end with `.project.test.ts`: other shipped tests run without the config and the modules of the project, so they would always pass. The rule is in `testing.ts`: `silentDeadlines({ workflows, config, hasJobRuntime }): string[]`, with lines such as `invoices.invoice: workflows.waiting-digest-daily`. An entry without `enabled` counts as missing, because the schedule stays off.

For each member: skip suspended accounts (`activeUserWhere`) and people who turned it off; build a context with the member's role and the global role `user`; ask `waitingRecords` for the period. In one transaction: move `last_sent_at` with a condition on the old value, then `sendEmail` with `tx`.

The period: `EnteredWindow { lastSentAt; until; now; timezone }`. A record is new when `lastSentAt < since <= until`, and `until` is 60 seconds before the run. `last_sent_at` moves to `until`, not to the time of the run. A status change that is saved while the job reads is then found by the next run. The previous run was 60 seconds after `last_sent_at`: the reminder window uses that time, otherwise a run just after midnight sends the same reminder twice.

### Behaviors

1. BIG is submitted on Monday at 10:00. The run on Tuesday at 8:00 → one mail to HEAD, HEAD2, FIN and OLA. Subject "1 record is waiting for you". None to ANNA.
2. The run on Wednesday, nothing new → no mail.
3. `remindAfterDays: 3`, submitted on Monday 1 March 2027 → a mail again on Thursday 4 March. None on Friday.
4. The worker was down from Tuesday to Thursday; the run on Friday → one mail for the whole period.
5. The same job twice, or two workers at once → one mail per person.
6. Queueing the mail fails for HEAD → HEAD's `last_sent_at` stays, FIN still gets the mail, the job ends as failed, and the retry sends only to HEAD.
7. 12 new records → 10 links and "and 2 more"; the subject says 12.
8. HEAD is suspended → no mail. The suspension ended yesterday → a mail.
9. HEAD turned it off → no mail; the page still shows the records.
10. A new member with the role of FIN, with records that have waited for 5 days → a mail with all of them.
11. A global admin who is `member` in ACME without extra permissions → no mail. A superadmin without a membership → no mail.
12. The project sets the cron to `0 * * * *` → at most one mail per hour, and only with something new.
13. `remindAfterDays` changes from 3 to 5 → records of 4 days get no reminder today, and one tomorrow.
14. ACME in `America/New_York`: submitted on 1 March at 23:30 local time → the reminder is due on 4 March local time. The week of the clock change → the same rule.
15. No record of BETA is in a mail of ACME.
16. `set-waiting-mail` with `{ enabled: false }` → one row for this person and organization. Input with a `userId` of somebody else → that person's setting stays.
17. A workflow with `remindAfterDays` in a project without `jobs`, or without an entry for the schedule → the shipped test fails and names the workflow and the schedule. `enabled: false` → it passes.
18. A digest with 10 items in `pl` and `en` renders without a missing key. The mail has the label, the kind, the days and links, but no reason and no amount.
19. A record that started to wait 30 seconds before the run → not in this mail, but in the next one. Exactly 60 seconds → only in this one.
20. More than 500 new records → the subject and the text give no number, and the mail says "There may be more".
21. The mail is turned on after a pause → `last_sent_at` is that moment, so the records of the pause are not new. Turned on while it is on → the date stays.
22. A label with HTML or a new line → it is escaped, and the subject stays as it is.
23. The schedule is off, or there are no jobs → no switch. The command fails → the switch goes back.
24. Some records could not be read (`incomplete`) and others wait → the mail lists the others and says "Some records could not be loaded. Open the list to check."; `last_sent_at` moves as usual. Nothing readable is left → no mail, and the date stays.
25. Every digest starts with "These records are waiting for your decision:" before the list and ends, under the button, with "You can turn this e-mail off at the top of the list."
26. The button of every mail (`EmailButton`) has `box-sizing: border-box`, so its padding does not make it wider than the mail.
27. The project closes the module `workflows` to a role → a member with this role gets no mail, and the date stays.
28. A label longer than 200 characters → the mail shows at most 200, the last one is "…", and an emoji is never cut in half. The page shows the whole label. Ten labels of 2,500 two-byte characters → the mail is sent.
29. A mail is refused → the log entry `WORKFLOW_DIGEST_FAILED` also has the code of the result, such as `mail.invalid-recipient`, but no address and no label.
30. 500 records were read and none is left for the person → no mail, the date stays, and one warning `WORKFLOW_DIGEST_LIMIT_REACHED` with the organization id and the user id. No warning when a mail goes out.

### Mutations to kill

- The condition on the old `last_sent_at` removed; `sendEmail` without `tx`; `last_sent_at` moved without a mail.
- Suspended people not skipped; the global role taken from the user.
- `<` and `<=` swapped at both ends of the period; the server's timezone used.
- The 60 seconds removed; `last_sent_at` moved to the time of the run.
- The line about missing records removed, or shown in every mail; a mail sent, or `last_sent_at` moved, when no record could be read.
- The check of the module `workflows` removed; the label not cut, or cut through a surrogate pair; the code of the result missing in the log; the warning about the limit removed, or logged with every limited mail.

## T8. Automatic transition

**Branch** `feat/workflow-expiry` · Depends on: T5, and T2 merged · Status: todo · M · D13 to D16

Versions: `workflows` minor. `jobs.ts` is also edited by T7: whoever comes second adds to it.

Seams:

- Job `workflows.expire` (scope `organization`); schedule `workflows.expire-overdue`: `20 */6 * * *`, timezone `organization`, `enabledByDefault: false`.
- `services/overdue-before.ts` (pure): `overdueBefore(days, now, timezone): Date`, the start of the local day `today - days`. Records with `since` before it are overdue.
- `services/jobs/expire-overdue.ts`: `expireOverdue(payload, ctx): Promise<{ expired: number; refused: number }>`. Pages by `id`, 100 at a time, not by `since`: the database has microseconds and the code milliseconds, so paging by time could read a row twice.
- `commit-transition.ts` and `status-model.ts`: an internal condition `since < overdueBefore` in the update.
- `testing.ts`: `silentDeadlines` also checks `afterDays`, with lines such as `invoices.invoice: workflows.expire-overdue`. Each kind of deadline counts only its own schedule.
- Log: `WORKFLOW_EXPIRE_FAILED` (error, one per failed record: workflow, organization id, record id, name of the error) and `WORKFLOW_EXPIRE_REFUSED` (info, one per workflow with the number in `refused` and the distinct error codes, sorted, in `codes`; none for zero). No text of the record, also not in the error of the job.

### Behaviors

1. `afterDays: 30`, submitted on 1 March 2027 at any hour. The run on 31 March at 18:20 → nothing. On 1 April at 00:20 → `expired`, source `system`, one event `invoices.invoice-transitioned`, audit with the channel `SYSTEM`.
2. The job twice at once → one history row, one event, both jobs complete.
3. Withdrawn and submitted again after the search but before the update → the invoice stays `submitted`.
4. The worker was down for a week → the next run expires all overdue records.
5. 250 overdue records, of which `refuse` refuses the first 120 → 130 expire. The job completes; the log has the number of refused ones.
6. A database error for one record → the others are done, the job ends as failed and is tried again.
7. `afterDays` changes from 30 to 14 → an invoice submitted on 1 March expires on 16 March, or in the next run when that day has passed. The transition is removed from the code → nothing happens.
8. 1 March at 23:30 in `America/New_York` → counted from 1 March local time, although it is 2 March in UTC. The clock change on 14 March 2027 → no shift.
9. BETA has overdue records; the job of ACME runs → they stay.
10. The module of the workflow is disabled → its records stay.
11. The worker stops during a run → the loop ends after the current record, and the next run goes on.
12. A person calls the command with `expire` → `invoices.only-automatic`.
13. `EXPLAIN` on 200,000 rows with the index → no sequential scan. The result goes into the PR, not into a test.
14. `afterDays` without `jobs` or without a schedule entry → the shipped test of T7 fails. If T8 comes first, it brings the test. The schedule of the digest is not enough, and the other way round.
15. Two automatic transitions from one status are both overdue → the one with fewer days wins. Equal days → the first one in the definition. This is decided for each status.
16. A record that was refused or failed is not read again in the same run, also not for another transition. The next record goes on.
17. A record that was changed, deleted or archived after the search → it stays as it is. It is not an error, and it counts neither as expired nor as refused.
18. A record goes one step in a run: a status that it enters automatically starts its own full period.
19. `since` is empty (old data) → the record never expires.
20. An archived record is not touched. After a restore the next run expires it when it is overdue, unless the restore called `restartWaiting`.
21. The record has 1 of 2 approvals → it expires as usual. The approval stays in the history, and the history can be read.
22. `where` is asked with `userId: null`. Its conditions are added to those of the job and never replace them.
23. An expired record is not on `/waiting` and not in the next digest.
24. The event cannot be saved → the status, the history and the audit do not change either.
25. `where` of a workflow throws, or its records cannot be read → one `WORKFLOW_EXPIRE_FAILED` with the workflow and without a record id. The other workflows are done, and the job ends as failed.
26. `onTransition` throws a `DomainError` → the same as a refusal by `refuse`: the record stays, it counts as refused, and nothing of that transition is saved.
27. A person started the job by hand → the history, the audit and the event still name no person.
28. A record stops matching `where` after the search → it stays, as in 17. With two workflows on one status field, the wrong one does not move it.

### Mutations to kill

- The `since` condition in the update removed; `organizationId` or `where` removed from the search.
- A refused record ends the loop; an error that is not a `DomainError` is swallowed.
- `today - days` changed by one day.
- The event sent outside the transaction; the wrong event for a workflow; the schedule of the digest accepted for `afterDays`.
- The order by days removed; a failed record that does not fail the job; the stop signal ignored.

## T9. `npx gato new workflow`

**Branch** `feat/gato-new-workflow` · Depends on: T5 · Status: todo · L · D17, D18

Versions: `gato-cli` minor, core patch (bundle and skill), `create-gato-app` only if its release needs the new `gato-cli`.

Seams, in `packages/gato-cli/src/scaffold/`:

- `kinds/workflow.ts`: usage `workflow <feature> <name> [--model <Name>]`; `kinds/index.ts`, `types.ts`.
- `templates/workflow.ts`: definition, command, registration, test.
- `workflows-file.ts`: adds an entry to an existing `workflows.ts`, in the way of `mcp-tools-file.ts`.
- `module-file.ts`: `addPermissions`, `addRequirement`. `templates/events.ts`: an entry with `statusTransitionEvent`. `state-edit.ts`: `requires` in the manifest.
- `prisma-models.ts`: `addStatusFields(source, model)`: `status`, `statusSince` and the index.
- `paths.ts`: a plan can mark one file as `wiringTest`. Only this kind sets it, and only for `src/features/<feature>/__tests__/<name>-workflow.test.ts`.
- `docs/adrs/105-…`: the exception. `AGENTS.md`: `workflow` in the list of kinds in the existing row, no new row, no Prettier.

### Behaviors

1. `new workflow invoices invoice` with the model `Invoice` without a status → creates `invoice-workflow.ts`, `services/commands/transition-invoice-command.ts`, `workflows.ts`, `events.ts` and `__tests__/invoice-workflow.test.ts`; edits `module.ts`, `extension-points.json`, `i18n/<locale>.json` for each project language, `prisma/schema/invoices.prisma` and `.gato/state.json`.
2. Names: key `invoices.invoice`, command `invoices.transition-invoice`, event `invoices.invoice-transitioned`, permissions `invoices.submit-invoice` (owner, admin, member) and `invoices.decide-invoice` (owner, admin).
3. Then migration, `npm run verify` and `npm run build` → pass without an edit by hand.
4. Project languages `de` and `en` → both files have all keys, `de` with the English text, and the report lists `de` under "to translate".
5. The generated test: a removed text → it fails and names the key.
6. `workflows` is not installed → `Module workflows is not installed; run: npx gato add workflows`. Nothing written.
7. Two models without `--model` → the existing message of `bindModel`. The model has no `organizationId` → refused.
8. The model already has `status String` without a default, or as an enum → refused, with the text that names what the definition needs. With `status String @default("draft")` → only `statusSince` and the index are added.
9. A second workflow in the feature → an entry in `workflows.ts` and in `events.ts`; the first one is unchanged.
10. `workflows.ts`, `module.ts` or `events.ts` in a form the command cannot read → refused, with the lines to add. Nothing written.
11. The definition file exists → refused. `--dry-run` → the same report, nothing written. `--json` → the same facts.
12. The report prints: the migration, `startWorkflow` in the create command, `deleteStatusHistory` in the delete command, `refuse` for one's own record, the link for `nav`, and the tests to write.
13. Any other kind that plans a file in `__tests__/` → still `Refusing to write a test file`.
14. `scripts/gato/ci/scaffold-smoke.sh` runs feature, model, command and workflow in a created project → green.

### Mutations to kill

- The exception in `paths.ts` valid for other kinds or paths; a language left out; `requires` missing in one of the two places; writing after a refusal.

## T10. Generated project, documentation, release

**Branch** `test/workflow-deadlines-fixture` · Depends on: T4, T7, T8, T9 · Status: todo · M

Versions: as in the table below.

Work:

- Fixture `requests-module`: `workflows.ts`, `decision` on a new `reject`, `remindAfterDays`, an `expire` transition, both schedules in the test app. The parts with jobs run only in the combination `all`.
- Skills `gato-new-module` (start with `npx gato new workflow`) and `gato-code-review` (a decision without a mark; a deadline without an index on `since`).
- ADR (next free number): "Workflows are registered per feature for the waiting list, the digest and the deadlines". It says which part of D2 of the first plan it changes.
- [`2026-12-16-business-records.md`](../specs/2026-12-16-business-records.md): the non-goal about timers points here.
- Repository `gatojs-docs`, page `modules/workflows`: approvals (never while impersonating), `covers` with the author field and why, and `restartWaiting` (it checks no permission, only the organization: the command that calls it must check the permission first), the order in a command that edits a record (read the status, call `restartWaiting` with it as `from`, which locks the row, then edit in the same transaction; `workflows.status-changed` must reach the caller, so that the edit rolls back), the rule that `since` must not be an `@updatedAt` field under any name (TypeScript refuses only the name `updatedAt`, and every edit would restart the waiting), `approvalProgress` shows the first transition with `approvals` in the order of the definition, `onChanged` also runs after an approval that is not the last, so a list that removes the row there checks `from !== to` first, "Waiting for me", mail, deadlines, what works without `jobs`, the SQL for `statusSince`, the generator as the first step of the example. "Known limits": "One status at a time" loses the sentence about two approvers, "No timers" and "No import of an old history" go away, "Not enough approvers", "New waiting for another reason" and the four limits of the approval engine below ("Known limits after this plan": order of locks, `since` column, isolation level, deleted record) come in.
- The same page: fields on a transition (the table of field kinds, a project form, what is kept and who reads it, fields together with approvals, callers without a screen), `check` next to `refuse`, and imported history. The part "throw in `onTransition` when the rule needs other tables" now shows `check`.
- `gato-code-review`: `keep` with free text needs a reason; `check` only reads.
- Screenshots of `/waiting`, the menu, a dialog with fields and the history with the `gato-ui-screenshots` skill, in English.

### Behaviors

1. Browser: Finance opens `/waiting`, follows the link, approves, returns → the record is gone.
2. Browser: Finance turns the mail off, reloads → it stays off.
3. Generated project, combination `all`: submit, run the digest job with the memory runtime → one mail in the test transport for each approver.
4. Generated project, combination `workflows+numbering`, without `jobs` → verify passes, `/waiting` works, no switch.
5. Update of a project from the release before phase 1 → one module migration, no change in the menu, no mail, all tests pass.
6. Removing the module → the table and the columns are gone, and the project builds after its own code is removed.

### Mutations to kill

- In the fixture: `reject` without `decision`; the registration without the event.

**Done when** a person who did not work on this builds the invoice example from the documentation page alone. Write down where they stopped.

## T11. Engine: fields, `check` and imported history

**Branch** `feat/workflow-transition-input` · Depends on: T2 · Status: todo · L · D21 to D25

Versions: `workflows` minor.

If the PR gets too large, `importStatusHistory` (behaviors 23 to 32) is a clean second PR of the same task.

Behaviors 1 to 22 and T12 are released together. A merge to `main` releases by itself, and without T12 the menu runs a transition with `input` without asking for its fields: required ones are refused, and with only optional ones the status changes although nobody was asked.

Seams:

- `src/features/workflows/define-workflow.ts`, all optional:
  - `WorkflowTransition.input?: TransitionInputDefinition<Schema>`: `{ schema; fields; keep? }` or `{ schema; form: "custom"; labels?; keep? }`. `labels` names the kept fields of a custom form for the history. `fields` has exactly the keys of the schema, `keep` only such keys, `options` exactly the values of the enum.
  - `check?(tx, { record, input, organizationId, userId }): Promise<string | null>`.
  - `onTransition` gets a fourth parameter `input`. Without `input` in the definition it is `undefined`.
- `defineWorkflow` infers one schema per transition, in the way `defineJobs` infers one payload per job (`src/shared/lib/jobs/define-jobs.ts:91-117`).
- `contracts/transition.schemas.ts`: `values: z.record(z.string().max(64), z.unknown()).optional()`, at most 10,000 characters as JSON (`workflows.input-too-large`). The event schema does not change.
- `services/transition-values.ts` (new): `parsedValues(transition, module, values)` and `keptValues(transition, parsed)`.
- `services/transition-fields.ts` (new, pure): `transitionFields(input): readonly TransitionField[]`, from `z.toJSONSchema(schema, { io: "input" })`. Definition checks and T12 use it.
- `services/apply-transition.ts`, `services/status-history.ts` (`keptValues`), `testing.ts` (`missingWorkflowMessages` also reads field and option labels).
- `import.ts` (new entry), `services/import-status-history.ts` (new): `importStatusHistory(tx, workflow, ctx: OrganizationJobContext, recordId, changes: readonly ImportedChange[]): Promise<void>`, `ImportedChange { from: string | null; to: string; transition?: string; reason?: string; at: Date; author: string | null }`.
- `src/features/workflows/__tests__/history-import-callers.test.ts` (new, shipped): who may import `@/features/workflows/import`.

The order in the engine: permission and impersonation, reason, `from`, **values**, update, `refuse`, **`check`**, history row, `onTransition`. With `approvals`: `check` runs after `refuse` and the comparison of the round, and again on the locked row of the last approval.

The first hour is a throwaway check of the types. If TypeScript cannot infer the schema of each transition next to the other generic parameters, the fallback is a helper around one transition, `withInput(schema, (typed) => ({ … }))`. The behaviors stay the same.

### Behaviors: fields

The transition is `mark-paid` of the spec. PAY is a member with `invoices.mark-paid`; the invoice is `approved`.

1. `values: { paidOn: "2027-03-05", method: "transfer", note: " ok " }` → `paid`. `onTransition` gets `{ paidOn: "2027-03-05", method: "transfer", note: "ok" }`. `kept_values` is `{ "paidOn": "2027-03-05", "method": "transfer" }`.
2. No `values`, `{}`, `paidOn: "05.03.2027"` or `method: "cash"` → `workflows.input-invalid`. The status, the history and the invoice are unchanged, and there is no update query.
3. A rule `.refine(…, "invoices.date-in-future")` fails → code `invoices.date-in-future`. A rule with the message `Too late` or `other.code` → `workflows.input-invalid`.
4. `{ paidOn, method, organizationId: "<BETA>", extra: 1 }` → the hooks get only `paidOn` and `method`; nothing else is stored.
5. `values` of 10,001 characters as JSON → `workflows.input-too-large`. Kept values of 4,001 characters → the same, nothing saved.
6. `values` sent to `submit`, which has no `input` → the change works, `kept_values` is empty, the hook's fourth argument is `undefined`.
7. A person without `invoices.mark-paid` sends wrong values → `core.denied`, not `workflows.input-invalid`.
8. `onTransition` throws → no status, no history row, no kept values.
9. The event, the webhook delivery, the audit row and the log lines of behavior 1 contain none of `2027-03-05`, `transfer` and `ok`.
10. `runSystemTransition` with the values of 1 → `paid`, source `system`. Without values → `workflows.input-invalid`.
11. `applyTransition` for three invoices with the same values, the second one already `paid`, each in its own transaction → two are changed, the second gets `workflows.status-changed`.
12. Definition errors, each starting with `workflow invoices.invoice: `: `mark-paid cannot have input and approvals`; `expire is automatic and cannot have input`; `mark-paid cannot show field lines; use form: "custom"` (a `z.array`); `mark-paid cannot keep apiToken: the name looks like a secret; rename the field`, also for a name inside a kept object or list, with its path (`payment.apiToken`).
13. Types: a missing or unknown key in `fields`, an unknown key in `keep`, a missing option and `input.paidOnn` in `onTransition` do not compile. A definition without `input` has the same type as before, and all existing type tests pass unchanged.
14. `missingWorkflowMessages` without the text `method-card` → `["method-card"]`.

### Behaviors: `check`

15. `check` returns `"invoices.open-credit-note"` → this code; the status is `approved`, no history row, `onTransition` not called.
16. `check` returns `null` → the change works. It is called once, after `refuse`, before the history row.
17. `refuse` returns a code → `check` is not called.
18. `check` returns `undefined`, `true` or `""` → throws `workflow invoices.invoice: check of mark-paid must return an error code or null`; nothing is saved.
19. `check` gets the status `approved` and the `updatedAt` from before the change; `input` is the cleaned values; `userId` is the person, and `null` in a job.
20. `check` on `approve` of BIG refuses HEAD → no row. It passes for HEAD and then fails for FIN → the status stays `submitted`, HEAD's row stays, FIN has none.
21. `availableTransitions` → never calls `check`, and makes no more queries than today.
22. `refuse` keeps its signature. A workflow without `check` runs the same queries as before.

### Behaviors: imported history

The job runs for ACME and was started by OLA.

23. Changes `null → draft` (2020-01-02, "J. Smith"), `draft → submitted` (2020-01-03, `null`), `submitted → approved` (2020-01-05, "A. Jones") for an approved invoice → 3 rows with these dates, `source` `import`, `imported_author` `J. Smith`, empty, `A. Jones`, and OLA as `actor_user_id`. No event, mail, audit row or call of a hook.
24. The same call again → `workflows.history-exists`, still 3 rows. Two calls at the same moment → 3 rows.
25. A record with a native history → `workflows.history-exists`.
26. Outside a job, also with a made-up context → throws `importStatusHistory works only inside a job`.
27. An invoice of BETA → `workflows.record-not-found`, no row.
28. A date in the future, a date before the previous one, a gap (`draft → submitted`, then `approved → paid`), a first change with `from`, `from` equal to `to`, an unknown status, or a last status that is not the record's → `workflows.import-invalid`, no row. A `retired` status is accepted.
29. Three changes with the date 2020-01-02 without a time → stored as `00:00:00.000`, `.001` and `.002`, shown in the given order.
30. An author of 201 characters or a reason of 1,001 → `workflows.import-invalid`.
31. `transitionInputSchema` drops `source`, `createdAt`, `at`, `author` and `importedAuthor`. A command that gets them writes a row with `source` `user`, the current time and an empty `imported_author`.
32. A `"use server"` file, a route or a page that imports `@/features/workflows/import` → the shipped test names the file. A file in `services/jobs/` → allowed.

The codes `workflows.history-exists` and `workflows.import-invalid` are for the report of an import. Their texts come in this task: "The record already has a history" / "Rekord ma już historię" and "The imported history is not valid" / "Importowana historia jest nieprawidłowa".

### Mutations to kill

- Values passed to the hooks before the schema; the schema skipped in a job; the size limits removed.
- All values kept instead of those in `keep`; values added to the event or the audit row.
- `check` not awaited, called before `refuse`, called after the history row, or its unknown result accepted.
- `check` skipped for an approval that is not the last, or for the last one.
- The job guard, the check for existing history or its lock removed; `organizationId` removed from that check.
- `source` taken from the changes; the author written as an account.

## T12. Screens: fields, kept values, imported rows

**Branch** `feat/workflow-transition-input`, together with T11 · Depends on: T3, T11 · Status: done except behavior 13 (imported rows), which comes with `importStatusHistory` · M · D21, D22, D25

Versions: `workflows` patch.

Seams:

- `contracts/status-view.types.ts`: `TransitionView.fields?: readonly TransitionFieldView[]` with `{ name; label; kind: "text" | "multiline" | "number" | "date" | "choice" | "checkbox"; required; minLength?; maxLength?; min?; max?; options? }`, and `customForm?: true`. `StatusHistoryRow.values?: readonly { label: string; text: string }[]`, `imported?: { author: string | null }`. `StatusHistoryActor` does not change, so a project that handles all its kinds still compiles.
- `services/available-transitions.ts`, `services/queries/status-history-query.ts`.
- `components/transition-reason-dialog.tsx`, `components/transition-fields.tsx` (new), `components/transition-actions.tsx`: `forms?: Record<string, ComponentType<TransitionFormProps>>`, `TransitionFormProps { values: Readonly<Record<string, unknown>>; onChange(values: Record<string, unknown>): void; disabled: boolean }`. `components/status-history.tsx`.

### Behaviors

1. PAY chooses "Mark as paid" → a dialog with a date, a choice and a text area, in the order of `fields`. Each has its label; the first two are marked as required.
2. Confirm with nothing entered → "This field is required" at both fields, focus on the first one, the command is not called.
3. A note of 501 characters → "Check this value". An empty note → the key `note` is not sent. An empty number is not sent as `0`.
4. Confirm with valid values → the command gets `values: { paidOn: "2027-03-05", method: "transfer" }`.
5. The server answers `invoices.open-credit-note` or `workflows.input-invalid` → a toast with the text, the dialog stays open with the values. `workflows.status-changed` → it closes, as today.
6. A transition with fields and `reason: "required"` → one dialog with both.
7. A checkbox that is not touched → `false` is sent.
8. `forms={{ "mark-paid": PaymentFields }}` → the component is in the dialog, and what it gives to `onChange` is sent. While saving, `disabled` is `true`.
9. `form: "custom"` without an entry in `forms` → development and tests: throws `TransitionActions needs a form for mark-paid`. Production: the action is not shown.
10. A transition without `input` → the same `TransitionView` object, dialog and HTML as today; without a reason and `destructive` there is no dialog.
11. The history of the paid invoice → "Payment date: Mar 5, 2027" and "Method: Transfer" under the row. The date does not shift in `America/New_York`. The note is not in the HTML.
12. `true` → "Yes"; a field that was removed from the definition → its raw name and value; `<b>x</b>` is shown as text.
13. An imported row → "J. Smith", the badge "Imported" and the original date. Without an author → "Unknown author". The name of OLA, who ran the import, is not shown.
14. Service mode without a confirmation → the confirmation dialog comes after the fields, and the values are sent once.
15. A screen reader gets the error of a field with the field; the dialog works with the keyboard and at 360 px.
16. Browser: the fixture has `mark-paid` with a condition; PAY enters both values, is refused, removes the reason for the refusal, confirms again → "Paid", with the values in the history.

### Mutations to kill

- Values cleared after a refusal; empty text sent as `""`; the local check skipped.
- Kept values shown without the check of the organization; the date formatted in the timezone of the server.
- The person who ran the import shown as the author.

### Decisions made in T12

- **Texts on the server.** Labels, options and kept values are translated and formatted in the queries. The browser never gets the schema, and a page never gets the raw `kept_values`.
- **One dialog.** The fields come first, the reason after them. Both are checked at once, and the focus goes to the first wrong field.
- **A date in the history is a day, not a moment.** It is formatted in UTC ("Mar 5, 2027") and does not follow the timezone of the organization.
- **A half-typed date** shows "Check this value", also in an optional field. The browser gives an empty text for it, so without `validity.badInput` it would be dropped without a word.
- **A number is a text input.** The decimal separator of the page language always works. The other one works too, because the keyboard of a phone follows its region, but not before exactly three digits: `1,234` in English could mean thousands and is refused instead of guessed. Text that is not a number has its own message with an example. A number too large to be exact is refused too.
- **A checkbox** is never marked as required, and an untouched one sends `false`: no is an answer.
- **No unseen values.** `default`, `prefault` and `catch` together with `fields` are a definition error, because the dialog does not show them.
- **The dialog is hard to lose.** The second click of a double click does not confirm, and a click outside does not close. "Go back", the X and Escape do.
- **While saving**, the fields and the reason are read-only, not disabled, so the focus stays.
- **A year before 1000** is a typing mistake and is refused in the dialog.
- **Text is trimmed**, and an empty optional field sends no key.
- **A forgotten custom form** throws in development and hides the action in production, so the other actions of the page keep working.
- **Order in the history:** the order of the definition, then the fields that it no longer has, with their raw names.


## T13. Trial: a short `AGENTS.md` inside the module

**Branch** `docs/workflows-agents-file` · Depends on: T11, so that the functions the file names no longer change · Status: todo · S

**Why.** An agent that works on a record with a workflow can make mistakes that the code does not show: it writes the status with a plain update, or forgets `startWorkflow`. `EXTENSION_POINTS.md` lists what a module has, not what to avoid, and the main `AGENTS.md` has no room left. A file for each module costs time to keep true, and an outdated one is worse than none. So we try one module and measure before we decide about the others.

**What.**

- `src/features/workflows/AGENTS.md`, at most 40 lines: what the module is for, what not to do, which file to open first, and a link to https://docs.gatojs.com. No lists that `EXTENSION_POINTS.md` already has.
- `src/features/workflows/CLAUDE.md` with one line, `@AGENTS.md`, because Claude Code reads that name.
- Both belong to the module, so `gato add` and `gato update` bring them to a project.

**Rules the file must have.**

- A status changes only through a transition. A plain update leaves no history and skips approvals.
- The create command calls `startWorkflow`, the delete command calls `deleteStatusHistory`.
- Two workflows on one status field each need a `where`.
- A workflow is registered in `workflows.ts`, otherwise it is missing on "Waiting for me", in the digest and in the automatic transition.

### Behaviors

1. The file has 41 lines → the test fails and names the limit.
2. The file names a path that does not exist, or a function that the module does not export → the test fails and names it.
3. `gato add workflows` in a project → both files are there. `gato update` → an unchanged file is updated.

### The measurement

1. Take three tasks in a generated project, written before the file exists: add a status to a workflow, create records from an import, delete a record that has a history.
2. Run each task three times with the file and three times without it, each time with a fresh agent and the same prompt and model.
3. Count broken rules from the list above, failed tests at the first `npm run verify`, and tokens used. Someone who does not know which runs had the file does the counting.
4. Write the numbers under this task. 18 runs show a large difference, not a small one.

**Decision.** Clearly fewer broken rules with the file → propose the same for `webhooks`, `jobs`, `uploads` and `mcp`, each as its own task. No clear difference → remove the file and write the reason here. The owner decides.

## Versions

| Release after | Bumped | Stays |
| --- | --- | --- |
| T4 | `workflows` minor | core, `gatoFormat` 27, `gato-cli` |
| T11, T12 | `workflows` minor | core, `gatoFormat` 27, `gato-cli` |
| T5, T6 | `gatoFormat` 28, core minor, `gato-cli` minor, `create-gato-app` patch, `workflows` minor | |
| T7, T8 | `workflows` minor | `gatoFormat` 28 |
| T9, T10 | `gato-cli` minor, core patch | `gatoFormat` 28 |

## Risks

- **Two last approvals.** The worst bug here is silent: both people approve and nothing happens. Behavior 11 of T2 needs real parallel connections to Postgres, not mocks.
- **Nobody can approve.** `needs` can name a permission that nobody holds, or two people where there is one. The record then waits for ever. The documentation says it, and a rejection or withdrawal always works. A warning on submit can come later.
- **Old records expire on the first day.** A project that fills `statusSince` from the history and turns expiry on moves all old records at once. The documentation says to look at the number first, or to leave out the SQL.
- **A forgotten field in `covers`.** Then somebody can change it after an approval. The type forces the list to exist, not to be complete. The code review skill asks about it.
- **`describe` puts names into mail.** The documentation says to use a number, not private data.
- **Large organizations.** The digest asks once per member and workflow. For 500 members and 5 workflows this is up to 2,500 indexed queries once a day. If that hurts, group people with the same role when `where` is not used.
- **The unique index on a large history** blocks writes while it is built (D19).
- **Format 28** needs `gato-cli`, `create-gato-app` and the core to be released together (ADR-119). It is the only step that touches all three.
- **Unproven:** the counts, the lock and the generated types come from reading the code. T1 starts with a short throwaway check that `since`, `covers` and `where` can be typed from the Prisma types without slowing down the type check.
- **Personal data in the history.** `keep` is a decision of the project, and everyone with access to the feature reads it. The default keeps nothing, and the review skill asks about free text.
- **Types get heavy.** A schema per transition is a fifth generic parameter of `defineWorkflow`. T11 measures the type check before and after, and has a fallback.
- **An import can still tell a wrong story.** The function checks the form of the history, not the truth. The badge "Imported" says where it comes from, and the person who ran it is stored.

## Known limits after this plan

- One transition cannot have both `input` and `approvals`.
- The menu and "Waiting for me" do not know the result of `check`.
- The dialog knows only what is required, the lengths, and an inclusive `min` and `max` of a number. A whole number, `positive()` and other exclusive limits, a pattern, a checkbox that must be checked and the limits of a date are checked on the server and come back as a toast that does not name the field. The engine could describe whole numbers and date limits later.
- A schema with `fields` cannot have a default: use `form: "custom"`, which can show it. A default written as a `transform` or a `preprocess` is not recognized.
- A long fraction is rounded: `900719925474099.99` is sent as `900719925474100`. An amount of money is text with a pattern, not a number.
- A date from a `form: "custom"` is shown in the history as it was saved, and a list or an object as JSON, because the definition has no kind for them.
- **Order of locks.** A project that approves and edits the same record in its own transaction must approve first and edit the row after it (`restartWaiting` is an edit too). In the other order this transaction and another approval can wait for each other. Postgres then stops one of them, and that person gets a general failure and must try again.
- **The `since` column** needs `@db.Timestamptz` with its full precision (microseconds). A column with less precision, such as `@db.Timestamptz(0)`, rounds the date.
- **Isolation level.** The engine expects the default of Postgres, READ COMMITTED. Under REPEATABLE READ the second of two approvals does not see the first one, so a record can stay waiting with all places filled.
- **Import next to a transition.** `importStatusHistory` takes the lock `workflow:<key>:<recordId>` before it looks for a history, so two imports of one record and an import and an approval wait for each other. An ordinary transition takes no lock, as before. An import and an ordinary transition of one record can therefore interleave: the import is refused with `workflows.history-exists` when the transition committed first, otherwise its rows keep their old dates and come before the transition's row, so the history stays coherent. The import does not lock or write the record's row, and a dry run of an import takes no lock.
- **Deleted record.** If a record and its history are deleted while a first approval is still open, the history row of that approval can remain.
- An approval is given for ever in its round: a person cannot take back only their own.
- A record that starts to wait for a person because somebody else left or lost a role is mailed with the reminder, not at once.
- A project that writes `status` with Prisma skips `since`, so its approvals and deadlines are wrong. This is the old rule "change the status only through the module".
- The mail uses the default language of the project.
- With two automatic transitions from one status, the one with fewer days always wins, also when it refuses, so the longer one never happens from that status.
- A transition with `afterDays`, `permission: null` and no `refuse` can also be started by every member at any time.
- When `where` filters on a related record, an edit of that related record that is saved while the job waits for the row lock is not seen, so the record still moves.
- Lowering `remindAfterDays` skips the reminders whose day has already passed. These records stay on the page.
- A person who is removed or suspended while the job runs can still get that mail.
- With more than 10 records, the mail shows the oldest first, so a new record can be only in the number of the others.

## Questions for the owner

All eight questions of the [spec](../specs/2026-12-27-workflow-approvals.md#open-questions) are answered with the recommendation. Nothing is open.
