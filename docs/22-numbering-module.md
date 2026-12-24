# The `numbering` module: document numbers without duplicates

After reading this you will know:

- what `numbering` adds to a project and what stays the job of your code;
- how to give a record a number such as `REQ/12/01/2027`, step by step;
- how the format, the periods and a fiscal year work;
- how to accept a number typed by a person, and what to check first;
- what to do on an import, a change of the format and a deleted record.

Sources:

- `gato/modules/numbering.json`, `prisma/schema/numbering.prisma`
- `src/features/numbering/` with tests in `__tests__/` and `services/__tests__/`
- The code samples of the `requests` module come from the fixture `packages/gato-cli/src/__tests__/fixtures/requests-module/`, which CI builds and tests in a generated project
- [ADR-116](adrs/116-a-document-number-comes-from-a-counter-row-in-the-callers-transaction-and-the-database-decides-about-uniqueness.md)

## What it adds

| Part                                                                                                 | Where                                   |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `defineNumbering`: the description of the numbers of one kind of record                              | `@/features/numbering/define-numbering` |
| `nextNumber`, `claimNumber`, `previewNextNumber`, `raiseSequence`, `withUniqueNumber`                | `@/features/numbering/api`              |
| Model `NumberSequence`, table `number_sequences`: the last number of an organization, key and period | `prisma/schema/numbering.prisma`        |
| Error messages in every GatoJS language                                                              | `src/features/numbering/i18n/`          |

No page, no command, no environment variable, no service. The table holds counters only: the numbers are in your own records.

The module promises two things. Two records of one organization never get the same number, also when many people save at the same moment. A save that fails gives its number back, so it leaves no gap.

## Install

```bash
npx gato add numbering
npx prisma migrate dev --name add-numbering
npm run db:generate
```

GatoJS ships no migrations: the project creates and commits its own. A project feature that uses the module names it in `requires: ["numbering"]`, in `module.ts` and in its manifest in `.gato/state.json`.

## Number a record

**1. The model** has a text field for the number and a unique constraint on the organization and that field:

```prisma
model Request {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  number         String
  title          String
  status         String   @default("draft")
  createdById    String?  @map("created_by_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  createdBy    User?        @relation(fields: [createdById], references: [id], onDelete: SetNull)

  @@unique([organizationId, number])
  @@index([organizationId, status])
  @@map("requests")
}
```

Without `@@unique([organizationId, number])` the next file does not compile. The same happens when the fields are in the other order or the constraint has a `name:`. The constraint is what makes a duplicate impossible.

Keep the default name of the unique index. With a name of your own (`@@unique([organizationId, number], map: "my_name")`) the data is still safe, but the module does not recognise the error, and the person sees the general message of your command instead of "This number is already taken".

**2. The numbers**, `src/features/requests/request-numbers.ts`:

```ts
import { defineNumbering } from "@/features/numbering/define-numbering";

export const requestNumbers = defineNumbering({
  key: "requests.request",
  model: "Request",
  field: "number",
  format: "REQ/{n}/{MM}/{YYYY}",
  reset: "monthly",
  manual: "format",
});
```

Leave out `manual` when nobody may type a number.

**3. The command**, `src/features/requests/services/commands/create-request-command.ts`:

```ts
"use server";

import {
  claimNumber,
  nextNumber,
  withUniqueNumber,
} from "@/features/numbering/api";
import { can } from "@/shared/lib/auth/permissions";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createRequestSchema } from "../../contracts/request.schemas";
import type { CreatedRequest } from "../../contracts/request.types";
import { requestNumbers } from "../../request-numbers";

const createRequest = defineCommand({
  key: "requests.create",
  module: "requests",
  access: "module",
  input: createRequestSchema,
  failureCode: "requests.create-failed",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.created"],
  run: async (
    { title, number: manualNumber },
    context,
    emit,
  ): Promise<OperationResult<CreatedRequest>> => {
    if (manualNumber !== undefined && !can(context, "requests.set-number")) {
      return failure("core.denied");
    }
    const request = await withUniqueNumber(requestNumbers, () =>
      prisma.$transaction(async (tx) => {
        const { number } =
          manualNumber === undefined
            ? await nextNumber(tx, context, requestNumbers)
            : await claimNumber(tx, context, requestNumbers, manualNumber);
        const created = await tx.request.create({
          data: {
            organizationId: context.organizationId,
            createdById: context.userId,
            number,
            title,
          },
          select: { id: true, number: true },
        });
        await emit("requests.created", { requestId: created.id }, { tx });
        return created;
      }),
    );
    return { success: true, data: request };
  },
});

export async function createRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<CreatedRequest>> {
  return runCommand(createRequest, input, confirmation);
}
```

## Rules for the command

The module trusts its caller. These rules are yours to keep:

1. **Permission, organization, service mode.** No function of the module checks a permission. Take the context from `getOrgContext()`, `requireModuleAccess()` or the `run` of a command, never build it from input. Check `can(context, …)` before `claimNumber` and before a command that calls `raiseSequence`. `runCommand` confirms service mode; a hand-written action calls `assertServiceModeConfirmed(context, confirmation)` first.
2. **One transaction.** `nextNumber`, `claimNumber` and `raiseSequence` take the `tx` of `prisma.$transaction`, never `prisma` itself, and the record is saved with the same `tx`. Outside the transaction a failed save leaves a gap, and the lock on the counter ends too early.
3. **`withUniqueNumber` goes around `$transaction`.** Do not catch the unique error inside: Postgres refuses every statement after a failed one in the same transaction.
4. **A short transaction.** The counter row is locked until the transaction ends. Send mail, call another service and render a PDF after it. Everyone who saves a record with the same counter waits, and every waiting save holds a connection of the database pool, so one slow transaction can slow down the whole app. Prisma's defaults set a limit: `maxWait` is 2 seconds to get a connection, `timeout` is 5 seconds for the whole transaction, the wait for the counter included. When one transaction holds the counter longer, the other saves **fail**, and the person sees the general error of the command ("The request could not be saved" in the fixture).
5. **Several counters in one order.** When one transaction takes numbers from two definitions, take them in the same order everywhere, or two transactions can block each other. Postgres then stops one of them, and Prisma reports `P2034`: run the whole transaction again.
6. **The default isolation level.** Do not pass `isolationLevel`: with `RepeatableRead` or `Serializable`, a save that meets another one waits first, and then fails with `P2034` if the first one commits.
7. **One key per model and field.** Two definitions for one field have two counters that do not know about each other, so they can produce the same number, and saving fails. When a field needs two series, give each a different fixed part in the format. A second definition with the same model, field and format throws an error when its file is loaded, except in development, where files are loaded again after each change.

## The format

| Token            | Meaning                                                             |
| ---------------- | ------------------------------------------------------------------- |
| `{n}`, `{n:4}`   | The counter; `{n:4}` adds zeros up to 4 digits (1 to 9 are allowed) |
| `{MM}`           | The month, two digits                                               |
| `{YYYY}`, `{YY}` | The calendar year; `{YY}` works for 2000 to 2099                    |
| `{FY}`, `{FYE}`  | The year in which the fiscal year starts, or ends; four digits      |

Everything else is plain text. `{n}` appears exactly once, and a number can have at most 64 characters, counted with a 9-digit counter.

| `reset`                                     | A new count starts | The format must have                     |
| ------------------------------------------- | ------------------ | ---------------------------------------- |
| `"monthly"`                                 | every month        | `{MM}` and one of `{YYYY}`, `{YY}`       |
| `"yearly"`                                  | every year         | one of `{YYYY}`, `{YY}`, `{FY}`, `{FYE}` |
| `"yearly"` with `yearStartsIn` from 2 to 12 | every fiscal year  | `{FY}` or `{FYE}`                        |
| `"never"`                                   | never              | nothing more                             |

A definition that breaks a rule throws an error with the key and the reason when its file is loaded. In development that is when you open the page or call the command that uses it, not when the server starts. A unit test that imports the file finds the mistake earlier.

**A fiscal year.** `yearStartsIn: 4` starts the year in April, the same for all organizations of the project. With `INV/{n}/{FY}` the day `2028-03-31` gives `INV/1/2027` and `2028-04-01` gives `INV/1/2028`.

## The date of the document

Without `day` the period comes from today in the timezone of the organization. When the document has its own date, pass it. A document dated January and saved in February then continues January:

```ts
const { number } = await nextNumber(tx, context, requestNumbers, {
  day: "2027-01-20",
});
```

`day` is a calendar day, `YYYY-MM-DD`. Check it with Zod in the input schema (`z.iso.date()`): a wrong day throws a `RangeError`, and the person sees only the general error. Decide also how far back or ahead a date may be, because each month or year has its own counter. Pass the date of the document itself, not a `Date` converted by the server: near midnight that can be another day.

## A number typed by a person

`manual` in the definition turns it on, and `claimNumber(tx, context, numbering, text)` takes the text.

| `manual`   | What is accepted                                         |
| ---------- | -------------------------------------------------------- |
| not set    | nothing; the error is `numbering.manual-not-allowed`     |
| `"format"` | a number in the format of the definition                 |
| `"free"`   | one line of text, up to 64 characters, for old documents |

The period comes from the typed number, not from today and not from the date of the document: `REQ/9/03/2027` typed in January moves the counter of March. When the number must agree with the date of the document, check that in your command.

Spaces, and also a line break, at both ends of the text are removed. The result is `{ number, value, skipped }`:

- The number equals or passes the next one: the counter moves up to it. After 5, a manual `REQ/100/01/2027` makes the next number 101, and `skipped` is 94.
- The number is lower: it fills a gap, and the counter stays. When a record has the number already, saving fails with "This number is already taken".
- Free text that does not fit the format: `value` is `null` and the counter stays. **Free text that does fit the format counts as a number and moves the counter.**
- The number is more than `maxSkip` ahead of the counter (10,000 unless the definition says otherwise): refused with `numbering.number-too-far-ahead`. `maxSkip` has no effect without `manual`.

The skipped numbers are not used again by the counter, and nothing moves the counter down. So give the right to type a number to few people, with a permission of its own:

```ts
  permissions: {
    "requests.set-number": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-set-number",
    },
  },
```

`skipped` lets a form ask "Skip 94 numbers?" before the save is final: refuse inside the transaction when `skipped` is above zero and the person has not confirmed, and send the confirmation with the second call. Refuse with a **thrown** error, `throw codedError("<module>.<code>")` from `@/shared/lib/commands/command-errors`: it rolls the counter back. A returned `failure()` does not: the transaction commits, and the numbers stay skipped although no record was saved. The fixture does not ask.

## Show the next number

`previewNextNumber(context, requestNumbers)` reads the counter and reserves nothing: another person can save first. It checks no permission either, so call it on a page that did, and only for a person who sees the number. When the period has no numbers left it throws `numbering.numbers-used-up`: catch that code, or the whole page fails (`src/features/requests/services/preview-request-number.ts` in the fixture). Say in the form that the number can change; the fixture has:

```json
"number-hint": "Leave it empty to use the next number: {number}. It can change until you save."
```

After saving show the number from the result of the command, not the preview.

## Import records with old numbers

1. Insert the rows with their own numbers, in your import.
2. For every period, move the counter to the highest number:

   ```ts
   await prisma.$transaction((tx) =>
     raiseSequence(tx, context, requestNumbers, {
       day: "2027-01-31",
       value: 57,
     }),
   );
   ```

The next number of January is then `REQ/58/01/2027`. `raiseSequence` never moves a counter down, takes any day of the period, and has no `maxSkip`. Without this step a new record gets a number that exists and cannot be saved. The failed save gives the number back, so every retry fails in the same way until you call `raiseSequence`. Do not call `nextNumber` for thousands of rows: each one waits for the counter.

## Change the format, the reset or the fiscal year

- **The format:** change it at any time. The counter belongs to the key and the period, not to the format, so after `REQ/5/01/2027` comes `R-6-01-2027`.
- **`reset`:** change it when a new period starts. The new kind of period has its own counter, which starts at 1, so its numbers can repeat those you have. When you cannot wait, call `raiseSequence` for the new period before the first save.
- **`yearStartsIn`:** take the same care. It changes the period too: when `INV/{n}/{FY}` goes from 1 to 4, a new counter starts and gives `INV/1/2027` again.
- **The key:** do not change it. A new key starts at 1.

## Deleted records and gaps

A deleted record leaves a gap: its number is not given again, because the document can still be in someone's hands. When your numbers must have no gaps, cancel the record instead of deleting it. A manual number that skips some also leaves a gap.

Deleting an organization deletes its counters.

## Sort a list

Sort by `createdAt`, not by the number: as text, `REQ/10/01/2027` comes before `REQ/2/01/2027`. The fixture's list lets a person sort by title and date, and search by number.

## Errors

| Code                             | When                                               | Text                                          |
| -------------------------------- | -------------------------------------------------- | --------------------------------------------- |
| `numbering.number-taken`         | another record of the organization has this number | This number is already taken                  |
| `numbering.number-invalid`       | the typed number does not fit                      | The number does not match the required format |
| `numbering.manual-not-allowed`   | the definition has no `manual`                     | This number cannot be entered by hand         |
| `numbering.number-too-far-ahead` | the typed number passes `maxSkip`                  | This number is too far ahead of the last one  |
| `numbering.numbers-used-up`      | the counter is at 999,999,999                      | This period has no numbers left               |

A command that goes through `runCommand` shows the text in the language of the person. An action written without it returns the code only: pass its result through `translateActionResult`.
