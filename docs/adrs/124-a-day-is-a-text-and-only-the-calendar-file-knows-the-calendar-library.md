# ADR-124: A day is a text, and only one file knows the calendar library

**Status:** Accepted
**Date:** 2026-12-30
**Decided by:** the owner, from the recommendations of the spec

## Context

Forms and filters used `<input type="date">`. It writes the date in the language of the browser, tells nothing about a half-typed date and has no range. A replacement needs a calendar, and a calendar library works with `Date`, which is a moment: the same `Date` is another day in another timezone.

## Decision

- A day, such as a due date, is the text `YYYY-MM-DD` in the field, the URL, the contract and the props. The database has `@db.Date`; `dayToDateColumn` and `dateColumnToDay` are the only two places that convert.
- The calendar is `react-day-picker`. Only `src/components/ui/calendar.tsx` imports it, and its props are texts. The library runs in UTC, so a day never moves.
- The person types in the order of their language, read from `Intl`. A text that starts with a four-digit year is always year, month, day, and a language that starts with the year is also written so. Kyrgyz writes year, day, month in `Intl`; without this rule the field would show a text that reads back as another day.
- The code of the calendar loads when it is first opened.
- `DayField` gives the page also a text that is not a day, and the schema refuses it. `DayRangeField` is for list filters and gives only a correct range.

## Rejected alternatives

- The native field alone: the problems above stay.
- `Date` or a date-time text in props: every use would have to know in which timezone the day was made.
- Our own calendar: the keyboard and screen reader rules of a date grid are a lot of code to keep right.
- One button with one calendar for both ends of a range: a keyboard user walks through the grid twice, and a range with one end is hard to express.

## Consequences

- A change of the library touches one file.
- The Gregorian calendar is used in every language, also where `Intl` has another one, such as Thai. `formatDateTime` still follows the language there.
- `min` and `max` disable days in the calendar, but a typed day outside of them reaches the page. The schema checks it.

## Enforcement

- Property tests: a formatted day reads back as the same day in every language of `Intl` they cover.
- The timezone files are on the critical list of the mutation gate.
- An integration test writes and reads `@db.Date` in Postgres.
- Nothing stops a new `<input type="date">` or a second import of the library; the review does.

## Sources

- [Spec](../specs/2026-12-30-searchable-select-and-dates.md), decisions D2, D3, D4 and D8; [plan](../plans/2026-12-30-searchable-select-and-dates.md).
