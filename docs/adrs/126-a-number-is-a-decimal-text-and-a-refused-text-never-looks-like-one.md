# ADR-126: A number is a decimal text, and a refused text never looks like one

**Status:** Accepted
**Date:** 2026-12-31
**Decided by:** the owner, from the plan

## Context

Business forms ask for amounts, percents and quantities. A plain `<input>` leaves the reading of `1 500,50` to each project, and a mistake there changes an amount without a word. A JavaScript number cannot hold every amount: `0.1 + 0.2` is not `0.3`, and long amounts lose their last digits. The same text also means different numbers: `1.500` is 1500 in German and 1.5 in English.

## Decision

- A number is a decimal text such as `1500.5` in the field, the contract and the props. Prisma writes a `Decimal` column from it, and the helpers in `src/shared/lib/numbers/` format and compare it exactly.
- It has one form: no leading zeros, no zeros at the end of the fraction, no `-0`. Empty is `""`, never `0`.
- `DecimalField`, `MoneyField` and `PercentField` use our `InputGroup`, not `NumberField` of Base UI.
- A text that can be read in two ways is refused, not guessed. The field gives it back, and the schema refuses it.
- A refused text can itself be a decimal text: `1.500` in Polish. A schema with three fraction digits would take it as 1.5. The field gives such a text back with one space at the end, so it is not a decimal text any more. The schema never trims.

## Rejected alternatives

- A `number` in the props and the contract: the problems above.
- `NumberField` of Base UI: its value is a `number`.
- A library for decimals in the browser: the fields only read, compare and show, and `Intl` with `BigInt` is enough.
- Guessing `1.500` from the locale alone: a person who pastes from another system gets an amount a thousand times too big or too small.
- `null` or a second callback for a refused text: the form would lose what the person typed, or every form would need code for it.

## Consequences

- Arithmetic on amounts belongs to the server, with `Prisma.Decimal`.
- A contract that trims its text before `decimalSchema` turns the refused `1.500` into 1.5.
- A person sometimes has to type an amount again, without a separator of thousands.

## Enforcement

- Property tests: a shown number reads back as the same number in seven locales, and a refused text is never a decimal text.
- The index of `src/shared/lib/numbers/` does not export the schemas, and a test checks it.
- Nothing stops a `number` in a contract or a `.trim()` before the schema; the review does.

## Sources

- [Plan](../plans/2026-12-31-number-fields.md), decisions 1, 2, 4 and 6, and point 1 of "Settled after the tests".
