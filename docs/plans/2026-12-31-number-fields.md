# Number, money and percent fields: plan

Base: `main` at `024841973` (GatoJS 0.172.0). Task mode: strict. No separate spec: the decisions are below.

**Why.** A business app asks for amounts, percents and quantities in most forms: a price, a discount, an advance, a size. Today a project gets a plain `<input>`. Each project then writes its own reading of `1 500,50`, and a mistake there changes the amount without a word: a field that drops everything except digits reads `15000.00` as 1 500 000.

**Goal.** Three ready fields next to `DayField` and `SearchableSelect`, one pair of functions that reads and shows a number, and a schema for the contract.

## Decisions

| #   | Question                                                | Decision                                                                                                   | Reason                                                                                                                                                                 |
| --- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | What is the value?                                      | A decimal text such as `1500.5`, in the field, the contract and the props. Never a JavaScript number       | `0.1 + 0.2` is not `0.3` in a number. Prisma writes a `Decimal` column from a text, and `Intl.NumberFormat` formats a decimal text exactly (checked in Node 22 and 24) |
| 2   | Why not `NumberField` of Base UI?                       | Its value is a `number`                                                                                    | Decision 1. The new fields use our `InputGroup`, as `DayField` does                                                                                                    |
| 3   | When is the text formatted?                             | On blur and Enter. While the person types, the field shows exactly what was typed                          | Formatting in the middle of typing moves the cursor and changes the meaning of a separator                                                                             |
| 4   | One form of a number                                    | No leading zeros, no zeros at the end of the fraction, no `-0`: `1500,50` gives `1500.5`, `0,00` gives `0` | The same amount is the same text, so going through the field changes nothing                                                                                           |
| 5   | Empty                                                   | `""`, never `0`                                                                                            | "Not filled in" is not "zero"                                                                                                                                          |
| 6   | A text that is not a number, or can be read in two ways | Goes back unchanged, as in `DayField`; the schema refuses it                                               | The field must not guess an amount                                                                                                                                     |
| 7   | Too many digits after the separator                     | Kept and shown, never rounded; the schema refuses it                                                       | Rounding would change an amount without a word                                                                                                                         |
| 8   | Which currency?                                         | The required prop `currency` (ISO 4217). No default                                                        | An app may have several; a hard-coded one is wrong in the next country                                                                                                 |
| 9   | Negative numbers                                        | The reader accepts them; the schema has `min: "0"` unless the contract says otherwise                      | Most amounts cannot be negative, and the rule belongs to the contract                                                                                                  |
| 10  | Percent                                                 | `7.25` means 7.25%, not a fraction `0.0725`                                                                | People type and store it so; a multiplication by 100 is one more place for a mistake                                                                                   |

**Reading a separator.** Spaces (also the narrow and the no-break one) and apostrophes group thousands. For `.` and `,`:

- both occur → the last one is the decimal separator and may occur once; the other one groups thousands;
- one of them occurs more than once → it groups thousands;
- one of them occurs once → it is the decimal separator when the locale says so; else, with exactly three digits behind it, it groups thousands when the locale groups with it, and is refused when it does not; else it is the decimal separator.

A group separator must stand where groups end: one to three digits before the first one, then three each. Locale `en-IN` also has groups of two before the last three.

## Not in this plan

| Field                                        | Why not                                                                                                          |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| "Amount or percent" with a calculated amount | Belongs to the feature that knows what the percent is of. `MoneyField` and `PercentField` are enough to build it |
| A file field                                 | `FileUpload` of the `uploads` module                                                                             |
| A password generator                         | People get an invitation and set their own password                                                              |
| A rich text editor                           | A large dependency and stored HTML; needs its own spec                                                           |
| Editing one value in place on a detail page  | Wait for a second use; the first projects will show the common part                                              |

## T1. Numbers in core and the three fields

**Branch:** `feat/number-fields` · Status: todo

Versions: `core` next free minor, release pins as in the plan of 2026-12-30 ("Versions"). No new dependency.

### Seams

- `src/shared/lib/numbers/typed-decimal.ts` (new):
  - `export function parseTypedDecimal(text: string, locale: string, units?: readonly string[]): string | null`: the number in the form of decision 4, or `null`. One of `units` may stand before or after the number, in any letter case. Digits of the locale are read too.
  - `export function enteredDecimal(text: string, locale: string, units?: readonly string[]): string`: `""` for an empty text or spaces only, the number for a readable text, any other text unchanged.
  - `export function shownDecimal(value: string, locale: string, minimumFractionDigits?: number): string`: a decimal text in the form of the locale with grouping always on, never rounded; any other text unchanged. The default of the third argument is `0`.
- `src/shared/lib/numbers/decimal.ts` (new):
  - `export function isDecimal(value: string): boolean`: `true` for `-?` digits with an optional `.` and digits. No exponent, no `+`, no spaces.
  - `export function compareDecimals(left: string, right: string): -1 | 0 | 1`: exact, for texts of any length; a text that is not a decimal throws `RangeError`.
- `src/shared/lib/numbers/format-number.ts` (new). A text that is not a decimal throws `RangeError`, as `formatCalendarDay` does for a day:
  - `export function formatMoney(amount: string, currency: string, locale: string): string`
  - `export function formatPercent(percent: string, locale: string): string`
  - `export function formatDecimal(value: string, locale: string): string`
  - `export function currencyUnits(currency: string, locale: string): { shown: string; position: "start" | "end"; accepted: string[]; fractionDigits: number }`: `shown` is the default symbol; `accepted` has the code, the symbol and the narrow symbol without repeats.
- `src/shared/lib/numbers/index.ts`: exports all of the above, not the schemas (they would bring `zod` to pages without a form).
- `src/shared/lib/numbers/decimal-schemas.ts` (new):

  ```ts
  export interface DecimalRules {
    integerDigits: number;
    fractionDigits: number;
    min?: string;
    max?: string;
  }
  export function decimalSchema(rules: DecimalRules): z.ZodType<string>;
  export function optionalDecimalSchema(
    rules: DecimalRules,
  ): z.ZodType<string | null, string>;
  ```

  `min` is `"0"` when it is not given. The limits belong to the allowed range. The optional schema turns `""` into `null`. A column `@db.Decimal(12, 2)` has `integerDigits: 10, fractionDigits: 2`.

- `src/shared/components/fields/decimal-field.tsx` (new, `"use client"`): `DecimalField` with the props of `DayField` without `min`, `max` and `range`, and `unit?: string`, `unitPosition?: "start" | "end"` (default `"end"`), `acceptedUnits?: readonly string[]`, `minimumFractionDigits?: number`. The unit is shown in an `InputGroupAddon`.
- `src/shared/components/fields/money-field.tsx` (new): `MoneyField`, the same common props and the required `currency: string`.
- `src/shared/components/fields/percent-field.tsx` (new): `PercentField`, the common props.
- `src/app/messages/{en,pl}.json`, `common`: `number-invalid`: "Enter a number such as {example}", "Wpisz liczbę, na przykład {example}".
- `apps/storybook/stories/{decimal,money,percent}-field.stories.tsx`.
- Skill `gato-new-module`: section "A select and a date" also covers a number: field, contract, column, shown text, error text. Write with the text, read with `amount.toFixed()` (`toString()` may give an exponent). One ADR for decisions 1 and 2.

How the field works: as `DayField` (a late `value`, `name` with a hidden input, `disabled`, `readOnly`, 40 px on touch screens). The input has `inputMode="decimal"` and `autoComplete="off"`. The unit is part of what a screen reader says: the addon has an `id` and joins `aria-describedby` after the one from the caller.

### Behaviors

`parseTypedDecimal` (a dot in the result is always the decimal separator):

| Text                                                      | Locale | Result                    |
| --------------------------------------------------------- | ------ | ------------------------- |
| `15000.00`                                                | pl     | `15000`                   |
| `15000,00`                                                | pl     | `15000`                   |
| `1 500,50` (space, `U+00A0` or `U+202F`)                  | pl     | `1500.5`                  |
| `1.500,50`                                                | pl     | `1500.5`                  |
| `1,500.50`                                                | pl     | `1500.5`                  |
| `1.500`                                                   | pl     | `null`                    |
| `1,500`                                                   | pl     | `1.5`                     |
| `1,500`                                                   | en     | `1500`                    |
| `1500,50`                                                 | en     | `1500.5`                  |
| `1.500`                                                   | de     | `1500`                    |
| `1500.50`                                                 | de     | `1500.5`                  |
| `1.234.567`                                               | pl     | `1234567`                 |
| `1'234.50`                                                | de-CH  | `1234.5`                  |
| `12,34,567.50`                                            | en-IN  | `1234567.5`               |
| `12,34,567.50`                                            | en     | `null`                    |
| `15 00,50`                                                | pl     | `null`                    |
| `1,5,5`                                                   | pl     | `null`                    |
| `,5` and `5,`                                             | pl     | `0.5` and `5`             |
| `007`                                                     | pl     | `7`                       |
| `-12,50` and `−12,50` (`U+2212`)                          | pl     | `-12.5`                   |
| `-0`                                                      | pl     | `0`                       |
| `١٬٥٠٠٫٥`                                                 | ar-EG  | `1500.5`                  |
| `99999999999999999999,99`                                 | pl     | `99999999999999999999.99` |
| `1 500 zł`, `1500 PLN`, `pln 1500` with units `PLN`, `zł` | pl     | `1500`                    |
| `1500 zł` without units                                   | pl     | `null`                    |
| `1e3`, `abc`, `-`, `,`, `12 zł 5`                         | pl     | `null`                    |

`enteredDecimal`: `""` and `"   "` → `""`; `abc` → `abc`; `1 500,50` in pl → `1500.5`.

`shownDecimal`: `1500.5`, pl, 2 → `1 500,50` with `U+00A0`; `1500.505`, pl, 2 → `1 500,505`; `1234567`, de → `1.234.567`; `abc` → `abc`; `""` → `""`.

`compareDecimals`: `0.1`, `0.10` → `0`; `99999999999999999999.98`, `99999999999999999999.99` → `-1`; `-2`, `-1` → `-1`; `10`, `9` → `1`; `-0`, `0` → `0`; `abc` → `RangeError`.

`formatMoney`: `1500.5`, `PLN`, pl → `1500,50 zł`; `1500`, `JPY`, en → `¥1,500`; `99999999999999999999.99`, `USD`, en → `$99,999,999,999,999,999,999.99`; `""` → `RangeError` (a page decides what an empty amount looks like; it is not `0,00`). `formatPercent`: `7.25`, pl → `7,25%`; `7.25`, de → `7,25 %`.

`currencyUnits`: `PLN`, pl → `zł`, `end`, 2 digits; `USD`, en → `$`, `start`, 2; `JPY`, en → 0 digits; `KWD`, en → 3 digits.

`decimalSchema({ integerDigits: 10, fractionDigits: 2 })`: accepts `1500.5`, `0`, `9999999999.99`; refuses `""`, `abc`, `1500.505`, `10000000000`, `-1`, `1e3`, `1 500`, the number `1500`. With `min: "-5"`: `-5` passes, `-5.01` does not. With `max: "100"`: `100` passes, `100.01` does not. The optional schema: `""` → `null`.

Fields:

- `MoneyField` in pl with `1500.5` and `PLN` → shows `1 500,50` and `zł` after it; in en with `USD` → `$` before it.
- Typing `15000.00` shows `15000.00` and calls nothing; blur → `onChange("15000")` once, the field shows `15 000,00`.
- Enter gives the value, then the form is submitted.
- Focus and blur without a change, and typing the same amount in another form (`1500,50` for `1500.5`) → no `onChange`.
- Deleting the text and blur → `onChange("")`, not `"0"`.
- `abc` and blur → `onChange("abc")`, the field still shows `abc`.
- Pasting `1 500 zł` and blur → `onChange("1500")`.
- `JPY` with `1500` → `1 500` without a fraction.
- `PercentField` in pl with `7.25` → `7,25` and `%`; typing `10%` → `onChange("10")`.
- `DecimalField` with `unit="mm"` → `mm` after the number; the description of the input has `mm` and the caller's text.
- A late or a new `value`, `name`, `disabled` and `readOnly` → as in `DayField`.

Property tests: for any decimal text in the form of decision 4 and each of `pl`, `en`, `de`, `fr`, `de-CH`, `en-IN`, `ar-EG`: `parseTypedDecimal(shownDecimal(x, locale, 2), locale)` is `x`; the same through `formatMoney` with the accepted units.

### Settled after the tests

1. **A refused text can look like a number.** `1.500` in pl is refused by the reader, but it is also a decimal text, so a schema with three fraction digits would take it as 1.5. `enteredDecimal` therefore gives such a text back with one space at the end (`"1.500 "`). It is not a decimal text any more: `shownDecimal` leaves it as it is and every schema refuses it. Any other unreadable text goes back unchanged. The schema never trims.
2. A group of thousands never starts with a `0`: `0,500` in en and `0.500` in de are refused. So is `0.500` in pl: a refusal is safer than one more rule.
3. `decimalSchema` takes any decimal text and returns the form of decision 4: `1500.50` gives `1500.5`, `007` gives `7`, `-0` gives `0`. The digits are counted in the text as given, without leading zeros: `1.500` with two fraction digits is refused. Zeros before the separator are not counted, so `0.5` passes with `integerDigits: 0`. No `.transform()`: MCP tools and webhook events turn schemas into JSON Schema, and Zod throws there; `.overwrite()` works.
4. The symbol of a currency is the default one of `Intl` (`currencyDisplay: "symbol"`) in `formatMoney` and in the field: `USD` in pl shows `USD`, `PLN` in pl shows `zł`. The narrow symbol is accepted when typed.
5. `DecimalField` always accepts its own `unit`; `acceptedUnits` adds more.
6. Types: `z.ZodType<string, string>` and `z.ZodType<string | null, string>`. Exported: `DecimalFieldProps`, `MoneyFieldProps`, `PercentFieldProps`.
7. The formatting functions never round: `1500.5` in `JPY` shows `¥1,500.5`. A fraction longer than 100 digits is not rounded either.
8. The apostrophe `U+2019` groups like `'`. A unit may stand once, on one side; the minus may stand before or after it. `en-IN` also reads groups of three.

### Mutations to kill

- the check of group sizes removed; the "exactly three digits" rule changed to two or four; the locale ignored for a single separator
- the refusal of `1.500` in pl changed to a guess
- `min` without the default `"0"`; a limit that is not part of the range; the comparison made on numbers
- the check of `fractionDigits` or `integerDigits` removed
- `onChange` called while typing, or on blur without a change
- `""` changed into `0`

### Gates

`npm run verify`, `npm run build-storybook` where the stories are checked, Node 22 and 24 for the number tests, a browser check with screenshots (light and dark, desktop and mobile), `gato-code-review`.

## T2. A hint next to a label

**Branch:** `feat/field-hint` · Depends on: nothing · Status: todo

`FieldHint` in `src/shared/components/fields/field-hint.tsx`: a "?" button next to a label that explains what belongs in the field, on our `Tooltip` with `useTapToOpenTooltip` for touch screens. Props: `children: string`, `label: string` (the name of the button). Detail the behaviors before the start.

### After the review of the tests

To do before the pull request, tests first:

1. **A dot after a unit.** `kr.1500` (nb NOK, sv SEK), `Rs.1500` (en-PK), `S/.1500` (es-PE) and `zł.50` (pl) lose the unit and read as `.1500`, which is `0.15`. Refuse a number that starts with `.` or `,` right after a leading unit. `,5` without a unit stays `0.5`.
2. **Tab and line breaks.** `12<TAB>345` from two cells of a spreadsheet reads as `12345`. Only spaces group (`U+0020`, `U+00A0`, `U+202F`); a tab or a line break inside the text is refused.
3. **A unit with digits.** `2100 g` with the unit `100 g` reads as `2`, `m2500` with `m2` as `500`. Refuse when a digit of the unit touches a digit of the number; `15 m2` stays `15`.
4. **Gaps in the tests:** `15’00` with `U+2019` is refused; `1,23,4567` in en-IN is refused; `- 12,50` gives `-12.5`; `-1.505` gives exactly one issue of the schema (the abort keeps a very long text fast); the `className` of the caller reaches the group.
5. **Property test:** an accepted unit, with and without a dot, before or after the typed text → refused or equal to the number without the unit.

Accepted: in en-BE, en-ES, en-FR, en-IT and en-PT the text of `formatMoney` in some currencies does not read back, because `Intl` writes money there with other separators. Refused although readable: `1500 kr` in da, `1500 kr.` in nb, `٪` in ar-EG.

Decided after these tests:

1. A unit that starts with a digit is never read after a number: `2 100 g` (pl), `2,100 g` (en) and `2 100 g` with the unit `100 g` are refused, because the text may mean 2100 g.
2. The refusal of item 1 also holds with a space between the unit and the separator (`kr .50`) and for the decimal separator of the locale, such as `٫` in ar-EG.
3. When several units fit, the longest one counts: `m2500` with `m` and `m2` is refused, `m500` gives `500`.
4. White space around the whole text is dropped, also a tab or a line break: a copied cell of a spreadsheet ends with one.
5. A browser removes line breaks from a text pasted into a one-line input before the field sees it. That stays as it is.

## T2. A hint next to a label

**Branch:** `feat/field-hint` · Depends on: nothing · Status: todo

`FieldHint` in `src/shared/components/fields/field-hint.tsx`: a "?" button next to a label that explains what belongs in the field, on our `Tooltip` with `useTapToOpenTooltip` for touch screens. Props: `children: string`, `label: string` (the name of the button). Detail the behaviors before the start.

