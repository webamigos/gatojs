# Searchable select and date fields: plan

Spec: [`2026-12-30-searchable-select-and-dates.md`](../specs/2026-12-30-searchable-select-and-dates.md) (accepted 2026-12-30, all five recommendations). Base: `main` at `88bcf290b` (GatoJS 0.162.1, `core` 0.113.3, `audit-logs` 0.15.0, `workflows` 0.8.1). Task mode: strict.

Integration branch: none. T1 and T2 run at the same time in separate branches and share no source file. They share version files only; see "Shared files".

T1 and T2 are planned in full. T3 to T6 name seams, main behaviors and dependencies; detail them before they start.

## Where the spec is wrong or silent

Checked in the code, in Base UI 1.10.0 (rendered in jsdom), in Node 24.15 and against Postgres 17. Each row says what this plan does.

| #   | Spec                                                                          | Found                                                                                                                                                                                             | This plan                                                                                                                                                   |
| --- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | D4: the order comes from `formatToParts`, and `2026-03-04` is always accepted | The two rules clash in Kyrgyz: `Intl` writes year, **day**, month (`2026-04-03` for March 4), so the field would show a text that reads back as April 3                                           | A text that starts with a four-digit year is always year, month, day. The field also writes year, month, day in every locale that starts with the year      |
| 2   | "Tasks" names `formatDay`, D11 names only `formatCalendarDay`                 | They are two formats: the history shows `Mar 4, 2026`, the field shows `03/04/2026`                                                                                                               | `formatCalendarDay` for reading, `formatTypedDay` for the field and the property test                                                                       |
| 3   | D9: Escape closes the list                                                    | In Base UI a second Escape, with the list closed, **clears the value**. In a dialog it also keeps the dialog open. Cancelling the change saves the value, but then Escape never closes the dialog | The input calls `event.preventBaseUIHandler()` for Escape while the list is closed. Tried: the value stays and the dialog closes                            |
| 4   | D5: a text that is not valid returns to the chosen label                      | True, except for an empty text: deleting the whole text clears the value at once, before blur. The Clear button has `tabindex="-1"`, so this is the only way to clear by keyboard                 | Keep it. An empty text means "nothing chosen". In a list filter, deleting the text loads the list once                                                      |
| 5   | D10 has no name for the button that opens the list                            | Base UI needs an `aria-label` on it                                                                                                                                                               | New key `select-open`: "Show the list", "Pokaż listę"                                                                                                       |
| 6   | T1 has an integration test for `@db.Date`                                     | No model has such a column, so there is nothing to write to                                                                                                                                       | The test generates a small Prisma client from its own schema (about 4 s). Tried with Postgres 17: it works. It also closes "Not run against a database"     |
| 7   | D11 puts the schemas in `src/shared/lib/timezone/`                            | Client components import the index of that directory, so an export there could bring the full `zod` to pages without a form                                                                       | The schemas have their own file, and `index.ts` does not export them                                                                                        |
| 8   | D4 forces the Gregorian calendar only for typing                              | Without it a table shows `2569` in Thai next to `2026` in the field. `formatDateTime` has the same difference today                                                                               | `formatCalendarDay` forces the Gregorian calendar and keeps the digits of the locale. `formatDateTime` stays as it is: a follow-up, not part of these tasks |
| 9   | D6: the route calls `checkPermission` or answers `403`                        | `audit-logs` has no permission key; its access is by role. Without a session both checks **redirect** to a page, which `fetch` would follow and read as HTML                                      | T3 uses `checkModuleAccess("audit-logs")` there, and answers `401` without a session                                                                        |
| 10  | D9: 40 px on touch screens                                                    | Our inputs are 32 px high everywhere, and no code uses `pointer-coarse` yet                                                                                                                       | On touch screens the new fields are 40 px high, so they are taller than a text input next to them. See "Open decision"                                      |
| 11  | "Not verified": the calendar's styles and our content security policy         | The default policy allows inline styles (`style-src 'self' 'unsafe-inline'` in `src/shared/lib/proxy/csp.ts`)                                                                                     | Small risk. T4 checks it once in the browser                                                                                                                |

Found while writing the tests of T2: when the page renders again with new option objects, Base UI resets the text that the person is typing. `SearchableSelect` keeps the same chosen object as long as its value and label are the same.

Found while building T2: in a list filter the value comes from the URL and stays old until the navigation ends, so a cleared text came back and the next letters were lost. `SearchableSelect` shows the last choice of the person until the `value` prop changes, as `SearchField` does with `syncedValue`. A page that refuses a choice must therefore show its own error; the field goes on showing the refused choice. Behaviors, with `value="de"` that stays unchanged after `onChange`:

- delete the whole text → `onChange(null)` once, the field stays empty; type `p` → the field shows `p`; then `value` becomes `null` → the field still shows `p`
- choose `Poland` → the field shows `Poland` at once, not `Germany`; then `value` becomes `"pl"` → `Poland`, no second `onChange`
- after a choice `value` changes to another value than the chosen one (Back in the browser) → the field shows the label of the new value
- with `name`, the hidden input has the same value as the field shows
- the chosen option disappears from `options` on the next render, with and without a late `value` → its label stays
- nothing is chosen, the person types `x` and deletes it → no `onChange`; a repeated choice of the same option after a refusal still calls `onChange`

Found in the browser check of T2:

- `readOnly` → a click, an arrow key and typing do not open the list, and the button that opens it is not shown; the value stays and the text can be selected
- the popup is never wider than 24rem or the free space, whichever is smaller, and at least as wide as the field; a long label wraps, also inside one long word (no unit test: jsdom has no layout)
- measured on a production build with the CPU slowed 4 times: 500 options open in about 140 ms and filter in about 80 ms, 1000 in about 200 ms and 120 ms, 2000 in 335 ms and 206 ms. The first open after a page load is slower (345 ms for 500, 232 ms for 419 zones), because the list mounts for the first time. The limit counts repeated opens, so "about 500 options" stays

Found while writing the tests of T1: `formatTypedDay` reads the order and the separator from `2-digit` parts, because the field shows `04.03.2026`. In Yoruba these parts are divided by spaces only, so a locale without `.`, `/` or `-` gets `/`. `numberingSystem` and `timeZone` change nothing there and are left out. The length of the year is checked once, by the final `isCalendarDay`.

Also seen: without `autoHighlight`, typing `por` and pressing Enter submits the form and loses the text. T2 turns `autoHighlight` on.

## Open decision

Row 10. **Recommended:** only the new fields grow on touch screens. The other way is to raise every input to 40 px there, a visible change in every project, better as its own task. T2 follows the recommendation and does not wait.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason. It also moves, changes and deletes existing tests, because the implementer cannot. The version pins are part of this commit.
2. The orchestrator writes `implement` to `.gato/phase`; the implementer makes the tests green without changing them.
3. `test-reviewer` runs its checklist and the mutations. Stryker covers `.ts` files only (`stryker.config.json`), so mutations in `.tsx` files are made by hand, one at a time, and undone.
4. Gates, as listed in each task.

## Shared files of T1 and T2

**T1 goes first.** If T2 is ready much earlier, it may go first; then T1 does the rebase. Neither needs the other's code.

| File                                                     | T1                        | T2                                               |
| -------------------------------------------------------- | ------------------------- | ------------------------------------------------ |
| `gato/modules/core.json`, `gato/modules/audit-logs.json` | `version`, `requiresCore` | the same fields, next numbers after the rebase   |
| `.gato/state.json`                                       | generated                 | after the rebase, generate again; never merge it |
| Release pins in `scripts/gato/__tests__/`                | sets them                 | sets them again                                  |
| `src/app/messages/{en,pl}.json`                          | **not touched**           | adds the `select-*` keys                         |
| `src/features/audit-logs/`                               | `contracts/`, `services/` | `components/` only                               |

After a rebase: take the next free numbers in the manifests, run `npm run gato -- state sync`, update the pins, run the pin tests. The orchestrator does this in a separate commit, with the phase file removed. `task:guard` then takes that commit as its base.

## Versions

Other pull requests are merging, so numbers are relative: "next free" means after the newest `main` at the time of the rebase. Do not edit `gatoVersion` or `gato/gato.json`; `gatoFormat` stays.

| Task | `core`          | `audit-logs`                         | `workflows`                          |
| ---- | --------------- | ------------------------------------ | ------------------------------------ |
| T1   | next free minor | next patch, `requiresCore` = T1 core | next patch, `requiresCore` = T1 core |
| T2   | next free minor | next minor, `requiresCore` = T2 core | none                                 |
| T3   | next free minor | next minor, `requiresCore` = T3 core | none                                 |
| T4   | next free minor | none                                 | next minor, `requiresCore` = T4 core |
| T5   | next free minor | next minor, `requiresCore` = T5 core | none                                 |
| T6   | next free patch | none                                 | none                                 |

Tests in `scripts/gato/__tests__/` that pin these numbers:

- **`core` version:** `auth-customization-release`, `core-root-files-release`, `gato-new-release`, `locales-release`, `mail-transports-release`, `project-config-release`, `rbac-custom-roles-release`, `server-side-lists-release`, `user-events-release` (all `.test.ts`). Some have the number in the test name too.
- **`audit-logs` version:** `auth-customization-release`, `rbac-custom-roles-release`, `server-side-lists-release`, `user-events-release`.
- **`audit-logs` `requiresCore`** (`>=0.92.0` today): `server-side-lists-release` (also in a test name), `user-events-release`.
- **`workflows`:** no fixed number. `workflows-module.test.ts` checks the shape and that the state has the same values as the manifest.

## Messages and locale

All new keys are in `common` in `src/app/messages/{en,pl}.json`. A key arrives with the task that first shows it.

| Key                  | en                                  | pl                                | Task |
| -------------------- | ----------------------------------- | --------------------------------- | ---- |
| `select-open`        | Show the list                       | Pokaż listę                       | T2   |
| `select-clear`       | Clear                               | Wyczyść                           | T2   |
| `select-empty`       | Nothing found                       | Brak wyników                      | T2   |
| `select-searching`   | Searching…                          | Szukam…                           | T3   |
| `select-more`        | Type more to narrow the list        | Wpisz więcej, aby zawęzić listę   | T3   |
| `select-error`       | The list could not be loaded        | Nie udało się wczytać listy       | T3   |
| `select-retry`       | Try again                           | Spróbuj ponownie                  | T3   |
| `day-open-calendar`  | Open the calendar                   | Otwórz kalendarz                  | T4   |
| `day-previous-month` | Previous month                      | Poprzedni miesiąc                 | T4   |
| `day-next-month`     | Next month                          | Następny miesiąc                  | T4   |
| `day-invalid`        | Enter a date such as {example}      | Wpisz datę, na przykład {example} | T4   |
| `day-from`           | From                                | Od                                | T5   |
| `day-to`             | To                                  | Do                                | T5   |
| `day-range-order`    | The first day is after the last one | Pierwszy dzień jest po ostatnim   | T5   |

T2 removes `timezone-search` and `timezone-empty` from `src/features/organizations/i18n/{en,pl}.json`: nothing shows them any more. The pull request says so, because a project that overrides one of them in `src/gato.messages.ts` must delete that override.

## Waves

| Wave | Tasks  | Notes                                                                                             |
| ---- | ------ | ------------------------------------------------------------------------------------------------- |
| 1    | T1, T2 | Parallel branches, T1 merges first                                                                |
| 2    | T3, T4 | T3 after T2, T4 after T1. Both change `core.json` and `messages`: first merged, the other rebases |
| 3    | T5     | After T4                                                                                          |
| 4    | T6     | After T3 and T5                                                                                   |

## T1. Days in core

**Branch:** `feat/calendar-days` · Depends on: none · Status: todo

Versions: see the table. No new dependency, no message.

Seams:

- `src/shared/lib/timezone/timezone.ts`, next to the private `utcMidnight`, which throws `RangeError("Invalid calendar day: <day>")`:
  - `export interface DayRange { from?: string; to?: string }`
  - `export function momentsOfDays(range: DayRange, timeZone: string): { gte: Date | undefined; lt: Date | undefined }`. This is today's `createdAtRange` with its guard for the year 9999 and its `WHY` comment.
  - `export function formatCalendarDay(day: string, locale: string): string`. `dateStyle: "medium"`, `calendar: "gregory"`, `timeZone: "UTC"`.
  - `export function dayToDateColumn(day: string): Date`
  - `export function dateColumnToDay(date: Date): string`
- `src/shared/lib/timezone/typed-day.ts` (new):
  - `export function formatTypedDay(day: string, locale: string): string`
  - `export function parseTypedDay(text: string, locale: string): string | null`
- `src/shared/lib/timezone/calendar-day-schemas.ts` (new, **not** exported from `index.ts`):
  - `export const calendarDaySchema`: `z.iso.date()` refined by `isCalendarDay`; output `string`.
  - `export const optionalCalendarDaySchema`: `""` becomes `null`, otherwise `calendarDaySchema`; output `string | null`.
- `src/shared/lib/timezone/index.ts`: exports the functions and `DayRange` from the first two files.
- `src/shared/lib/list/day-range.ts` (new):
  - `export interface DayRangeKeys { from: string; to: string }`
  - `export function readDayRange(raw: Record<string, unknown>, keys?: DayRangeKeys): { from: string | undefined; to: string | undefined }`. Default keys: `from`, `to`. Built on `valueOrUndefined` from `list-params.ts` and `calendarDaySchema`.

Rules for the typed form:

- `Intl.DateTimeFormat(locale, { calendar: "gregory", numberingSystem: "latn", timeZone: "UTC", … }).formatToParts` gives only the order and the separator. The digits come from the day text, so the year always has four.
- Separator: the first `.`, `/` or `-` between the parts. Spaces, words and direction marks around it are dropped, and nothing follows the last number: `04.03.2026` in Croatian and Bulgarian, `2026.03.04` in Hungarian.
- Reading: three groups of the digits 0 to 9, separated by `.`, `/` or `-` with optional spaces, or by spaces alone. Separators may differ. Spaces around the text and one dot at the end are allowed.
- The year has exactly four digits, day and month one or two. The result must pass `isCalendarDay`.
- In a locale that starts with the year, a year at the end is an error: the order of the other two is not known.

What the modules switch to:

| Module       | File                                                                                                   | Change                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `audit-logs` | `contracts/filter-values.ts`                                                                           | `readDateRange` and the private `calendarDaySchema` go                                       |
| `audit-logs` | `contracts/audit-log.schemas.ts`, `contracts/account-audit-log.schemas.ts`                             | `readDayRange(raw)` from `@/shared/lib/list/day-range`                                       |
| `audit-logs` | `contracts/audit-entry-list.schemas.ts`                                                                | the private `daySchema` becomes `calendarDaySchema`; the tool's JSON schema stays the same   |
| `audit-logs` | `services/created-at-range.ts`                                                                         | deleted                                                                                      |
| `audit-logs` | `services/queries/audit-log-queries.ts`, `account-audit-log-queries.ts`, `list-audit-entries-query.ts` | `momentsOfDays`                                                                              |
| `workflows`  | `services/kept-value-texts.ts`                                                                         | the private `dayText` becomes `formatCalendarDay`; the `isCalendarDay` check before it stays |

Not in T1: `api-keys` and `numbering` keep `isCalendarDay`; the date input of a transition changes in T4.

Tests (`test-writer`):

- New: `timezone/__tests__/{moments-of-days,format-calendar-day,date-column,typed-day,calendar-day-schemas}.test.ts`, `list/__tests__/day-range.test.ts`, all under `src/shared/lib/`.
- `src/features/audit-logs/services/__tests__/created-at-range.test.ts` moves to `moments-of-days.test.ts` with every case kept.
- `scripts/gato/__tests__/date-column.integration.test.ts` (new, repository only). It writes a Prisma schema with one model, `day DateTime @db.Date`, into a new folder under the git-ignored `reports/`, runs `npx prisma generate --schema <file>`, creates the table with SQL in the test database and drops it at the end. The folder must be inside the repository, so the client finds its packages, and outside `node_modules`, so Vitest compiles it.
- Existing tests that must stay green unchanged: `audit-log.schemas.test.ts`, `account-audit-log.schemas.test.ts`, `list-audit-logs-tool.test.ts`, the audit log query tests, `src/features/workflows/services/queries/__tests__/status-history-values.integration.test.ts` (`Mar 5, 2027`, `5 mar 2027`).

### Behaviors

**`momentsOfDays`**

1. `{ from: "2026-12-17", to: "2026-12-18" }`, `Europe/Warsaw` -> `gte` `2026-12-16T23:00:00.000Z`, `lt` `2026-12-18T23:00:00.000Z`.
2. `{ from: "2026-03-29", to: "2026-03-29" }`, `Europe/Warsaw` (a day of 23 hours) -> `gte` `2026-03-28T23:00:00.000Z`, `lt` `2026-03-29T22:00:00.000Z`.
3. Only `from: "2026-12-17"`, `America/Los_Angeles` -> `gte` `2026-12-17T08:00:00.000Z`, `lt` `undefined`. Only `to: "2026-12-17"` -> `gte` `undefined`, `lt` `2026-12-18T08:00:00.000Z`. `{}` -> both `undefined`.
4. `{ to: "9999-12-31" }` in `UTC` and in `America/Los_Angeles` -> `lt` `undefined`. In `Europe/Warsaw` -> `lt` `9999-12-31T23:00:00.000Z`. `{ to: "9999-06-01" }` in `UTC` -> `lt` `9999-06-02T00:00:00.000Z`.
5. `{ from: "2026-02-30" }`, `UTC` -> throws `RangeError`, `Invalid calendar day: 2026-02-30`.

**`formatCalendarDay`**

6. `"2026-03-04"` -> `en` `Mar 4, 2026`; `en-GB` `4 Mar 2026`; `pl` `4 mar 2026`; `de` `04.03.2026`.
7. `"2026-03-04"`, `th` -> contains `2026` and not `2569`.
8. With `process.env.TZ` set to `America/New_York` and to `Pacific/Kiritimati`: `"2026-03-04"`, `en` -> `Mar 4, 2026`.
9. `"2026-02-30"` -> throws `RangeError`, `Invalid calendar day: 2026-02-30`.

**`@db.Date`**

10. `dayToDateColumn("2026-03-04")` -> a `Date` whose `toISOString()` is `2026-03-04T00:00:00.000Z`. The same with `TZ=Pacific/Kiritimati`.
11. `dateColumnToDay(new Date("2026-03-04T00:00:00.000Z"))` -> `"2026-03-04"`; for `2026-03-04T23:59:59.999Z` -> `"2026-03-04"`. The same with `TZ=America/New_York`.
12. `dayToDateColumn("2026-02-30")` and `dayToDateColumn("")` -> throw `RangeError`. `dateColumnToDay(new Date(Number.NaN))` and `dateColumnToDay(new Date("+010000-01-01T00:00:00.000Z"))` -> throw `RangeError`; without the check the second gives `+010000-01`.
13. Integration, in `TZ=America/New_York` and `TZ=Pacific/Kiritimati`: save `dayToDateColumn("2026-03-04")`; `select day::text` -> `2026-03-04`; read it through Prisma, then `dateColumnToDay` -> `"2026-03-04"`. The same for `0100-01-01` and `9999-12-31`.
14. Integration: rows on `2026-02-28`, `2026-03-01`, `2026-03-31`, `2026-04-01`. `where: { day: { gte: dayToDateColumn("2026-03-01"), lte: dayToDateColumn("2026-03-31") } }` -> the two middle rows.

**`formatTypedDay`** for `"2026-03-04"`

15. `pl` `04.03.2026`; `en` `03/04/2026`; `en-GB` `04/03/2026`; `nl` `04-03-2026`; `sv` `2026-03-04`; `ja` `2026/03/04`; `th` `04/03/2026`.
16. No words, spaces, marks or dot at the end: `hr` `04.03.2026`; `bg` `04.03.2026`; `hu` `2026.03.04`; `ar` `04/03/2026`; `fa` `2026/03/04`.
17. `ky` -> `2026-03-04`, never `2026-04-03`.
18. `"0999-01-02"`, `pl` -> `02.01.0999`. `"2026-02-30"` -> throws `RangeError`.

**`parseTypedDay`**

19. `pl`: `04.03.2026`, `4.3.2026`, `4/3/2026`, `4-3-2026`, `4 3 2026`, `4 . 3 . 2026`, `04. 03. 2026.` and `"  4.3.2026 "` -> `"2026-03-04"`.
20. `2026-03-04` in `pl`, `en`, `en-GB`, `sv` and `ky` -> `"2026-03-04"`. `2026/3/4` in `pl` -> `"2026-03-04"`.
21. `3/4/2026` -> `en` `"2026-03-04"`, `en-GB` `"2026-04-03"`.
22. `29.02.2028`, `pl` -> `"2028-02-29"`.
23. `null` in `pl`: `4.3.26`, `31.02.2026`, `29.02.2027`, `0.3.2026`, `4.13.2026`, `4.3`, `4.3.20266`, `004.3.2026`, `4.003.2026`, `4..3.2026`, `4.3.2026..`, `4.3.2026x`, `x4.3.2026`, `04032026`, `4.3.0099`, `""`, `" "`.
24. `null`: `13/04/2026` in `en`; `4.3.2026` in `sv` (year first); `٤/٣/٢٠٢٦` in `ar`.
25. Property: for every day from `0100-01-01` to `9999-12-31` and each locale of a fixed list, `parseTypedDay(formatTypedDay(day, locale), locale)` is `day`. The list: `pl en en-GB en-CA de fr es-419 pt-BR nl sv cs hr bg hu ky lt lv tr ru ja zh ko ar ar-SA fa he hi th vi`.
26. Property: for any string, `parseTypedDay(text, "pl")` does not throw and gives `null` or a text that `isCalendarDay` accepts.

**Schemas**

27. `calendarDaySchema` accepts `"2026-03-04"` and `"2028-02-29"`. It refuses `"2026-02-30"`, `"0050-01-01"` (accepted by `z.iso.date()` alone), `" 2026-03-04"`, `"2026-3-4"`, `""`, `null`, `20260304`, `["2026-03-04"]`.
28. `z.toJSONSchema(calendarDaySchema)` -> `type` `"string"`, `format` `"date"`.
29. `optionalCalendarDaySchema`: `""` -> `null`; `"2026-03-04"` -> `"2026-03-04"`; refuses `"2026-02-30"`, `" "`, `null` and `undefined`.

**`readDayRange`**

30. `{ from: "2026-03-01", to: "2026-03-31" }` -> the same two days.
31. `{ dueFrom: "2026-03-01", dueTo: "2026-03-31", from: "2020-01-01" }` with `{ from: "dueFrom", to: "dueTo" }` -> `from` `"2026-03-01"`, `to` `"2026-03-31"`.
32. `{ from: "2026-02-30", to: "2026-03-31" }` -> `from` `undefined`, `to` `"2026-03-31"`. `{ from: ["2026-03-01"] }` and `{}` -> both `undefined`.
33. `{ from: "2026-03-31", to: "2026-03-01" }` -> returned as given. The field explains it in T5.

**Modules**

34. `auditLogFiltersSchema` and `accountAuditLogFiltersSchema` read `from` and `to` as before (existing tests).
35. A kept date in the status history of a workflow: `Mar 5, 2027` in `en`, `5 mar 2027` in `pl` (existing test: `status-history-values.integration.test.ts`).
36. `createdAtRange` and `readDateRange` no longer appear in `src`. The reviewer checks it with `grep`; no test.

### Mutations to kill

- `lt` uses the start instead of the end of the last day -> 1.
- The year 9999 guard removed, or `>` turned into `>=` -> 4.
- `timeZone: "UTC"` removed in `formatCalendarDay` -> 8. `calendar: "gregory"` removed -> 7.
- `dayToDateColumn` builds local midnight (`new Date(y, m - 1, d)`) -> 10 and 13.
- `dateColumnToDay` reads local parts -> 11 and 13. Its check of the result removed -> 12.
- The rule "a locale that starts with the year writes year, month, day" removed -> 17 and 25.
- The four-digit check of the year removed -> 23 (`4.3.26`). The final `isCalendarDay` check removed -> 23 (`31.02.2026`).
- Day and month swapped, or the order taken from a fixed locale -> 21.
- Any anchor, repeat count or `trim` in the pattern changed -> 19 and 23.
- `refine(isCalendarDay)` removed -> 27 (`0050-01-01`). `z.iso.date()` replaced by `z.string()` -> 28.
- The default keys of `readDayRange` swapped -> 30. `keys` ignored -> 31.

Both `src/shared/lib/timezone/` and `src/shared/lib/list/` are on the critical list of `mutation-gate.json`: no survivor without an `allowed` entry, and only a human adds one. Write `typed-day.ts` without unreachable fallbacks (`?? "-"`), because each is a survivor. `created-at-range.ts` has no entries to clean up.

Gates: `npm run verify`; `npm run test:integration` with this worktree's own `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL`; `npm run test:mutation:task -- src/shared/lib/timezone/timezone.ts,src/shared/lib/timezone/typed-day.ts,src/shared/lib/timezone/calendar-day-schemas.ts,src/shared/lib/list/day-range.ts,src/features/workflows/services/kept-value-texts.ts`; `npm run test:mutation:gate`; the `gato-code-review` skill. No screenshots: nothing visible changes in `en` and `pl`.

## T2. `SearchableSelect` with options from the page

**Branch:** `feat/searchable-select` · Depends on: none (merges after T1) · Status: todo

Versions: see the table. No new dependency. `components/ui/command.tsx` and `cmdk` stay, because projects may import them.

Seams:

- `src/components/ui/combobox.tsx` (new): from the shadcn `base-nova` registry file, reduced to what is used: `Combobox`, `ComboboxInput`, `ComboboxContent`, `ComboboxList`, `ComboboxItem`, `ComboboxEmpty`, `ComboboxClear`, `ComboboxTrigger`. Changes against the registry: `cn` from `@/shared/lib/utils`, icons from `lucide-react`, import from `@base-ui/react/combobox`, no `cn-*` helper classes, and `bg-card shadow-xs` on the group, as in `SelectTrigger`. Only `searchable-select.tsx` imports it.
- `src/shared/lib/options/select-option.ts` (new): `export interface SelectOption { value: string; label: string }`. `TimezoneOption` already fits it.
- `src/shared/lib/options/chosen-option.ts` (new): `export function chosenOption(value: string | null, options: readonly SelectOption[], selected?: SelectOption | null): SelectOption | null`. A `.ts` file, so Stryker checks it.
- `src/shared/components/fields/searchable-select.tsx` (new, `"use client"`):

  ```ts
  export interface SearchableSelectProps {
    id?: string;
    name?: string;
    value: string | null;
    onChange: (value: string | null) => void;
    onBlur?: () => void;
    options: readonly SelectOption[];
    selected?: SelectOption | null;
    placeholder?: string;
    disabled?: boolean;
    readOnly?: boolean;
    className?: string;
    ref?: Ref<HTMLInputElement>;
    "aria-label"?: string;
    "aria-required"?: boolean;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
  }
  export function SearchableSelect(props: SearchableSelectProps): JSX.Element;
  ```

  T3 turns `options` into "`options` or `search`". `selected` is here already: the audit log needs a label for an action that is not in its list.

How it uses Base UI:

- `items`, `value` = `chosenOption(…)`, `isItemEqualToValue` by `value` (options are new objects on every render), `autoHighlight`, `locale={useLocale()}`, `name` on the root.
- `id`, `ref` and the `aria-*` props go on the input. `aria-required` does not set `required`, so the browser shows no message of its own.
- `open` is controlled, so the input can tell whether the list is open. While it is closed, Escape calls `event.preventBaseUIHandler()` (row 3 of the first table).
- With `readOnly` or `disabled` there is no Clear button. Base UI shows one that does nothing.
- With a value the Clear button replaces the open button, as in shadcn.
- The popup is at least as wide as the field, at most as wide as the free space, and scrolls inside. On touch screens (`pointer-coarse:`) the field, its buttons and the options are 40 px high; with a mouse 32 px. The input has 16 px text on a phone, as `Input` has.

What switches:

| File                                                                   | Change                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/features/organizations/components/organization-timezone-form.tsx` | `SearchableSelect` with `options`, `value={selected}`, `placeholder={t("timezone-app-default", { zone })}`. The popover, the `cmdk` list and the "app default" row go. Clearing the field means the app default                       |
| `src/features/audit-logs/components/audit-log-filter-fields.tsx`       | `ActionFilterField` keeps its props. Inside: `options` from `actions`, `placeholder={t("all")}`, `selected={{ value, label: actionLabel(value) }}` when a value is set, no "All" row. `FILTER_ALL` stays for the user filter until T3 |

Both audit log pages use `ActionFilterField`, so both change.

Tests (`test-writer`):

- New: `src/shared/lib/options/__tests__/chosen-option.test.ts`, `src/shared/components/fields/__tests__/searchable-select.test.tsx`. Use `TestIntlProvider` (an architecture test requires it), a `ResizeObserver` stub and a `scrollIntoView` stub, as in `organization-timezone-form.test.tsx`.
- `organization-timezone-form.test.tsx`: the value is now in an input, so `toHaveTextContent` becomes `toHaveValue`. The tests "shows the app default…", "lists the app default first…", "choosing the app default sends null" and the two "marks…" tests change to Behaviors 21 to 24. The saving and service mode tests stay.
- `src/features/organizations/__tests__/module-settings.test.ts`: `timezone-search` and `timezone-empty` leave `SETTINGS_KEYS`.
- `audit-log-view-action-filter.test.tsx`, `account-audit-log-view.test.tsx`: the naming tests and the option lists change to Behaviors 25 to 28.
- `audit-log-view-user-filter.test.tsx` stays green unchanged.
- `e2e/core-auth.spec.ts`, "the owner sets the organization timezone…": Behavior 30. `e2e/impersonation.spec.ts` keeps its click on `Asia/Tokyo`.

### Behaviors

Options of 1 to 20, in this order: `pl` Poland, `de` Germany, `lo` Łódź, `pt` Portugal. Label of the field: Country. Locale `en`, unless said.

**`chosenOption`**

1. `("de", options)` -> `{ value: "de", label: "Germany" }`. `(null, options, { value: "de", label: "Germany" })` -> `null`.
2. `("zz", options, { value: "zz", label: "Old place" })` -> `{ value: "zz", label: "Old place" }`. `("de", options, { value: "de", label: "Old name" })` -> label `Germany`: the list wins.
3. `("zz", options)` and `("zz", options, { value: "other", label: "Other" })` -> `{ value: "zz", label: "zz" }`. `("", [{ value: "", label: "None" }])` -> `{ value: "", label: "None" }`.

**`SearchableSelect`**

4. `value="de"` -> the combobox named `Country` has the value `Germany`; `FormData` of a form around it, with `name="country"`, has `country` = `de`. `value={null}` with `placeholder="All"` -> an empty input with the placeholder `All`; `country` = `""`.
5. A click on the input -> four options in the given order; `Germany` has `aria-selected="true"`.
6. Typing `po` -> `Poland`, `Portugal`. `land` -> `Poland`. `lodz` and `ŁÓ`, in `en` and in `pl` -> `Łódź`.
7. Typing `por`, Enter -> `onChange` called once with `"pt"`; the input shows `Portugal` and keeps focus; the form is not submitted. A second Enter, with the list closed, submits the form once.
8. From an empty field: click, Arrow Down twice, Enter -> `"de"`.
9. Typing `x` after `Germany` -> no option and a text `Nothing found` with `role="status"` (`pl`: `Brak wyników`). Leaving the field -> the input shows `Germany` again; `onChange` not called.
10. Selecting the whole text and typing `por`, Enter -> one `onChange` with `"pt"`.
11. Deleting the whole text -> `onChange` once with `null`. Leaving the field afterwards -> no second call.
12. A click on `Clear` (`pl`: `Wyczyść`) -> `onChange` once with `null`; the input has focus. Without a value there is no such button, and there is one named `Show the list` (`pl`: `Pokaż listę`), which opens the list.
13. Escape with the list open -> it closes, the value stays. Two more Escapes -> the value still `de`, `onChange` not called.
14. Inside our `Dialog`: the first Escape closes the list and the dialog stays; the second closes the dialog; `onChange` not called.
15. The parent sets `value` from `"de"` to `null`, then to `"pt"` -> the input shows an empty text, then `Portugal`; `onChange` not called.
16. New option objects with the same values on each render -> `Germany` is still marked as chosen.
17. `readOnly` with `value="de"` -> no `Clear` button; typing changes nothing; the list does not open and the value stays; `country` = `de`. `disabled` -> the input is disabled, the list does not open, `country` is not in `FormData`.
18. `id`, `aria-required`, `aria-invalid`, `aria-describedby` and `ref` reach the input.
19. In a React Hook Form `Controller` with a required rule: submitting an empty field moves focus to the input. `onBlur` is called when the focus leaves the field.
20. Rendered on the server (`renderToString`) with `value="de"` -> the HTML of the input has `value="Germany"`.

**Timezone form** (test options `UTC`, `Europe/Warsaw`, `America/New_York`, app zone `Europe/Warsaw`)

21. No zone stored -> an empty input with the placeholder `Use the app default (Europe/Warsaw)`; saving sends `{ timezone: null }`.
22. `America/New_York` stored -> the value `(UTC-05:00) America/New_York`; the list has exactly the three zones.
23. `America/New_York` stored, `Clear`, save -> `{ timezone: null }`.
24. `Europe/Warsaw` stored -> it is the only option with `aria-selected="true"`. A stored zone that is not in the list, `Old/Zone` -> the input shows `Old/Zone`, and saving sends `{ timezone: "Old/Zone" }`.

**Audit log action**

25. Organization tab without an action -> the combobox `Action` (`pl`: `Akcja`) is empty with the placeholder `All` (`pl`: `Wszystkie`). With `member.invited` -> `Member invited` (`pl`: `Zaproszenie członka`).
26. The list is today's list without `All`: 20 options on the organization tab in the existing test, 13 on the accounts tab.
27. `action=user.role_changed` on the organization tab, where it is not offered -> the input shows `Global role changed`. An unknown `foo.bar` -> `foo.bar`.
28. On the accounts tab with `page=3`, choosing `Global role changed` -> one navigation, to `tab=accounts&action=user.role_changed`. With `action=user.removed` and `page=2`, `Clear` -> one navigation, to `tab=accounts`.

**Messages and end to end**

29. The three `select-*` keys of T2 exist in `en` and `pl` with the texts of the table (existing architecture test, and 9 and 12).
30. Playwright, keyboard only: focus the field with the label of `organizations.timezone-label`, type `europe/wars`, Enter, save -> the saved message. After a reload the first combobox has a value that matches `/Europe\/Warsaw$/` (`toHaveValue`, not `toContainText`). The audit log has one row for the change, as today.

### Mutations to kill

By Stryker, `chosen-option.ts`: the `null` check, the lookup in `options`, the check that `selected` has the same value -> 1 to 3.

By hand, `searchable-select.tsx` and the two callers:

- `autoHighlight` removed -> 7. `isItemEqualToValue` removed -> 16.
- The Escape rule removed -> 13 and 14. The Escape rule replaced by cancelling the change -> 14.
- `onChange` gets the option instead of its `value` -> 7.
- `name` not passed -> 4. `ref` not passed -> 19. An `aria-*` prop not passed -> 18.
- The Clear button shown with `readOnly` -> 17.
- `selected` not passed by `ActionFilterField` -> 27. The page number kept in the URL -> 28.
- The timezone form sends `""` instead of `null` -> 23.

### Measure the limit of 500 options

With a production build, in Chromium with the processor slowed down 4 times, for 419 zones and for 500, 1000 and 2000 made-up options: the time from a click to the open list, and from a key to the filtered list. Use a page that is not committed. Write the numbers in the pull request.

The limit stays 500 when both times are at most 200 ms at 500 options. Otherwise use the largest measured size that passes. T6 writes the final number into the skill. In jsdom, which does not draw anything, 500 options opened in about 50 ms and 2000 in about 150 ms.

Gates: `npm run verify`; `npm run test:e2e` (`core-auth`, `impersonation`); `npm run test:mutation:task -- src/shared/lib/options/chosen-option.ts` and the list by hand; the `gato-code-review` skill; the `gato-ui-screenshots` skill: `/en/organization` and `/en/audit-log`, field closed, list open and nothing found, light and dark, desktop and 360 px. Try the list once with a phone keyboard, or say in the pull request that nobody did. No new data code, so no integration test.

## T3. Search on the server

**Branch:** `feat/searchable-select-server` · Depends on: T2 · Status: todo

Seams:

- `src/shared/lib/options/option-page.ts`: `OPTIONS_LIMIT = 20`; `interface OptionPage { options: SelectOption[]; hasMore: boolean }`; `type SearchOptions = (query: string, signal: AbortSignal) => Promise<OptionPage>`; `toOptionPage(rows: readonly SelectOption[]): OptionPage` for the 21 rows a query reads.
- `src/shared/lib/options/read-options-query.ts` (server): `readOptionsQuery(request: Request): string | undefined`, from the parameter `query`, through `textSchema` of `list-params.ts`.
- `src/shared/lib/options/fetch-options.ts` (browser): `fetchOptions(path: string): SearchOptions`. It refuses a status other than 2xx, a redirect and a body of another shape.
- `SearchableSelect`: `options` or `search`, never both, as a union of types. Search results are not filtered again in the browser (`filter={null}`). A `ComboboxStatus` part is added.
- `src/app/api/audit-logs/actors/route.ts` (`GET`). `gato/modules/audit-logs.json` gets `src/app/api/audit-logs/**` in `files`. Order: `isModuleEnabled` or `404`, session or `401`, `checkModuleAccess("audit-logs")` or `403`, `readOptionsQuery`, then the query in `runInRequestOrganization`. `src/app/api/uploads/route.ts` with `readOrgContextForApi` is the model for the `401`; a module must not import it, so decide in the detailed plan whether that helper moves to core.
- `listAuditLogActorsQuery` is replaced by a search with a limit, and by a query for the name of the actor in the URL. `AuditLogView` takes `selectedActor` instead of `actors`.

Main behaviors:

1. Opening the list searches with `""` without a delay. Typing `a`, `an`, `ann` within 250 ms -> one more search, `ann`.
2. The answer for `an` arrives after the answer for `ann` -> the list shows `ann`. The signal of the older search is aborted.
3. 21 rows -> 20 options, `hasMore: true` and the text `Type more to narrow the list`. 20 rows -> `hasMore: false` and no text.
4. Loading -> the old options stay, status `Searching…`. No rows -> `Nothing found`. An error -> `The list could not be loaded` and `Try again`, which repeats the same query. The chosen value stays.
5. `readOptionsQuery`: `?query=%20ann%20` -> `"ann"`; no parameter, 201 characters or a null character -> `undefined`.
6. Route: module off -> `404`; no session -> `401`; a member -> `403`; an admin -> `200`.
7. Isolation (integration): organizations A and B, each with an actor named `Ann`. A search from A -> only A's actor. A URL with the id of B's actor -> no name, and nothing says that the actor exists. `%` finds only a name that has `%` in it.

Mutations: the `organizationId` filter removed; `take: 21` changed to 20; the check of the answer's order removed; the module or role check removed; `containsText` removed.

Propose `src/shared/lib/options/` for the critical list in `mutation-gate.json`; a human adds it. Gates: as T2, plus `npm run test:integration` and the `gato-security-review` skill.

## T4. `Calendar` and `DayField`

**Branch:** `feat/day-field` · Depends on: T1 · Status: todo

Seams:

- `react-day-picker` in `package.json`, `package-lock.json` and `gato/modules/core.json`. Version 10.0.3 depends on `date-fns` `^4.1.0` and `@date-fns/tz` `^1.5.0`; React `>=16.8` is a peer. A dependency update is open for the same files, so rebase before the install.
- `src/components/ui/calendar.tsx`: the shadcn file with our tokens. Month names, weekdays and day labels come from `Intl` through `formatters` and `labels`; no locale file of the library. Loaded with a dynamic import when a calendar opens for the first time.
- `src/shared/lib/timezone/first-weekday.ts`: `firstWeekday(locale: string): 0 | 1 | 2 | 3 | 4 | 5 | 6`, from `Intl.Locale.getWeekInfo()`, otherwise Monday.
- `src/shared/components/fields/day-field.tsx`: `DayField` with `id`, `name`, `value: string`, `onChange: (value: string) => void`, `onBlur`, `min`, `max`, `disabled`, `readOnly`, `className`, `ref` and the `aria-*` props of T2.
- `workflows`: `DateControl` in `transition-fields.tsx` uses `DayField` in a `Controller`; `isHalfTyped` goes. `isWithinLimits` in `field-values.ts` must check `isCalendarDay` for a date, because the typed text now arrives unchanged. `FIRST_YEAR` stays.

Main behaviors:

1. `pl`: typing `4.3.2026` and leaving the field -> `onChange("2026-03-04")`, the field shows `04.03.2026`. Enter does the same.
2. `4.3.26` -> `onChange("4.3.26")`, the text stays. The page shows `Wpisz datę, na przykład …` with an example from `formatTypedDay`. An empty field -> `""`.
3. A half-typed date in a workflow transition -> `Check this value`; an empty required one -> `This field is required`. Nothing is sent.
4. Focus does not open the calendar; the button does. Enter on a day -> chosen, closed, focus back on the button.
5. In a browser in `Pacific/Kiritimati` and in `America/New_York`: a click on March 4 -> `"2026-03-04"` (Playwright, `timezoneId`).
6. "Today" is today in the organization's zone (`useTimezone()`), also when the browser already has the next day.
7. The label of a day in `en` is `Wednesday, March 4, 2026`. The week starts on Monday in `pl` and on Sunday in `en`.
8. No request for the calendar's code before the first opening. No content security policy error in the console.

Mutations: local time instead of UTC when a day becomes a `Date`; the browser's day as today; the typed text dropped when it is not valid; `min` or `max` ignored. Gates: as T2, with the workflow transition screens.

## T5. `DayRangeField`

**Branch:** `feat/day-range-field` · Depends on: T4 · Status: todo

Seams:

- `src/shared/components/fields/day-range-field.tsx`: `DayRangeField` with `id`, `label`, `from`, `to`, `onChange: (range: DayRange) => void`, `min`, `max`, `disabled`, `className`. Two `DayField`s in a group with a label.
- `audit-log-filter-fields.tsx`: `DateRangeFilterFields` uses it on both pages. It changes both parameters in one `update` and removes `page`; `setFilter` can change only one.

Main behaviors:

1. Typing `17.12.2026` in "From" -> no navigation while typing, one on blur, with `from=2026-12-17` and no `page`.
2. Clearing an end removes its parameter. One end alone is allowed.
3. "From" after "To" -> `The first day is after the last one`, linked by `aria-describedby`; no navigation.
4. The URL `?from=2026-03-31&to=2026-03-01` opened by hand -> an empty list and the same text.
5. A half-typed date -> an error and no navigation.
6. 360 px -> the two ends stand one under the other.

Mutations: navigation on every change; the ends swapped in silence; `page` kept; the check of the order removed. Gates: as T2. The existing tests that send a `change` event to the native inputs are rewritten.

## T6. Skill, router, documentation, ADR

**Branch:** `docs/select-and-days` · Depends on: T3, T5 · Status: todo

- Skill `gato-new-module`: a select in a form and in a filter, the search route with its checks in order, `readDayRange` in a list, `@db.Date` with both helpers, and the option limit measured in T2.
- `AGENTS.md`: the "Dates and timezone" row, and a row for the select. Instruction budget tests limit the size; do not run prettier on this file.
- One ADR with the next free number, for D2 (the calendar library) and D3 (a day is a text), with row 1 of the first table.
- Documentation pages in the `gatojs-docs` repository, in a separate pull request.
- Follow-up to file, not to fix here: `formatDateTime` shows the locale's own calendar (row 8).

Gates: `npm run verify` (it has tests of the skills, the router and the paths they name); the `gato-code-review` skill.
