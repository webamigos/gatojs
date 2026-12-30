# Searchable select and date fields: spec

Date: 2026-12-30 · Status: accepted

Business apps built on GatoJS keep writing the same two things: a select with a search box, and a date field that agrees with the organization's day. Core should ship both once.

Checked at `abd5e93b2` (GatoJS 0.162.0) with `@base-ui/react` 1.10.0, `react-day-picker` 10.0.3 and React 19.3.1.

## Goals

1. **Searchable select.** Pick one value from a long list, with options given by the page or found on the server.
2. **Date field and date range field.** They work in forms and in list filters, by typing and by calendar.
3. **A day never moves.** The same day is in the field, the URL, the database and the table, in every timezone.
4. **Every project locale works**, not only `pl` and `en`.
5. **Usable by keyboard, with a screen reader and on a phone** 360 px wide.

## Non-goals

Several values at once, creating an option from the list, free text, time of day, date and time, month or year pickers, presets such as "this month", business days and holidays, other calendars than the Gregorian one, right-to-left layout, very long client lists with virtual scrolling.

## Current state

| Claim                                                                                                | Status                      | Evidence or correction                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base UI has a stable combobox with a form field, a clear button and announced status and empty texts | verified                    | `node_modules/@base-ui/react/docs/react/components/combobox.md`; `role="status"` in `combobox/status/ComboboxStatus.js`                                                         |
| Base UI also has a select with a filter inside the popup                                             | verified                    | `docs/react/components/select.md`, "Filtering [Preview]". It has no part for a loading status                                                                                   |
| Base UI has a calendar or a date field                                                               | wrong                       | No public export. Only internal date helpers. The request is open: [mui/base-ui#1709](https://github.com/mui/base-ui/issues/1709)                                               |
| shadcn has both for our style `base-nova`                                                            | verified                    | Registry files `combobox.json` (on Base UI) and `calendar.json` (on `react-day-picker`) at `ui.shadcn.com/r/styles/base-nova/`                                                  |
| The repository already has one searchable select                                                     | verified                    | `organization-timezone-form.tsx`: a popover with `cmdk`, about 45 lines of markup. It is the only user of `components/ui/command.tsx`                                           |
| `date-fns` is a dependency, but no app code imports it                                               | verified                    | `package.json:85`; in `src` it appears only in a test that forbids `date-fns/locale` as a whole                                                                                 |
| Date inputs in the app are native `type="date"`                                                      | verified                    | `audit-log-filter-fields.tsx:101,113`, `transition-fields.tsx:113`                                                                                                              |
| A native date input follows the language of the app                                                  | wrong                       | It follows the browser's locale ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/date)). A Polish page in an English browser shows month first |
| The audit log filter waits until the date is complete                                                | wrong                       | It navigates on every `change`, so each accepted digit of a typed year can load a page                                                                                          |
| A half-typed native date can be told from an empty one                                               | verified, with a workaround | `isHalfTyped` in `transition-fields.tsx` reads `validity.badInput` from the DOM                                                                                                 |
| Core can turn a day into moments in the organization's zone, also across clock changes               | verified                    | `startOfDayInTimeZone`, `endOfDayInTimeZone`, `calendarDayInTimeZone` in `src/shared/lib/timezone/timezone.ts`                                                                  |
| Reading a day range from the URL is shared                                                           | wrong                       | `readDateRange` and `createdAtRange` live in the `audit-logs` module, and a module should not import them from there                                                            |
| Showing a day without a timezone is shared                                                           | wrong                       | `dayText` is private in `workflows/services/kept-value-texts.ts`. `formatDateTime` needs a zone: `2026-03-04` as midnight UTC is shown as March 3 in New York                   |
| No model in the repository uses a `date` column                                                      | verified                    | No `@db.Date` in `prisma/schema` or in the `gato new` templates                                                                                                                 |
| The Prisma adapter writes a `date` column from the UTC parts of a `Date`                             | verified in source          | `formatDate` in `@prisma/adapter-pg/dist/index.js`. Not run against a database                                                                                                  |
| Server actions suit a search while typing                                                            | wrong                       | Next.js sends them one at a time per client (`next/dist/docs/app/guides/server-actions.md`), so a search waits for the previous one and for a running save                      |

### Where the components will be used

| Component                     | In GatoJS today                                                                                                                   | In other business apps                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Select, options from the page | timezone of the organization (418 zones in Node 24); audit log action (about 40 options)                                          | category, country, currency, warehouse          |
| Select, search on the server  | audit log user: `listAuditLogActorsQuery` loads every actor without a limit                                                       | customer, product, person responsible           |
| Date field                    | fields of a workflow transition ("paid on"); the API already accepts `expiresOn` for an API key, but its form has no field for it | due date, date of delivery, start of a contract |
| Date range                    | audit log of the organization and of the account                                                                                  | orders, invoices or visits in a period          |

The timezone form keeps its app default: an empty select shows it as the placeholder. The organization switcher is a menu in the sidebar with its own actions. It stays as it is. Role, status and duration selects have a few options and keep `Select`.

## Decisions

Accepted by the owner on 2026-12-30, as recommended.

### D1. What the searchable select is built on

| Option                             | Extra JavaScript (gzip)                 | For                                                       | Against                                                             |
| ---------------------------------- | --------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------- |
| (a) Base UI `Combobox`             | about 14 KB over `Select` and `Popover` | stable, no new package, hidden form input, async status   | opens the keyboard on a phone at once                               |
| (b) Base UI `Select` with a filter | not measured                            | looks like our `Select`; no keyboard on touch until asked | marked Preview, no status part                                      |
| (c) `cmdk` in a popover, as today  | 24 KB alone                             | already here                                              | no form value, we write the ARIA roles; last npm change August 2025 |

Sizes: our own esbuild bundles, minified, without React. (a) is the difference between two bundles.

Recommendation: (a). It is the documented choice when an input opens the list. Our wrapper hides the parts, so (b) can replace it later without changing any caller. `command.tsx` stays, because projects may import it.

### D2. What the calendar is built on

| Option                             | JavaScript (gzip)        | License, React 19        | Verdict                                                          |
| ---------------------------------- | ------------------------ | ------------------------ | ---------------------------------------------------------------- |
| (a) `react-day-picker` 10.0.3      | 21 KB                    | MIT; peer `react >=16.8` | what shadcn uses; keyboard and grid roles are ready              |
| (b) `react-aria-components` 1.23.0 | 80 KB for the date parts | Apache-2.0; supports 19  | best typing by segments, but a second UI library next to Base UI |
| (c) our own grid on `Intl`         | about 3 KB (estimate)    | none                     | we own focus, keyboard and screen reader bugs                    |
| (d) native `type="date"` only      | 0                        | none                     | wrong language, no range, half-typed values                      |

Facts about (a): one npm maintainer, last release 2026-12-13, last push 2026-12-28, 44 open issues and pull requests, 3.4 MB on disk. It brings `@date-fns/tz` (MIT) and uses `date-fns`, which we already install.

Recommendation: (a), loaded only when a calendar opens for the first time. Pages with a closed field do not pay for it. When Base UI ships a calendar, only `components/ui/calendar.tsx` changes.

### D3. A calendar day is a text, a moment is a `Date`

Alternatives: (a) the text `YYYY-MM-DD` everywhere outside the database; (b) a `Date` at midnight; (c) a `Temporal.PlainDate` with a polyfill.
Recommendation: (a). `z.iso.date()`, numbering, workflows and the audit log already use it, and texts in this form sort correctly.

| Place            | A day (due date, paid on)                     | A moment (created at)                                                         |
| ---------------- | --------------------------------------------- | ----------------------------------------------------------------------------- |
| Field            | `"2026-03-04"`                                | not covered by this spec                                                      |
| URL              | `dueFrom=2026-03-01&dueTo=2026-03-31`         | the same: people choose days                                                  |
| Database         | `DateTime @db.Date`                           | `DateTime @db.Timestamptz`                                                    |
| Range in a query | `gte` first day, `lte` last day               | `gte` start of the first day, `lt` end of the last day, in `context.timezone` |
| Display          | `formatCalendarDay(day, locale)`, no timezone | `formatDateTime` with the organization's zone                                 |

- Both ends of a range are inclusive. One end alone is allowed.
- "Today" in the calendar and in a rule such as "not in the past" is today in the organization's zone (`useTimezone()`, `context.timezone`), never in the browser's.
- Changing the organization's timezone does not change a stored day. It does change which moments a range of days covers.
- Two helpers convert between a day and Prisma's `Date` for `@db.Date`, so nobody writes `toISOString().slice(0, 10)`.

### D4. Typing a date

Alternatives: (a) one text field that reads the date on blur or Enter; (b) a segmented field (day, month, year); (c) a mask that inserts dots while typing.
Recommendation: (a). It works with paste, screen readers and phone keyboards, and needs no library.

- The order of day, month and year comes from `Intl.DateTimeFormat(locale).formatToParts`, with the Gregorian calendar and Latin digits forced. Without that, `th` shows the year 2569.
- Accepted for `pl`: `04.03.2026`, `4.3.2026`, `4/3/2026`, `4-3-2026`, `4 3 2026`, and always `2026-03-04`.
- `en` reads `3/4/2026` as March 4. `en-GB` reads it as April 3. The hint under an error shows an example in the current locale.
- A year has four digits. `4.3.26` is an error, because a guess can be wrong by a century without anyone noticing.
- `31.02.2026` is an error and is never moved to March.
- After a correct date the field shows the full form, `04.03.2026`.
- The field is a normal text input with a separate calendar button. Focus alone does not open the calendar.
- The first day of the week comes from `Intl.Locale.getWeekInfo()`, or the older property `weekInfo` (Monday in `pl`, Sunday in `en`), or Monday when the browser lacks both. MDN data: Chrome 130, Safari 17, Firefox 153. Our TypeScript has no type for it yet.

### D5. Values and errors in forms

The forms use React Hook Form with Zod. Both components are controlled (`value`, `onChange`) and go in a `Controller`, like `Select` today.

| State               | `SearchableSelect`                                 | `DayField`                |
| ------------------- | -------------------------------------------------- | ------------------------- |
| Empty               | `null`                                             | `""`                      |
| Chosen              | the option's `value`, a string                     | `"2026-03-04"`            |
| Typed but not valid | not possible: the text returns to the chosen label | the typed text, unchanged |

- A `DayField` gives the typed text back on purpose. "Required" and "not a date" become different errors without reading the DOM, nothing typed is lost, and the server refuses the same value.
- Shared schemas: `calendarDaySchema` (a real day) and `optionalCalendarDaySchema` (`""` becomes `null`). Limits are a normal `refine` in the feature's schema, because only the server knows "today" for certain. `min` and `max` on the field disable days in the calendar and are a help, not a rule.
- `name` adds a hidden input, so `FormData` has the id or the day, and an empty text when nothing is chosen.
- The field does not draw its label or error. Pages keep `FormField`, `FormLabel` and `FormError`. The components accept `id`, `disabled`, `readOnly`, `aria-required`, `aria-invalid`, `aria-describedby` and forward `ref`, so React Hook Form can focus the first error.
- The server always checks that a chosen id exists in the organization. An option on the screen is not permission.

### D6. Search on the server

Alternatives: (a) a `GET` route handler of the feature; (b) a server action; (c) the page reloads with the query in the URL.
Recommendation: (a). It runs in parallel and can be cancelled. A server action is queued, and our architecture test asks each one that takes the organization context for a service mode confirmation, which a read does not need. (c) loses unsaved form data.

The component gets a function and knows nothing about the route:

```ts
search: (query: string, signal: AbortSignal) =>
  Promise<{ options: SelectOption[]; hasMore: boolean }>;
```

`fetchOptions("/api/visits/customers")` returns such a function. The route belongs to the feature and does this, in order: module enabled or `404`, `checkPermission` or `403`, `readOptionsQuery(request)`, then the query in `runInRequestOrganization` with an `organizationId` filter. Core has no general "search anything" endpoint.

| Topic            | Rule                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| Start            | opening the list searches with an empty query and shows the first options                               |
| Debounce         | 250 ms after the last key; the first search has no delay                                                |
| Order of answers | a new search aborts the old one, and an answer to an older query is ignored                             |
| Limit            | 20 options; the query reads 21 to know `hasMore`, and the list ends with "Type more to narrow the list" |
| Query            | trimmed, at most `MAX_SEARCH_LENGTH` (200), no null character, `containsText` for `%` and `_`           |
| Loading          | the old options stay, and the status text says "Searching…"                                             |
| Empty            | "Nothing found"                                                                                         |
| Error            | a text and a "Try again" button in the list; the chosen value stays; no toast                           |

The chosen option can be outside the results. The page passes it as `selected: { value, label }`. When the id comes from the URL, the page reads the label with a query limited to the organization. An unknown id gives no label and no hint that it exists elsewhere.

Rule for authors: up to about 500 options the page can pass them all, above that use the server. The number is a proposal; task T2 measures it.

### D7. List filters in the URL

- `readDayRange(raw, { from: "dueFrom", to: "dueTo" })` reads a range next to `readListParams` or `readPage`. An invalid day is ignored, like other list parameters. The default names are `from` and `to`.
- `momentsOfDays({ from, to }, timezone)` gives `{ gte, lt }`. It is today's `createdAtRange`, moved to core together with its guard for the year 9999.
- `DayRangeField` changes the URL once, after a complete and correct date, on blur, Enter or a click in the calendar. Clearing an end removes its parameter. It uses `update` from `useListUrlParams`, so the page number is reset in the same step.
- When the first day is after the last one, the field shows an error and does not change the URL. If such a URL is opened by hand, the list is empty and the field explains why. Swapping the ends silently would hide a typing mistake.
- A filter with `SearchableSelect` calls `setFilter(key, value)`. Clearing the select removes the parameter, so there is no extra "All" option.

### D8. What the range field looks like

Alternatives: (a) two date fields, "From" and "To", each with its own calendar that also marks the range; (b) one button with one calendar for both ends.
Recommendation: (a). Both ends can be typed, one end can stay empty, and it reuses `DayField`. With (b) a keyboard user must walk through the grid twice, and an open range is hard to express.

### D9. Accessibility and layout

| Topic                | Requirement                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Select by keyboard   | arrows move, Enter chooses, Escape closes, typing filters; focus stays in the input                                                                               |
| Calendar by keyboard | arrows by day and week, Page Up and Down by month, with Shift by year, Home and End in a week, Enter chooses, Escape closes and returns focus to the button       |
| Screen reader        | the list says its status; a day is read in full, for example "Wednesday, March 4, 2026"; a range is a group with a label; errors are linked by `aria-describedby` |
| Touch                | days and buttons are 40 px on touch screens and 32 px with a mouse, above the 24 px of WCAG 2.2 AA                                                                |
| 360 px               | seven days of 40 px are 280 px and fit; the two ends of a range stand one under the other; inputs use 16 px text, so iOS does not zoom                            |
| Zoom 200%            | the popup is never taller than the free space and scrolls inside                                                                                                  |
| Themes               | only existing colour tokens, checked in light and dark; the chosen day and today differ by more than colour                                                       |

### D10. Texts and locales

Texts are in `common` in `src/app/messages/{en,pl}.json` from the start. Other locales get English copies through `gato update`, as today. Month names, weekdays and labels of days come from `Intl` through the calendar's `formatters` and `labels`. The library's locale files are not used: a project may add any locale, and a dynamic import for each one would be needed.

| Key                                    | en                                  | pl                                  |
| -------------------------------------- | ----------------------------------- | ----------------------------------- |
| `select-clear`                         | Clear                               | Wyczyść                             |
| `select-searching`                     | Searching…                          | Szukam…                             |
| `select-empty`                         | Nothing found                       | Brak wyników                        |
| `select-more`                          | Type more to narrow the list        | Wpisz więcej, aby zawęzić listę     |
| `select-error`                         | The list could not be loaded        | Nie udało się wczytać listy         |
| `select-retry`                         | Try again                           | Spróbuj ponownie                    |
| `day-open-calendar`                    | Open the calendar                   | Otwórz kalendarz                    |
| `day-previous-month`, `day-next-month` | Previous month, Next month          | Poprzedni miesiąc, Następny miesiąc |
| `day-invalid`                          | Enter a date such as {example}      | Wpisz datę, na przykład {example}   |
| `day-from`, `day-to`                   | From, To                            | Od, Do                              |
| `day-range-order`                      | The first day is after the last one | Pierwszy dzień jest po ostatnim     |

### D11. Files and exports

| File                                                                | Content                                                                                                  |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `src/components/ui/combobox.tsx`, `calendar.tsx`                    | shadcn parts with our tokens; only the fields below import them                                          |
| `src/shared/components/fields/searchable-select.tsx`                | `SearchableSelect` with `options` or `search`                                                            |
| `src/shared/components/fields/day-field.tsx`, `day-range-field.tsx` | `DayField`, `DayRangeField`                                                                              |
| `src/shared/lib/options/`                                           | `SelectOption`, `readOptionsQuery`, `fetchOptions`, the limit                                            |
| `src/shared/lib/timezone/`                                          | `formatCalendarDay`, `parseTypedDay`, `momentsOfDays`, `dayToDateColumn`, `dateColumnToDay`, the schemas |
| `src/shared/lib/list/day-range.ts`                                  | `readDayRange`                                                                                           |

A project imports them, as it imports `SearchField` today:

```tsx
<SearchableSelect
  id="customer"
  value={field.value}
  onChange={field.onChange}
  selected={customer}
  search={fetchOptions("/api/visits/customers")}
/>
<DayField id="due" value={field.value} onChange={field.onChange} min={today} />
```

No extension point and no new module. Core files are protected in a project, so `className` and the props above are the public API. The audit log and `workflows` switch to the shared code and need the new core version (`requiresCore`). `react-day-picker` joins the dependencies in `package.json` and `gato/modules/core.json`.

## Tasks

| Task | Content                                                                                                                                                   | Size | Needs  |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ |
| T1   | Days in core: parse, format, schemas, `readDayRange`, `momentsOfDays`, `@db.Date` helpers with an integration test; `audit-logs` and `workflows` use them | M    |        |
| T2   | `Combobox` and `SearchableSelect` with options from the page; timezone form and audit log action; measure 500 options                                     | M    |        |
| T3   | Server search: `search`, `fetchOptions`, `readOptionsQuery`; audit log user, with an isolation test for two organizations                                 | M    | T2     |
| T4   | `Calendar` and `DayField`; date fields of workflow transitions                                                                                            | L    | T1     |
| T5   | `DayRangeField`; both audit log pages                                                                                                                     | M    | T4     |
| T6   | Skill `gato-new-module`, the router in `AGENTS.md`, pages in the documentation, an ADR for D2 and D3                                                      | S    | T3, T5 |

T1 and T2 can run at the same time. T1 to T3 are useful without the calendar. Each UI task includes screenshots in light and dark, on desktop and at 360 px, and a keyboard test in Playwright.

Property tests fit T1: for every supported locale, `parseTypedDay(formatDay(day, locale), locale)` gives the same day.

## Left for later

Several values, presets for ranges, date with time, a date type in `gato new model`, an expiry date in the API key form, a link to create a missing record from the select.

## Not verified

- Screen readers (VoiceOver, NVDA) and real phones were not tried with either library.
- `react-day-picker` was bundled and its source was read, but not rendered in the app. T4 must prove that days do not move in a browser in another timezone, and that its styles pass our content security policy.
- The Base UI combobox was not tried inside our dialog or with a phone keyboard at 360 px.
- The 3 KB for our own calendar and the limit of 500 options are estimates.

## Questions, answered

The owner answered "yes" to all five recommendations on 2026-12-30.

1. May core take `react-day-picker` as a new dependency? Recommendation: yes, loaded only when a calendar opens. Our own grid would save about 18 KB and cost us the accessibility work.
2. Should the audit log and the workflow dialog lose the native date input in the same release? Recommendation: yes. It fixes the language and the page load while typing, and gives each component real users. People on phones lose the system date wheel.
3. Should a two-digit year be refused? Recommendation: yes, with an example in the error. If people type a lot of dates by hand, we can later accept it for due dates only.
4. Is one value enough for the first version of the select? Recommendation: yes. Base UI supports several values, so it can be added without changing the callers.
5. Is this in the 1.0 scope? Recommendation: yes, all six tasks. If time is short, ship T1 to T3 first, because they need no new dependency.
