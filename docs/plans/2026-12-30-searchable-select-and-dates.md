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

Versions: `core` next free minor; `audit-logs` next minor, `requiresCore` = T3 core; `uploads` next patch, `requiresCore` = T3 core (not in the table of versions: it loses a helper that moves to core). No new dependency, no migration.

### Settled here

| Question | Decision | Reason |
| --- | --- | --- |
| Does `readOrgContextForApi` move to core? | Yes, with its result type. `uploads` imports it from core and its own file goes | A module must not import another one, and two copies of a session check would drift apart |
| Where is the logic of the search (delay, order, abort)? | In `src/shared/lib/options/option-search.ts`, without React | Stryker covers `src/shared/lib/**/*.ts`, but neither `src/shared/components` nor `src/shared/hooks` |
| When is the older search aborted? | At the key that changes the text, not 250 ms later | Otherwise an answer to the older text can arrive during the delay |
| What does Enter do while the list still shows options for an older text? | Nothing: no choice, no submit | The old options stay and `autoHighlight` marks the first one, so Enter would choose a wrong person |
| What stays in the list after an error? | No options, only the message and the button | The old options belong to another text |
| How does a keyboard user try again? | Enter in the field, besides the button | Focus stays in the input |
| Which label wins in `search` mode? | `selected` or the option the person picked, never the results | A newer name in the results changes the chosen object, and Base UI then resets the text being typed (found in T2) |
| What does the field show for an unknown id in the URL? | The id itself, as T2 does for an unknown action | The filter is active and can be cleared; the text is the same for an unknown id and for one of another organization |
| Is the user filter hidden when there are no actors? | No, it is always shown | The page no longer knows whether there are any |

### Seams

- `src/shared/lib/options/option-page.ts` (new):
  - `export const OPTIONS_LIMIT = 20`
  - `export const OPTIONS_TO_READ = 21`: the `take` of a query.
  - `export interface OptionPage { options: SelectOption[]; hasMore: boolean }`
  - `export type SearchOptions = (query: string, signal: AbortSignal) => Promise<OptionPage>`
  - `export function toOptionPage(rows: readonly SelectOption[]): OptionPage`
- `src/shared/lib/options/read-options-query.ts` (new, `import "server-only"`): `export function readOptionsQuery(request: Request): string | undefined`. The parameter `query` through `valueOrUndefined(textSchema, …)` from `list-params.ts`.
- `src/shared/lib/options/fetch-options.ts` (new, for the browser, no `zod`): `export function fetchOptions(path: string): SearchOptions`. It calls `fetch(url, { signal, redirect: "error", headers: { Accept: "application/json" } })`.
- `src/shared/lib/options/option-search.ts` (new, no React):

  ```ts
  export const SEARCH_DELAY_MS = 250;
  export interface OptionSearchState {
    phase: "searching" | "ready" | "failed";
    options: readonly SelectOption[];
    hasMore: boolean;
  }
  export interface OptionSearch {
    state: () => OptionSearchState;
    subscribe: (listener: () => void) => () => void;
    open: (search: SearchOptions, text: string) => void;
    type: (search: SearchOptions, text: string) => void;
    retry: (search: SearchOptions) => void;
    close: () => void;
  }
  export function createOptionSearch(): OptionSearch;
  ```

  `state()` returns the same object until something changes, so the component can use `useSyncExternalStore`. The component creates one per field and calls `close()` when it unmounts.
- `src/shared/components/fields/searchable-select.tsx`: the props become a union. All other props of T2 stay.

  ```ts
  interface SearchableSelectBaseProps { /* the props of T2 without `options` */ }
  export interface SelectFromPageProps extends SearchableSelectBaseProps {
    options: readonly SelectOption[];
    search?: undefined;
  }
  export interface SelectFromServerProps extends SearchableSelectBaseProps {
    search: SearchOptions;
    options?: undefined;
  }
  export type SearchableSelectProps = SelectFromPageProps | SelectFromServerProps;
  ```

- `src/components/ui/combobox.tsx`: adds and exports `ComboboxStatus` (`data-slot="combobox-status"`), styled as `ComboboxEmpty`.
- `src/shared/lib/auth/api-org-context.ts` (moved from `src/features/uploads/services/api-org-context.ts`, behavior unchanged):
  - `export type ApiOrgContextResult = { ok: true; context: OrgContext } | { ok: false; status: 401 | 403 }` (leaves `upload.types.ts`)
  - `export async function readOrgContextForApi(): Promise<ApiOrgContextResult>`
  - Importers to change: `src/app/api/uploads/route.ts`, `src/features/uploads/services/read-upload.ts`, `src/features/uploads/services/commands/create-upload.ts`.
- `src/features/audit-logs/services/queries/audit-log-actor-queries.ts` (new, `import "server-only"`). Both functions call `requireModuleAccess("audit-logs")` first, because `server-entrypoints-guard.test.ts` requires a guard in every query:
  - `export async function searchAuditLogActorsQuery(search: string | undefined): Promise<OptionPage>`. `prisma.user.findMany` with `where: { auditLogs: { some: { organizationId } }, name: containsText(search) }` (no `name` filter without `search`), `orderBy: [{ name: "asc" }, { id: "asc" }]`, `take: OPTIONS_TO_READ`, `select` of `id` and `name`; the option is `{ value: id, label: name }`.
  - `export async function findAuditLogActorQuery(userId: string | undefined): Promise<SelectOption | null>`, with the same organization filter. `undefined` gives `null` without a query.
- `listAuditLogActorsQuery` and `AuditLogActorOption` are deleted.
- `src/app/api/audit-logs/actors/route.ts` (new): `export async function GET(request: Request): Promise<Response>`, `runtime = "nodejs"`. In this order:

  | Step | Answer when it fails |
  | --- | --- |
  | `isModuleEnabled("audit-logs")` | `404`, no body |
  | `readOrgContextForApi()` | `401` `{ "error": "unauthorized" }` without a session or for a suspended account; `403` `{ "error": "forbidden" }` without an active organization |
  | `checkModuleAccess("audit-logs")` | `403` `{ "error": "forbidden" }` |
  | `runInRequestOrganization(context, () => searchAuditLogActorsQuery(readOptionsQuery(request)))` | `200` with the `OptionPage` as JSON |

  Every answer has `Cache-Control: private, no-store`, because the names are personal data. An error of the database is not caught.
- `gato/modules/audit-logs.json`: `src/app/api/audit-logs/**` joins `files`.
- `src/app/[locale]/(app)/audit-log/page.tsx`: parses the filters once and calls `findAuditLogActorQuery(filters.userId)` next to `listAuditLogsQuery`. The accounts tab calls neither.
- `AuditLogView`: `selectedActor: SelectOption | null` replaces `actors`. The user filter is a `SearchableSelect` with `id="audit-log-user"`, `value={filters.userId ?? null}`, `selected={selectedActor}`, `placeholder={t("all")}`, `search={fetchOptions("/api/audit-logs/actors")}` (one function made outside the component) and `onChange={(value) => setFilter("userId", value)}`.
- `audit-log-filter-fields.tsx` stops exporting `FILTER_ALL`: nothing in the module uses it any more. `use-list-url-params.ts` keeps it.
- Messages in `common`: `select-searching`, `select-more`, `select-error`, `select-retry`, with the texts of the table.

How the component uses them:

- In `search` mode the root gets `items={state.options}` and `filter={null}`; the label comes from `chosenOption(current, [], labelled)`.
- Opening calls `open`: with the typed text when typing opened the list, otherwise with `""`. The text of the chosen label is never a query.
- Only a change by the person calls `type` (reason `input-change`), and only when the list is open. Clear in an open list calls `open` with `""`. Changes that Base UI makes itself (after a choice, on blur, on close) start nothing.
- One `ComboboxStatus`, below the list and always mounted while the list is open, holds `Searching…`, `Type more to narrow the list` or the error. `ComboboxEmpty` has its text only when `phase` is `ready`; without this rule it says `Nothing found` before the first answer.
- The `Try again` button is outside the status element and keeps the focus in the input (`onMouseDown` prevented, as Base UI does for Clear).
- While the list is open and `phase` is not `ready`, Enter calls `preventDefault()` and `preventBaseUIHandler()`; in `failed` it also retries.
- The input has `maxLength={MAX_SEARCH_LENGTH}` in `search` mode. The server ignores a longer text and would answer with the unfiltered first page.
- With `options` nothing changes, and there is no `ComboboxStatus`.

### Tests (`test-writer`)

New:

- `src/shared/lib/options/__tests__/{option-page,read-options-query,fetch-options,option-search}.test.ts`
- `src/shared/components/fields/__tests__/searchable-select-search.test.tsx`
- `src/app/api/audit-logs/actors/__tests__/route.test.ts` and `route.integration.test.ts` (model: `src/app/api/uploads/__tests__/route-request-scope.integration.test.ts`, with `requestTenantGuard: "error"`)
- `src/features/audit-logs/services/queries/__tests__/audit-log-actor-queries.integration.test.ts`

Existing tests that change:

| File | Change |
| --- | --- |
| `src/shared/components/fields/__tests__/searchable-select.test.tsx` | types only: `Partial<SelectFromPageProps>`; every case stays |
| `src/features/audit-logs/components/__tests__/audit-log-view-user-filter.test.tsx` | Behaviors 37 to 40 |
| `audit-log-view-action-filter.test.tsx` (same folder) | `actors` prop; `getByRole("combobox")` needs `{ name: "Action" }`, since the user filter is now always there |
| `audit-log-view.test.tsx`, `audit-log-view-{labels,mcp-channel,system-channel,timezone,impersonation}.test.tsx` | `actors={…}` becomes `selectedActor={null}` |
| `src/app/[locale]/(app)/audit-log/__tests__/page.test.tsx` | mocks `audit-log-actor-queries` |
| `src/features/audit-logs/services/queries/__tests__/audit-log-queries.integration.test.ts` | the five tests of `listAuditLogActorsQuery` move to the new file |
| `src/features/uploads/services/__tests__/api-org-context.test.ts` | moves to `src/shared/lib/auth/__tests__/`, every case kept |
| `src/app/api/uploads/__tests__/route.test.ts`, `route-module-disabled.test.ts`; `src/features/uploads/services/commands/__tests__/create-upload.test.ts`, `create-upload-event.test.ts`, `create-upload-module-disabled.test.ts` | the path of `api-org-context` |
| `scripts/gato/__tests__/session-reads-are-shared.test.ts` | the path in `DIRECT_READERS` |
| `scripts/gato/__tests__/tenant-guard-entrypoints.test.ts` | "exactly eight" becomes nine; `src/app/api/audit-logs/actors/route.ts#GET …` comes before the `uploads` routes |
| `auth-customization-release`, `rbac-custom-roles-release`, `user-events-release` in `scripts/gato/__tests__/` | also the version of `uploads`; `user-events-release` also its `requiresCore` |
| `e2e/core-auth.spec.ts` | Behavior 41 is added |

Notes for the test writer: Base UI adds an invisible `\u2060` to the first text of a status element for 200 ms, so wait for exact texts with `findBy…`. `ComboboxStatus` and `ComboboxEmpty` both have `role="status"`: find the text, then check `closest('[role="status"]')`. In component tests give `search` as a `vi.fn()` and answer with `Promise.withResolvers()`; use fake timers with `userEvent.setup({ advanceTimers: vi.advanceTimersByTime })`.

### Behaviors

**`toOptionPage`**

1. 21 rows with the values `1` to `21` -> `options` has 20 rows, the last is `20`; `hasMore: true`.
2. 20 rows -> 20 options, `hasMore: false`. `[]` -> `{ options: [], hasMore: false }`. `OPTIONS_LIMIT` is `20`, `OPTIONS_TO_READ` is `21`.

**`readOptionsQuery`**, for `http://localhost/api/x` with:

3. `?query=%20ann%20` -> `"ann"`. `?query=50%25` -> `"50%"`. 200 letters `a` -> the same 200 letters.
4. No parameter, `?query=`, `?query=%20`, 201 letters `a`, `?query=a%00b` and `?search=ann` -> `undefined`.

**`fetchOptions`**, with a mocked `fetch`

5. `fetchOptions("/api/x")("ann", signal)` -> one call of `/api/x?query=ann` with the same `signal` and `redirect: "error"`; the answer `{ options: [{ value: "1", label: "Ann" }], hasMore: false }` is returned as it is.
6. `"Łódź & co"` -> `/api/x?query=%C5%81%C3%B3d%C5%BA+%26+co`. `""` -> `/api/x`. The path `/api/x?kind=a` with `"ann"` -> `/api/x?kind=a&query=ann`; with `""` -> `/api/x?kind=a`.
7. Status 401, 403, 404 or 500 -> rejects with an `Error`, `Options request failed: 403` (the status of the answer), also when the body has the right shape.
8. A 200 with `[]`, `null`, `{}`, `{ "options": [] }`, `{ "options": {}, "hasMore": false }`, `{ "options": [], "hasMore": "no" }`, `{ "options": [{ "value": 1, "label": "Ann" }], "hasMore": false }`, `{ "options": [{ "value": "1" }], "hasMore": false }` or `{ "options": [null], "hasMore": false }` -> rejects with `Options response has another shape`.
9. A body that is not JSON, a network error and an aborted signal -> rejects.

**`createOptionSearch`**, with fake timers. `ANN` is `{ value: "1", label: "Ann" }`, `ADA` is `{ value: "2", label: "Ada" }`.

10. New -> `state()` is `{ phase: "ready", options: [], hasMore: false }`.
11. `open(search, "")` -> `search` is called at once with `""` and a signal that is not aborted; `phase` `searching`, `options` `[]`. The answer `{ options: [ADA, ANN], hasMore: true }` -> `{ phase: "ready", options: [ADA, ANN], hasMore: true }`.
12. After 11: `type("a")`, 100 ms, `type("an")`, 100 ms, `type("ann")` -> `phase` is `searching` from the first key and `options` stay `[ADA, ANN]`. 249 ms after the last key `search` has 1 call; at 250 ms it has 2, the second with `"ann"`.
13. `type(" ann ")` -> searches `"ann"`. Then `type("ann ")` while `ann` is searched or answered -> no new search, no abort, the same `state()`.
14. The search for `an` runs, then `type("ann")` -> the signal of `an` is aborted at once. The late answer for `an`, before or after the answer for `ann`, changes nothing; the answer for `ann` is shown. A late rejection for `an` does not give `failed`.
15. A rejection of the newest search -> `{ phase: "failed", options: [], hasMore: false }`. `retry` -> at once one search with the same text, `phase` `searching`; its answer gives `ready`. After a failure of `ann`, `type("ann")` changes nothing, `type("an")` searches after 250 ms.
16. `close()` while a search runs -> its signal is aborted and its answer is ignored; `options` stay as they are. `close()` during the delay -> no search follows.
17. `open` after `close` -> `options` `[]` and `searching` at once.
18. `subscribe` -> the listener is called when the state changes, and not after it is unsubscribed. Without a change `state()` returns the same object.

**`SearchableSelect` with `search`**. Label: Person. Locale `en`, unless said.

19. Rendered closed -> `search` is not called. A click -> one call with `""`, the status `Searching…` (`pl`: `Szukam…`), no `Nothing found`. After the answer `Ada`, `Ann` -> two options in this order, no status text.
20. `value="1"`, `selected={{ value: "1", label: "Ann" }}`, click -> the query is `""`, not `Ann`; the input shows `Ann`; the option `Ann` has `aria-selected="true"`.
21. Tab to the closed, empty field and type `a` -> the list opens with one search, `"a"`, without a delay and without a search for `""`. Typing `nn` within 250 ms -> one more search, `"ann"`.
22. The answer to `xyz` is the option `Ann` -> `Ann` is shown: the browser does not filter again.
23. `hasMore: true` -> `Type more to narrow the list` (`pl`: `Wpisz więcej, aby zawęzić listę`) after the options; `false` -> no such text. An answer without options -> `Nothing found`.
24. A failed search -> `The list could not be loaded` (`pl`: `Nie udało się wczytać listy`) in an element with `role="status"`, a button `Try again` (`pl`: `Spróbuj ponownie`), no options, no `Nothing found`. The value of the field stays; `onChange` is not called.
25. A click on `Try again` -> a search with the same text; the list stays open and the input keeps the focus. Enter in the input after a failure does the same and does not submit the form.
26. With options for `""` on the screen: type `ann` and press Enter before the answer -> no `onChange`, no submit, the list stays open. After the answer `Ann`, Enter -> `onChange("1")` once, the input shows `Ann`. A second Enter submits the form once.
27. A click on an old option while the status is `Searching…` -> that option is chosen.
28. Click, the answer `Ada`, `Ann`, Arrow Down twice, Enter -> `onChange("1")`. After the choice no search starts.
29. `value="1"` with `selected` Ann; open, the answer is `Ada`, `Ann`; close with Escape; open again, the answer is `Ann`, `Ada`; Enter -> `onChange` is never called with `"2"`, and the field shows `Ann`.
30. `value="1"`, `selected` `Old name`; type `x` over the text; the answer has `{ value: "1", label: "New name" }` -> the input still shows `x`. Leaving the field -> `Old name`.
31. After a choice from the results the next search does not contain the option -> the field still shows its label after it is left.
32. The page renders again with a new `search` function while the list is open -> no new search. The next key uses the new function.
33. Escape, Tab or a choice while a search runs -> its signal is aborted. Unmounting the field -> aborted too, and no search follows after a pending delay.
34. `disabled` or `readOnly` -> click, typing and arrows call no `search`. Deleting the whole text of a closed field -> `onChange(null)`, no search. `Clear` in an open list -> `onChange(null)` and a search with `""`.
35. The input has `maxlength="200"` with `search`, and no `maxlength` with `options`.

**Route `GET /api/audit-logs/actors`** (unit; module registry, session and query mocked, the role rule not mocked)

36. In this order, and the query is called only for `200`:

| Request | Answer |
| --- | --- |
| module off, also without a session | `404`, empty body; the session is not read |
| no session; a suspended account | `401`, `{ "error": "unauthorized" }`, no `Location` header |
| a session without an active organization | `403`, `{ "error": "forbidden" }` |
| role `member` | `403`, `{ "error": "forbidden" }` |
| role `admin`, `owner`; a superadmin in service mode without a confirmation | `200` and the `OptionPage` |
| `?query=%20ann%20` | the query gets `"ann"`; with 201 letters it gets `undefined` |
| any of the above | `Cache-Control` is `private, no-store` |

**Audit log page**

37. Without a user in the URL -> the combobox `Actor` (`pl`: `Autor`) is empty with the placeholder `All` (`pl`: `Wszystkie`), also when the organization has no entries. With `selectedActor` `Alan Turing` -> the value `Alan Turing`.
38. `userId` in the URL and `selectedActor={null}` -> the field shows the id, and there is a `Clear` button.
39. With `page=3`, choosing `Ada Lovelace` with the id `01a27925-0900-7000-8000-000000000001` -> one navigation, to `userId=01a27925-0900-7000-8000-000000000001` without `page`. `Clear` -> one navigation without `userId` and `page`.
40. Opening the list requests `/api/audit-logs/actors`; the page itself makes no such request before.
41. Playwright, keyboard only, as the first administrator on `/audit-log`: Tab to the field `Actor`, type the first three letters of the own name, wait for the option, Enter -> the URL has `userId`, the field shows the name, the table has rows. After a reload the field shows the same name.

**Queries on the database** (integration). Organizations A and B.

42. A has an actor `Ann` and B has another actor `Ann`. A search for `ann` from A -> only the id of A's actor. The same through the route.
43. `findAuditLogActorQuery` from A: the id of A's actor -> `{ value: id, label: "Ann" }`; the id of B's actor -> `null`; an id that does not exist -> `null`; a member of A without an entry -> `null`. `undefined` -> `null`, and `prisma.user` is not called.
44. An actor with entries in A and B -> found from both, once each. Several entries of one person -> one option. An entry without a user -> nothing.
45. Names `100% Ann`, `100 Ann`, `a_b`, `axb`: `%` -> only `100% Ann`; `_` -> only `a_b`. `ANN` finds `Ann`.
46. 21 actors `Person 01` to `Person 21`, created in the reverse order -> 20 options, `Person 01` to `Person 20`, `hasMore: true`. With 20 actors -> `hasMore: false`. `undefined` lists all of them.
47. A `member` -> both queries reject with `NEXT_NOT_FOUND`, and `prisma.user.findMany` is not called.

### Mutations to kill

By Stryker (`option-page.ts`, `read-options-query.ts`, `fetch-options.ts`, `option-search.ts`, `api-org-context.ts`, `audit-log-actor-queries.ts`, `route.ts`):

- The `organizationId` filter removed from the search -> 42; from the name of the actor -> 43.
- `take` 20 instead of 21, `>` turned into `>=` -> 1, 2 and 46.
- `containsText` replaced by a plain `contains` -> 45. The second key of `orderBy` removed -> two actors with one name must come in the order of their ids (add to 46).
- The module check removed or moved after the session -> 36. The session check removed (a redirect instead of `401`) -> 36. `checkModuleAccess` removed -> 36 (`member`).
- `runInRequestOrganization` removed -> `tenant-guard-entrypoints` and 42 with `requestTenantGuard: "error"`.
- `redirect: "error"` removed -> 5. The status check removed -> 7. Any part of the shape check removed -> 8.
- The abort at a new key removed, or the check that an answer belongs to the newest search removed -> 14. The timer not cleared -> 12 and 16. 250 changed -> 12.
- The comparison with the current text removed -> 13. The options emptied at a new key -> 12, kept after a failure -> 15.

By hand, `searchable-select.tsx` and `audit-log-view.tsx`:

- `filter={null}` removed -> 22. The Enter rule removed -> 26. `Nothing found` without the `ready` check -> 19 and 24.
- The label taken from the results -> 30. The chosen label used as the query -> 20.
- A search started for changes that Base UI makes itself -> 28. `close()` not called on unmount -> 33.
- `selected` not passed by `AuditLogView` -> 37.

`src/shared/lib/options/` joins the critical list in `mutation-gate.json` with two `allowed` entries (approved on 2026-12-30). `src/shared/lib/auth/` and `src/features/audit-logs/services/` are on it already, so the moved helper and the new queries allow no survivor.

Gates: `npm run verify`; `npm run test:integration` with this worktree's own `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL`; `npm run test:e2e` (`core-auth`); `npm run test:mutation:task` on the seven files above, and the list by hand; `npm run test:mutation:gate`; the `gato-code-review` and `gato-security-review` skills; `gato-ui-screenshots`: `/en/audit-log` with the user list searching, with `Type more…`, with nothing found and with the error, light and dark, desktop and 360 px. Try once with a screen reader that `Searching…` and the error are read, or say in the pull request that nobody did.

Known cost, not part of this task: React's `cache` is not expected to work in a route handler, so one search reads the session about four times (`readOrgContextForApi` twice, `checkModuleAccess`, the guard of the query). Measure it once with the dev console and write the number in the pull request.

## T4. `Calendar` and `DayField`

**Branch:** `feat/day-field` · Depends on: T1 · Status: todo

Versions: `core` next free minor; `workflows` next minor, `requiresCore` = T4 core. New dependency: `react-day-picker` `^10.0.3` in `package.json`, `package-lock.json` and `gato/modules/core.json`. It brings `@date-fns/tz` `^1.5.0` and uses `date-fns` `^4.1.0`, which we have. Rebase before the install, because a dependency update is open for the same files.

### Settled here

| Question | Decision | Reason |
| --- | --- | --- |
| How does a day become a `Date` without moving? | `dayToDateColumn` in, `dateColumnToDay` out, `timeZone="UTC"` on `DayPicker` | With that prop the library computes and compares in UTC. Its `TZDate` ends with `+00:00` instead of `Z`, and `dateColumnToDay` reads only the first ten characters |
| Who knows about `Date`? | Only `components/ui/calendar.tsx`; its props are texts | The spec wants a later change of the library to touch this file only |
| A click on the chosen day | Keeps it and closes the calendar | Without `required` the library **clears** the value there |
| Short weekday names | One letter (`narrow`), with the full name as the label | `niedz.` or the Thai and Arabic names do not fit in 32 px |
| Numbers in the grid | `Intl.NumberFormat`, not the `day` of a date format | `Intl.DateTimeFormat("ja", { day: "numeric" })` gives `4日` |
| First and last month | `0100-01` and `9999-12`, or the months of `min` and `max` | Outside of them `isCalendarDay` is false and the conversion throws |
| Focus when the calendar opens | `initialFocus={false}` on the popup, `autoFocus` on the calendar | By default the popover focuses its first button, `Previous month` |
| The code of the calendar does not load (offline, new release) | The popup says `Connection error. Please try again.` (existing key `errors.connection`); typing still works | `React.lazy` would throw into the page's error boundary, so the field loads it with a plain `import()` and keeps the error itself |
| When does typing call `onChange`? | Only on blur and Enter, and only when the value changes | A list filter must not load a page at every key |
| Does Enter still submit the form? | Yes, after the value is given | A native date field does the same |
| The page is slow to give the new `value` back | The field shows the last value it gave until `value` changes, as T2 does | T5 needs it: a filter in the URL is late |
| What is the example in `day-invalid`? | December 31 of the current year in the typed form | 31 can only be a day, so the order is clear |

### Seams

- `src/shared/lib/timezone/first-weekday.ts` (new): `export function firstWeekday(locale: string): 0 | 1 | 2 | 3 | 4 | 5 | 6`; 0 is Sunday. From `getWeekInfo().firstDay` (1 to 7), else the property `weekInfo.firstDay` (Node 22, older Chromium), otherwise `1`. TypeScript 5.9 has no type for it, so the file declares the one it needs.
- `src/shared/lib/timezone/calendar-texts.ts` (new). All use the Gregorian calendar, UTC and the digits of the locale; an invalid day throws `RangeError`, as in T1:
  - `export function fullDayText(day: string, locale: string): string` (`dateStyle: "full"`)
  - `export function monthText(day: string, locale: string): string` (`month: "long"`, `year: "numeric"`)
  - `export function weekdayText(day: string, locale: string, style: "long" | "narrow"): string`
  - `export function dayNumberText(day: string, locale: string): string`
- `src/shared/lib/timezone/typed-day.ts`, added to it:
  - `export function shownDay(value: string, locale: string): string`: `formatTypedDay` for a real day, any other text unchanged.
  - `export function enteredDay(text: string, locale: string): string`: the day for a readable text, `""` for an empty text or spaces only, any other text unchanged.
  - `export function typedDayExample(today: string, locale: string): string`
- `src/shared/lib/timezone/index.ts`: exports all of the above.
- `src/components/ui/calendar.tsx` (new, `"use client"`), from the shadcn `base-nova` file. Changes against it: `cn` from `@/shared/lib/utils`, icons from `lucide-react`, no `cn-*` helper classes, no `rtl:` classes, no `data-day` on the button (the cell has it as `YYYY-MM-DD`), no month dropdowns, no week numbers. It does not import the library's stylesheet.

  ```ts
  export interface CalendarProps {
    value: string | null;
    today: string;
    locale: string;
    min?: string;
    max?: string;
    previousMonthLabel: string;
    nextMonthLabel: string;
    onChoose: (day: string) => void;
    autoFocus?: boolean;
    className?: string;
  }
  export function Calendar(props: CalendarProps): JSX.Element;
  ```

  `DayPicker` gets `mode="single"`, `required`, `timeZone="UTC"`, `lang={locale}` (its default is `en-US`, and a screen reader would read Polish days in English), `weekStartsOn`, `showOutsideDays`, `defaultMonth` = the value or today, `today`, `startMonth`, `endMonth`, `disabled` from `min` and `max`, all texts through `formatters` (`formatCaption`, `formatWeekdayName`, `formatDay`) and `labels` (`labelGrid`, `labelWeekday`, `labelDayButton`, `labelPrevious`, `labelNext`). The day button has `aria-current="date"` for today.
- `src/shared/components/fields/day-field.tsx` (new, `"use client"`):

  ```ts
  export interface DayFieldProps {
    id?: string;
    name?: string;
    value: string;
    onChange: (value: string) => void;
    onBlur?: () => void;
    min?: string;
    max?: string;
    disabled?: boolean;
    readOnly?: boolean;
    className?: string;
    ref?: Ref<HTMLInputElement>;
    "aria-label"?: string;
    "aria-required"?: boolean;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
  }
  export function DayField(props: DayFieldProps): JSX.Element;
  ```

- `src/features/workflows/components/transition-fields.tsx`: `DateControl` is a `Controller` with `DayField`, as `ChoiceControl`; `ref` and `onBlur` are passed on. `isHalfTyped` and `LAST_DAY` go.
- `src/features/workflows/components/field-values.ts`: for a date `isWithinLimits` is `isCalendarDay(text) && text >= FIRST_YEAR`. `FIRST_YEAR` stays.

How `DayField` works:

- `InputGroup` with `InputGroupInput` (`type="text"`, `autoComplete="off"`) and, in an `InputGroupAddon`, a calendar button that is the trigger of our `Popover`. The button is in the tab order after the input. Focus alone opens nothing.
- `id`, `ref` and the `aria-*` props go on the input. `onBlur` is called when the focus leaves the input, after `onChange`.
- With `name` there is a hidden input with the given value: the day or the typed text, never the shown form. With `disabled` it is disabled.
- With `readOnly` there is no calendar button and the text cannot be changed. With `disabled` both are disabled.
- A change of `value` to another value than the last given one replaces the shown text, also while the person types. A late `value` equal to the last given one does not.
- `min` and `max` disable days in the calendar and never refuse a typed day. A `min` or `max` that is not a real day is ignored.
- The popup has `role="dialog"` from Base UI and needs a name: new key `day-calendar`.
- `today` is `calendarDayInTimeZone(new Date(), useTimezone())`, read when the calendar opens.
- On touch screens the field and its button are 40 px high, and so are the days; with a mouse 32 px. The input has 16 px text on a phone.

Messages in `common`: the four `day-*` keys of T4 in the table, and one that the table lacks:

| Key | en | pl | Task |
| --- | --- | --- | --- |
| `day-calendar` | Calendar | Kalendarz | T4 |

`DayField` draws no error; the page does. A workflow transition shows `day-invalid` with the example for a text that is not a day (decided on 2026-12-30), and keeps `Check this value` for a real day before `FIRST_YEAR`. `fieldProblem` returns the key `day-invalid`, and the component adds the example from `typedDayExample(today, locale)`, with today in the organization's zone.

### Tests (`test-writer`)

New: `src/shared/lib/timezone/__tests__/{first-weekday,calendar-texts,shown-and-entered-day}.test.ts`, `src/components/ui/__tests__/calendar.test.tsx`, `src/shared/components/fields/__tests__/day-field.test.tsx`, `day-field-load-error.test.tsx` (its own file, because it mocks `@/components/ui/calendar`).

Existing tests that change:

| File | Change |
| --- | --- |
| `src/features/workflows/components/__tests__/transition-fields.test.tsx` | `type` is `text`, not `date`; "does not let a year have more than four digits" becomes Behavior 40; "a date that is only half typed" becomes Behavior 39, without the fake `validity`; `toHaveValue("2027-03-05")` becomes `03/05/2027` (after a refusal, a lost connection, a cancelled confirmation, a change of the page, and Escape while saving); "goes through the fields in their order" has the button `Open the calendar` after `Payment date` |
| `transition-dialog-guards.test.tsx` (same folder) | `toHaveValue("2027-03-05")` becomes `03/05/2027` in "keeps the dialog and the values". The tests of the year 1000 and of `readonly` stay |
| `field-values.test.ts` (same folder) | cases of Behavior 41 are added |
| `e2e/gato/requests.spec.ts` | `toHaveValue("2027-03-05")` becomes `03/05/2027`; Behaviors 42 to 44 are added |
| Release pins of the `core` version in `scripts/gato/__tests__/` | next number |

`transition-fields-fixture.ts` stays: `control()` finds the input by its label and `fillPayment` types `2027-03-05`, which every locale reads. The payload in every test stays `2027-03-05`.

Notes for the test writer: use `TestIntlProvider` and `TimezoneProvider`, and `focusLikeABrowser` for focus. Fix the clock with `vi.useFakeTimers({ toFake: ["Date"], now })`. The calendar loads after the click, so wait with `findByRole("grid")`. A cell is `role="gridcell"` and has `data-day="2026-03-04"` and `aria-selected`; the button in it has the full name of the day.

### Behaviors

**`firstWeekday`**

1. `en` `0`, `pl` `1`, `en-GB` `1`, `de` `1`, `pt-BR` `0`, `ja` `0`, `he` `0`, `ar` `6`, `fa` `6`.
2. With only `getWeekInfo` or only the property `weekInfo` -> `en` `0`, `pl` `1`, `ar` `6`. Without both (removed for the test) -> `1` for `en` and `pl`.

**`calendar-texts`** for `"2026-03-04"`

3. `fullDayText`: `en` `Wednesday, March 4, 2026`; `pl` `środa, 4 marca 2026`; `de` `Mittwoch, 4. März 2026`; `th` contains `2026` and not `2569`.
4. `monthText`: `en` `March 2026`; `pl` `marzec 2026`; `de` `März 2026`; `ja` `2026年3月`. `"9999-12-31"`, `en` -> `December 9999`.
5. `weekdayText`: `en` `Wednesday` and `W`; `pl` `środa` and `Ś`.
6. `dayNumberText`: `en` `4`; `ja` `4`; `fa` `۴`. `"2026-03-14"`, `fa` -> `۱۴`.
7. With `process.env.TZ` set to `America/New_York` and to `Pacific/Kiritimati` -> 3 to 5 give the same texts. `"2026-02-30"` -> all four throw `RangeError`, `Invalid calendar day: 2026-02-30`.

**`shownDay`, `enteredDay`, `typedDayExample`**

8. `shownDay`: `"2026-03-04"` -> `pl` `04.03.2026`, `en` `03/04/2026`. `"4.3.26"` -> `4.3.26`, `"2026-02-30"` -> `2026-02-30`, `""` -> `""`.
9. `enteredDay` in `pl`: `"4.3.2026"` -> `2026-03-04`; `""` and `"  "` -> `""`; `"4.3.26"` -> `4.3.26`; `" 31.02.2026 "` -> the same text with its spaces. `"3/4/2026"` -> `en` `2026-03-04`, `en-GB` `2026-04-03`.
10. `typedDayExample("2027-03-05", …)` -> `pl` `31.12.2027`; `en` `12/31/2027`; `sv` `2027-12-31`.

**`Calendar`** with `value="2026-03-04"`, `today="2026-03-10"`

11. `en` -> a grid named `March 2026`; the column headers have the text `S M T W T F S` and the names `Sunday` to `Saturday`; the first cell is `2026-03-01`. `pl` -> `marzec 2026`, `P W Ś C P S N`, `poniedziałek` to `niedziela`, the first cell `2026-02-23`. The root has `lang` `en` or `pl`.
12. Only the cell `2026-03-04` has `aria-selected="true"`. Only the button `Tuesday, March 10, 2026` has `aria-current="date"`. No name contains `Today` or `selected`.
13. A click on `Thursday, March 5, 2026` -> `onChoose("2026-03-05")` once. A click on the chosen day -> `onChoose("2026-03-04")`. A click on `Saturday, April 4, 2026`, a day of the next month -> `onChoose("2026-04-04")`.
14. With `TZ` `Pacific/Kiritimati`, `America/New_York` and `UTC` -> 12 and 13 give the same results.
15. From March 4, one key each, and the focus is on: Arrow Right `Thursday, March 5, 2026`; Arrow Down `Wednesday, March 11, 2026`; Page Down `Saturday, April 4, 2026`; Page Up `Wednesday, February 4, 2026`; Shift and Page Down `Thursday, March 4, 2027`; Shift and Page Up `Tuesday, March 4, 2025`; Home `Sunday, March 1, 2026` in `en`, `poniedziałek, 2 marca 2026` in `pl`; End `Saturday, March 7, 2026` in `en`, `niedziela, 8 marca 2026` in `pl`. Page Down from January 31, 2026 -> `Saturday, February 28, 2026`. None of these calls `onChoose`; then Enter or Space does, once.
16. The button `nextMonthLabel` -> the grid `April 2026`; the focus stays on the button; the text `April 2026` is in an element with `role="status"`; `onChoose` is not called. `previousMonthLabel` -> `February 2026`.
17. `min="2026-03-03"`, `max="2026-03-20"` -> the buttons of March 2 and 21 are disabled, those of 3 and 20 are not; a click on March 2 does nothing; both month buttons have `aria-disabled="true"`. Arrow Left from March 3 leaves the focus on March 3.
18. `value={null}` -> the month of `today` and the focus on it with `autoFocus`; no selected cell. `value={null}`, `min="2026-05-01"` -> `May 2026`.
19. `value="9999-12-31"` -> the button for the next month has `aria-disabled="true"`, and nothing throws.

**`DayField`: typing.** Label: Due date. Zone `Europe/Warsaw`.

20. `value="2026-03-04"` -> the input shows `03/04/2026` in `en` and `04.03.2026` in `pl`; with `name="due"`, `FormData` has `due` = `2026-03-04`. The same input text with `renderToString`.
21. `pl`, empty: typing `4.3.2026` -> no `onChange`. Leaving the field -> `onChange("2026-03-04")` once, then `onBlur`; the input shows `04.03.2026`. Entering and leaving again -> no second `onChange`.
22. The same with Enter -> `onChange("2026-03-04")` once and the form is submitted once; at that moment `FormData` has `due` = `2026-03-04`.
23. `2026-03-04` typed in `en` -> `03/04/2026`. `3/4/2026` -> `2026-03-04` in `en`, `2026-04-03` in `en-GB`.
24. `pl`, `4.3.26`, leaving -> `onChange("4.3.26")`, the text stays `4.3.26`, `FormData` has `4.3.26`. A page around it that checks `calendarDaySchema` shows `Wpisz datę, na przykład 31.12.2026`; in `en` `Enter a date such as 12/31/2026` (clock in 2026). `31.02.2026` -> given back unchanged, never March 3.
25. Deleting the whole text of a chosen day and leaving -> `onChange("")` once; `due` = `""`. Only spaces in an empty field -> no `onChange`, and the field becomes empty.
26. `value` stays `""` after `onChange("2026-03-04")` -> the field shows `03/04/2026`; then `value` becomes `"2026-03-04"` -> no second `onChange`. Typing `x` before that late `value` arrives -> the typed text stays.
27. The page sets another `value`, `"2026-05-06"`, while `3/4` is typed -> `05/06/2026`; leaving -> no `onChange`.
28. `max="2026-03-10"`, typing `3/20/2026` -> `onChange("2026-03-20")`.
29. `id`, `aria-label`, `aria-required`, `aria-invalid`, `aria-describedby` and `ref` reach the input. In a `Controller` with a required rule, submitting the empty field moves the focus to the input.

**`DayField`: the calendar**

30. Focus or a click in the input -> no dialog. The next Tab -> the button `Open the calendar` (`pl`: `Otwórz kalendarz`), with `aria-haspopup="dialog"` and `aria-expanded="false"`. Enter on it -> a dialog `Calendar` (`pl`: `Kalendarz`) with the buttons `Previous month` and `Next month` (`pl`: `Poprzedni miesiąc`, `Następny miesiąc`), and the focus is on the chosen day.
31. Enter on `Thursday, March 5, 2026` -> `onChange("2026-03-05")` once, the calendar closes, the input shows `03/05/2026`, the focus is on `Open the calendar`; the form is not submitted. The chosen day again -> it closes, no `onChange`.
32. Escape in the calendar -> it closes, no `onChange`, the focus is on the button. Inside our `Dialog` the dialog stays; the next Escape closes it.
33. Typing `4.3.2026` in `pl` and clicking the calendar button -> `onChange("2026-03-04")` first; the calendar shows `marzec 2026` with that day chosen. With `4.3.26` -> the month of today, no chosen day, and the text stays.
34. The clock at `2026-03-04T12:00:00Z`, `TZ=Pacific/Kiritimati` (March 5 there), the organization in `America/New_York` -> today is `Wednesday, March 4, 2026`. At `2026-03-04T23:30:00Z`, `TZ=America/New_York`, the organization in `Asia/Tokyo` -> `Thursday, March 5, 2026`.
35. `min` and `max` disable days as in 17. `min="4.3.26"` -> no disabled day, no error.
36. `readOnly` -> typing changes nothing, no calendar button, `due` is in `FormData`. `disabled` -> the input and the button are disabled, `due` is not in `FormData`.
37. The import of the calendar fails -> the dialog shows `Connection error. Please try again.` in an element with `role="alert"`; the page stays; Escape closes it; typing a date still works.

**Workflow transitions** (`en`)

38. The payment date typed as `3/5/2027` and as `2027-03-05` -> `values.paidOn` is `2027-03-05`. Chosen in the calendar -> the same. An empty optional date -> no key.
39. `3/5/27` in an optional and in a required date -> `Enter a date such as 12/31/2027` at the field (clock in 2027), no `This field is required`, the text stays, `action` is not called. After correcting it to `3/5/2027` the action gets `2027-03-05`. An empty required date -> `This field is required`, and the focus is on the input.
40. `3/5/20270` -> `Enter a date such as 12/31/2027`. `0999-12-31` -> `Check this value`; `1000-01-01` -> sent.
41. `fieldProblem` for an optional date in `en`: `"2027-02-30"`, `"3/5/27"`, `"zzzz"`, `"2027"` -> `"day-invalid"`; `"0999-12-31"` -> `"field-invalid"`; `"1000-01-01"` and `"2027-03-05"` -> `undefined`. A required date with `"  "` -> `"field-required"`.

**End to end** (`e2e/gato/requests.spec.ts`)

42. Contexts with `timezoneId` `Pacific/Kiritimati` and `America/New_York`: type `2026-03-04` in the payment date, open the calendar, click `Wednesday, March 4, 2026` -> `03/04/2026`; then `Thursday, March 5, 2026` -> `03/05/2026`. The first one saves the payment -> the history says `Payment date: Mar 5, 2026`.
43. By keyboard only: Tab to the calendar button, Enter, Arrow Right, Enter -> the next day is in the field and the focus is on the button.
44. No JavaScript response before the first opening contains `rdp-` (the class names of the library), and one after it does. The console has no `Content Security Policy` message. At 360 px the whole calendar is inside the screen.

### Mutations to kill

By Stryker:

- `% 7` or the fallback changed in `firstWeekday` -> 1 and 2.
- `timeZone: "UTC"` removed in `calendar-texts.ts` -> 7; `calendar: "gregory"` removed -> 3 (`th`).
- The check of a real day removed in `shownDay` -> 8. `trim` removed, or the text trimmed when it is given back, in `enteredDay` -> 9.
- `isCalendarDay` removed in `isWithinLimits` -> 41 (`zzzz`, `2027-02-30`); `FIRST_YEAR` removed -> 40 and 41. (`src/features/workflows/components` is not in Stryker's `mutate`, so do this one by hand.)

By hand, `calendar.tsx`, `day-field.tsx` and `transition-fields.tsx`:

- `timeZone="UTC"` removed, or the day built from local parts -> 14 and 42.
- `required` removed -> 13 and 31 (the chosen day is cleared). `lang` removed -> 11. `labelDayButton` removed -> 12.
- `today` from the browser's day -> 34. `min`, `max` or a boundary off by one -> 17. `endMonth` removed -> 19.
- An invalid text dropped -> 24. `onChange` at every key -> 21. The comparison with the last value removed -> 21 and 26. Enter ignored -> 22.
- `initialFocus={false}` removed -> 30. The hidden input holds the shown form -> 20.
- `ref` not passed by `DateControl` -> 39.

`src/shared/lib/timezone/` and `src/features/workflows/` are on the critical list: no survivor without an `allowed` entry, and only a human adds one.

Gates: `npm run verify`; `npm run test:integration` for `workflows`; the GatoJS e2e run that has `requests.spec.ts`, and `csp.spec.ts`; `npm run test:mutation:task -- src/shared/lib/timezone/first-weekday.ts,src/shared/lib/timezone/calendar-texts.ts,src/shared/lib/timezone/typed-day.ts` and the list by hand; `npm run test:mutation:gate`; the `gato-code-review` skill; `gato-ui-screenshots`: the payment dialog with the field empty, chosen and wrong, and with the open calendar, light and dark, desktop and 360 px. Check in the screenshots that today and the chosen day differ by more than colour. Read a day and a month change once with a screen reader, or say in the pull request that nobody did.

## T5. `DayRangeField`

**Branch:** `feat/day-range-field` · Depends on: T4 · Status: todo

Versions: `core` next free minor; `audit-logs` next minor, `requiresCore` = T5 core. No new dependency, no migration.

### Settled here

| Question | Decision | Reason |
| --- | --- | --- |
| Where is it used? | In list filters only. A form uses two `DayField`s and checks the order in its schema | The field keeps a wrong range to itself, so a form would send the older range without a word |
| `min`, `max`, `disabled` | Left out | No filter needs them; they can be added later without a change for anyone |
| When is `onChange` called? | When both ends are a day or empty, the first is not after the last, and the pair differs from the last one given | One navigation for one change, and none for a mistake |
| One end is wrong and the person corrects the other | Nothing is given until both are right; then both go in one call | The list never shows half of what the fields say |
| Does the calendar of one end disable days beyond the other end? | No | Moving a range forward starts with a "From" after the old "To"; a blocked day would not say why |
| Does the calendar mark the range? | Yes, the days from the first to the last, both included, when both are real days in order | D8 |
| Labels | "From" and "To" are visible; the name of the group is for screen readers only (`aria-label`) | The filter bar has one row of labels |
| Where is the error? | One text under both ends. A text that is not a day comes before the order | Two messages at once would not fit in the filter bar |
| The page changes one end while the other holds a refused day | Both ends show the values of the page. A changed end that equals the last given value is only late and changes nothing | The field must not show a range that the list does not use |
| "Clear filters" with a wrong date in the field | It empties the field too | The URL does not have the wrong date, so without a change of the URL the field would stay as it is |

### Seams

- `src/shared/lib/list/day-range.ts`: re-exports the type `DayRange` of `src/shared/lib/timezone` (one type, not two with the same name). The file imports `zod`, so client components import only the type.
- `src/shared/components/fields/day-range-field.tsx` (new, `"use client"`):

  ```ts
  export interface DayRangeFieldProps {
    id: string;
    label: string;
    from: string | undefined;
    to: string | undefined;
    onChange: (range: DayRange) => void;
    className?: string;
  }
  export function DayRangeField(props: DayRangeFieldProps): JSX.Element;
  ```

  A `role="group"` with `aria-label={label}`, two labelled `DayField`s with the ids `<id>-from` and `<id>-to`, and the error with the id `<id>-error`.
- `src/components/ui/calendar.tsx` and `day-field.tsx`: a new optional prop `range?: { from: string; to: string }`. The button of a day in it has `data-in-range` and the `accent` background; the chosen day keeps its own look. `DayField` only passes it on. A range that is not two real days in order is ignored.
- `src/features/audit-logs/components/audit-log-filter-fields.tsx`: `DateRangeFilterFields` is `DayRangeField` with `id="audit-log"`, so the ids `audit-log-from` and `audit-log-to` stay, and `label` = `audit-logs.col-date`. `onChange: (range: DayRange) => void`.
- `src/features/audit-logs/components/use-audit-log-url-params.ts`: also returns `setDayRange(range: DayRange)`, which sets or deletes `from` and `to` and deletes `page` in one `update`, and `clearCount: number`, which grows with each `clear`. Both views use `clearCount` as the `key` of the range field.

Messages in `common`: `day-from`, `day-to`, `day-range-order` from the table. `filter-from` and `filter-to` go from `audit-logs` in `en` and `pl`: the pull request says so, because a project that overrides one of them must delete that override.

### Tests (`test-writer`)

New: `src/shared/components/fields/__tests__/day-range-field.test.tsx`; cases for `range` in `calendar.test.tsx`. Existing tests that change: `audit-log-view.test.tsx`, `account-audit-log-view.test.tsx` (the native inputs and their `change` events), `page-accounts-tab.test.tsx` (`toHaveValue("2026-12-18")` becomes `12/18/2026`), the release pins of `core` and `audit-logs`. One end-to-end test in the existing file of the audit log.

### Behaviors

`DayRangeField`, locale `en` unless said otherwise, clock at `2026-12-30T12:00:00Z`:

1. `from="2026-12-01"`, `to="2026-12-31"` -> "From" shows `12/01/2026`, "To" shows `12/31/2026`; the group has the given name; no error; `onChange` is not called.
2. Type `17.12.2026` in "From" (`pl`), then leave it -> no call while typing, then one: `{ from: "2026-12-17", to: undefined }`. Enter does the same.
3. `from="2026-12-01"`, choose December 5 in the calendar of "To" -> one call `{ from: "2026-12-01", to: "2026-12-05" }`.
4. Both set, delete the text of "To" and leave it -> `{ from: "2026-12-01", to: undefined }`; then the text of "From" -> `{ from: undefined, to: undefined }`.
5. `to="2026-12-10"`, type `12/11/2026` in "From" -> no call; the text `The first day is after the last one` (`pl`: `Pierwszy dzień jest po ostatnim`); both inputs have `aria-invalid="true"` and `aria-describedby` with the id of that text.
6. After 5, type `12/20/2026` in "To" -> one call `{ from: "2026-12-11", to: "2026-12-20" }`, no error.
7. After 5, type `12/10/2026` in "From" -> `{ from: "2026-12-10", to: "2026-12-10" }`: the same day twice is a range.
8. `from="2026-12-01"`, type `4.3.26` in "To" -> no call; `Enter a date such as 12/31/2026` (`pl`: `Wpisz datę, na przykład 31.12.2026`); only "To" is marked as wrong. Put back the old value (empty) -> no error and still no call.
9. A wrong text in "To" and then a right day in "From" -> no call; the text about the date stays. Correct "To" -> one call with both.
10. `from="2026-03-31"`, `to="2026-03-01"` from the page -> both are shown, with the error of 5, and no call.
11. The page is late: "From" gives `2026-12-17` while `from` stays `undefined`; then "To" gives `2026-12-20` -> the second call is `{ from: "2026-12-17", to: "2026-12-20" }`. Then the late values come -> nothing changes and there is no call.
12. The page gives other values (Back in the browser) -> both ends show them, and an error of the old ones goes away.
13. Leave both fields without a change -> no call.
14. `from="2026-12-03"`, `to="2026-12-05"`, open the calendar of "To" -> the days 3, 4 and 5 have `data-in-range`, 2 and 6 do not; only 5 has `aria-selected="true"`. With "To" empty no day has it.

Audit log, the same on both pages:

15. `?page=3&action=x`, "From" gives December 17 -> one navigation; the URL has `action=x` and `from=2026-12-17` and no `page`. On the accounts tab `tab=accounts` stays.
16. Clear the last end -> neither `from` nor `to` is in the URL.
17. `?from=2026-03-31&to=2026-03-01` -> an empty list and the text of 5.
18. A wrong date in "To", another filter is set, "Clear filters" -> both ends are empty, no error.

End to end (`core-auth`): type a first day, press Enter -> the address has `from=…`, the list loads, and a reload shows the same day.

### Mutations to kill

- `onChange` at every key, or called when nothing changed
- the check of the order removed, or `>` changed to `>=`
- the ends swapped, in the call or in the correction of the order
- a wrong end given as `undefined`
- only the changed end given, with the other one from the late page (Behavior 11)
- `page` kept; `tab` lost; two navigations instead of one
- `aria-describedby` or `aria-invalid` missing, or on both ends for one wrong date
- an edge of the range not marked; the range marked with one end empty
- "Clear filters" leaves the wrong text

Gates: as T4, without the measurement of the bundle. In the browser also: 360 px (the ends one under the other, the error under both), the row of filters with and without the error, a slow page, Back and Forward.

## T6. Skill, router, documentation, ADR

**Branch:** `docs/select-and-days` · Depends on: T3, T5 · Status: todo

- Skill `gato-new-module`: a select in a form and in a filter, the search route with its checks in order, `readDayRange` in a list, `@db.Date` with both helpers, and the option limit measured in T2.
- `AGENTS.md`: the "Dates and timezone" row, and a row for the select. Instruction budget tests limit the size; do not run prettier on this file.
- One ADR with the next free number, for D2 (the calendar library) and D3 (a day is a text), with row 1 of the first table.
- Documentation pages in the `gatojs-docs` repository, in a separate pull request.
- Follow-up to file, not to fix here: `formatDateTime` shows the locale's own calendar (row 8).

Gates: `npm run verify` (it has tests of the skills, the router and the paths they name); the `gato-code-review` skill.
