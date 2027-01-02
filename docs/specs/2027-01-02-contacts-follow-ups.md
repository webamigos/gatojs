# Follow-ups in contacts: spec

Date: 2027-01-02 · Status: accepted by the owner on 2027-01-02

Adds to [contacts](2027-01-01-contacts.md), where "tasks and reminders" was a non-goal. The owner decided on 2027-01-01 that follow-ups are part of 1.0. This document says what exactly they are.

## Goals

1. A salesperson writes down when to come back to a customer, why, and who does it.
2. One list says whom to contact today and what is overdue, grouped by the reason.
3. Finishing a follow-up leaves a trace in the history of contact, in one step.
4. Each company has its own reasons, without a change in code.

## Non-goals

- General tasks, subtasks, priorities, a calendar, repeating follow-ups.
- A funnel, sales opportunities, scorecards. They come after 1.0.
- Mail and push reminders (D5).
- Follow-ups made by the app itself, such as "three days after a quote was sent". The commands are ready for it; no module calls them in 1.0.

## Current state

| Claim                                                                                              | Status   | Evidence or correction                                                                       |
| -------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------- |
| A company has an owner, who must be a member of the organization                                   | verified | `src/features/contacts/services/company-owner.ts`                                            |
| The list of people to choose from exists                                                           | verified | `src/features/contacts/services/queries/list-owners-query.ts`                                |
| Erasing a person takes an exclusive lock, and a command that saves a `personId` takes a shared one | verified | `src/features/contacts/services/person-lock.ts`, `services/references.ts`                    |
| The organization edits a dictionary of `contacts` on one card                                      | verified | The groups: `components/groups-card.tsx`, `save-group-command.ts`, `delete-group-command.ts` |
| The history of contact exists                                                                      | wrong    | It is task T4 of contacts, still to do. Follow-ups come right after it                       |
| `contacts` may run a job in the background                                                         | wrong    | It does not require `jobs`, so a reminder by mail would need a second, optional part         |

## Data

### `FollowUp`

| Field                               | Type                             | Rule                                                                                        |
| ----------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------- |
| `companyId`, `personId`             | → `Company`?, `Person`?          | at least one. On delete: cascade                                                            |
| `dueOn`                             | date, without an hour            | from today to 5 years ahead, in the timezone of the organization. A saved past day may stay |
| `reasonId`                          | → `FollowUpReason`?              | on delete: restrict. Empty means "no reason"                                                |
| `note`                              | text?, at most 500               | plain text                                                                                  |
| `assigneeId`                        | → `User`?                        | a member of the organization. By default the person who adds it. On delete: set null        |
| `createdById`                       | → `User`?                        | on delete: set null                                                                         |
| `closedAt`, `closedById`, `outcome` | date and time?, → `User`?, text? | all empty, or all set. `outcome`: `done` or `cancelled`                                     |

Indexes: `(organizationId, closedAt, dueOn, id)`, `(organizationId, assigneeId, closedAt, dueOn)`, `(companyId)`, `(personId)`.

### `FollowUpReason`

`name` (1–60), `nameKey` unique in the organization, as in groups. A new organization gets none; the card offers to add four with one button: "Quote sent", "No answer", "Asked to call later", "Decision pending", in the language of the person who clicks.

## Commands and queries

| Command                                                              | Permission        | Event                                                                  | Notes                                                                                           |
| -------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `contacts.add-follow-up`                                             | `contacts.edit`   | `contacts.follow-up-added`                                             | Also as a part of `contacts.add-entry`: "come back on" under the text, saved in one transaction |
| `contacts.update-follow-up`                                          | `contacts.edit`   | `contacts.follow-up-updated`                                           | Needs `version`. Day, reason, note, assignee. Refused when closed                               |
| `contacts.close-follow-up`                                           | `contacts.edit`   | `contacts.follow-up-closed`                                            | Needs `version`. `done` may carry an entry (kind and text) and the next follow-up (D3)          |
| `contacts.save-follow-up-reason`, `contacts.delete-follow-up-reason` | `contacts.manage` | `contacts.follow-up-reason-saved`, `contacts.follow-up-reason-deleted` | A used reason: `contacts.reason-in-use`                                                         |

| Query                                              | Permission      | Result                                                                                    |
| -------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------- |
| `listFollowUps`                                    | `contacts.view` | A page of a list, filters in the URL: assignee, reason, state. Order: `(dueOn, id)`       |
| `countFollowUps`                                   | `contacts.view` | Overdue, today, later, and the number for each reason, with the same filter of the person |
| `listOpenFollowUps({ companyId } or { personId })` | `contacts.view` | At most 20 for the page of the record                                                     |

States are counted from `dueOn` and the day of today in the timezone of the organization: `overdue`, `today`, `later`. They are never saved.

Every read goes through the data scope of the company and of the person. A project with the rule "only mine" for companies does not show follow-ups of other companies. An archived company or person: its open follow-ups are on no list and in no number, and they are back after it is restored.

`erase-person` deletes every follow-up with this `personId`, also one with a company, because a note may have personal data.

## Screens

- `/contacts/follow-ups`, in the menu under "People". Opens with "mine". Tiles: overdue, today, later. Chips of reasons with numbers. A row: the day, the company or person, the phone as a link, the reason, the note, the person, "Done".
- The page of a company and of a person: a card "Follow-ups" above the history, and "come back on" in the form of an entry.
- "Done" opens a small window: what happened (optional, goes to the history) and when to come back again (optional).
- On a phone a row is a card, and "Done" is at least 44 px high.

| Key                            | en                                                                               | pl                                                                |
| ------------------------------ | -------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| page title                     | "Follow-ups"                                                                     | "Powroty"                                                         |
| empty list                     | "Nothing to come back to. Add a follow-up on the page of a company or a person." | "Nie ma do kogo wracać. Dodaj powrót na stronie firmy lub osoby." |
| `contacts.reason-in-use`       | "This reason is used. Change it in the follow-ups first."                        | "Ten powód jest używany. Najpierw zmień go w powrotach."          |
| `contacts.follow-up-closed`    | "This follow-up is already closed."                                              | "Ten powrót jest już zamknięty."                                  |
| `contacts.assignee-not-member` | "This person is no longer in the organization."                                  | "Tej osoby nie ma już w organizacji."                             |

## Decisions

### D1. Fields of an entry, or an own table?

Alternatives: (a) "come back on" as fields of `ContactEntry`; (b) an own table.
Recommendation: (b). A follow-up is often added without a call ("write to them in March"), it is closed and moved, and an entry of the history should not change. The form of an entry still offers it in one step.
Decided by: the owner, 2027-01-02, as recommended

### D2. Where do the reasons come from?

Alternatives: (a) a fixed list in code; (b) a list of each organization; (c) free text.
Recommendation: (b). Free text cannot be grouped, and a fixed list fits one company. The card is the same as for groups.
Decided by: the owner, 2027-01-02, as recommended

### D3. What does "Done" do?

Alternatives: (a) only closes; (b) closes and, when filled in, adds an entry to the history and the next follow-up, all in one transaction.
Recommendation: (b), because otherwise the same call is written down twice or not at all.
Decided by: the owner, 2027-01-02, as recommended

### D4. May everyone close and change the follow-ups of others?

Alternatives: (a) yes, with `contacts.edit`; (b) only the assignee and `contacts.manage`.
Recommendation: (a). People stand in for each other. The history of changes shows who did it.
Decided by: the owner, 2027-01-02, as recommended

### D5. Mail in the morning with today's follow-ups?

Alternatives: (a) not in 1.0; (b) a daily mail, when the project has `jobs`.
Recommendation: (a). The list and a tile on the dashboard are enough to start. The mail can be added without a change of data.
Decided by: the owner, 2027-01-02, as recommended

Messages are i18n keys with text in `pl` and `en`, in `src/features/contacts/i18n/`.

## Acceptance criteria

Setup: organizations A and B. In A: an owner O and members M and N. Timezone `Europe/Warsaw`. The clock is 2027-03-01 23:30 UTC, so in Warsaw it is 2027-03-02.

1. M adds a follow-up to a company for 2027-03-02 → saved, assignee M, state `today`. For 2027-03-01 → `core.invalid-input`. For 2032-03-03 → `core.invalid-input`.
2. No company and no person → `core.invalid-input`.
3. A company, person, reason or follow-up of B by its id → not found, and the row of B is unchanged. An assignee from B → `contacts.assignee-not-member`.
4. Follow-ups for 2027-03-01, 03-02 and 03-03 → one overdue, one today, one later. Each number is the same as the number of rows after the filter.
5. Two people change one follow-up. The second gets `core.record-changed`.
6. N closes a follow-up of M as `done` with a call and the next day 2027-03-10 → closed by N, one entry "call" by N, one new follow-up of M for 2027-03-10 with the same company, person and reason. When the entry cannot be saved, nothing is.
7. "Done" clicked twice → one entry, one next follow-up; the second answer is `core.record-changed`.
8. O erases Anna → every follow-up with her is gone, also one with a company. The same when M adds or changes one for her at the same moment, in both orders of the commits.
9. A company is archived → its follow-ups are on no list and in no number. Restored → they are back.
10. A used reason is deleted → `contacts.reason-in-use`. "No answer" and "no answer" → the second is refused with `contacts.reason-name-taken`.
11. In service mode without the confirmation every command returns `core.service-mode-confirmation-required` and writes nothing.
12. Events have ids and names of fields, never the note.

## Tasks

Both after T4 of contacts (the history), and each can be released alone.

| #   | Task                                                                            |
| --- | ------------------------------------------------------------------------------- |
| T4b | Model, reasons, commands, card on the pages of a company and a person, erasing  |
| T4c | The page `/contacts/follow-ups` with numbers, the menu, a tile on the dashboard |

## Open questions

None. D1 to D5 were accepted as recommended on 2027-01-02.
