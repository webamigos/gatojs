# Own fields in the sales modules, and own rules of a quote: spec

Date: 2027-01-02 · Status: accepted

This spec replaces decision 10 of [the extensibility design](2026-11-22-extensibility-design.md) ("no custom fields in the first version"). The reason to revisit it is the one written there: the first projects showed the need. Companies that sell have the same contacts, products and quotes, but each has a few fields and a few rules of its own.

## Goals

1. A project describes a field of its own in one place, and it shows in the form, on the page, in the list, in the filters and in the export, without a change in a GatoJS file.
2. The first places are a company, a person, a product and a quote.
3. Adding, changing or removing a field needs no migration, and an old record never stops working.
4. A project adds its own reason why a quote needs an approval, and its own condition before a quote is sent.
5. Own fields keep every rule of the modules: organizations, service mode, permissions, removal of personal data, a sent quote that never changes.

## Non-goals

- A screen where an administrator adds fields. Fields are code, and a developer or an agent adds them (D1).
- Own fields in other modules, in items of a quote, in variants, in price lists and in inquiries. The mechanism allows it later.
- Formulas, fields that depend on other fields, and permissions of a single field.
- Sorting a list by an own field.
- A different process of a quote. A project that needs one builds it on `workflows`.

## Current state

| Claim                                                                          | Status   | Evidence or correction                                                                                                                                     |
| ------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A project can already describe form fields in code, and a module collects them | verified | `defineSignupFields` in `src/shared/lib/modules/signup-fields.ts`, one file `signup.ts` in a module, used by `legal`                                       |
| A workflow transition describes fields and the form is made from them          | verified | `input.fields` in `src/features/workflows/define-workflow.ts`                                                                                              |
| The signup fields can be used as they are                                      | wrong    | They have no number, day or long text, and nothing about a list. They show the way to declare, not the types                                               |
| Companies, people and products have no free place for more data                | verified | `prisma/schema/contacts.prisma`, `prisma/schema/catalog.prisma`: plain columns only                                                                        |
| The lists of contacts and products can be exported                             | wrong    | Only `audit-logs` and `organizations` have `list-exports.ts`. The export of these lists is a part of this work (D8)                                        |
| Removing personal data clears a fixed list of columns                          | verified | `ERASED_PERSON_FIELDS` in `src/features/contacts/services/person-fields.ts`                                                                                |
| The reasons for an approval are counted in one place                           | verified | `reasonsToApprove` in `src/features/quotes/services/approval-reasons.ts`, called by `draft-content.ts`                                                     |
| The page of a quote accepts only known reasons                                 | verified | `approvalReasonSchema` is an enum, and `get-quote-query.ts` parses each saved reason with it. It must accept reasons of a project                          |
| The checks before sending are in one place                                     | verified | `sendVersion` in `src/features/quotes/services/send-version.ts`                                                                                            |
| A hook `before` on `quotes.send` could hold the condition                      | verified | It can refuse, but it gets only the ids, runs before the lock, and the page cannot say in advance what is missing. That is why D10 adds a point of its own |

## Decisions

### D1. Who adds a field

Alternatives: (a) the project, in code; (b) an administrator, on a screen; (c) both.
Recommendation: (a). A field in code has a type, a test, a translation and a history in the repository, and every organization of the app has the same ones. A screen like that is a product of its own. The way of saving (D2) leaves it possible later.
Decided by: the owner, 2027-01-02

### D2. Where the values are saved

Alternatives: (a) one JSON column `own_fields` on each of the four models; (b) a table of values, one row for each field; (c) a model of the project next to the company, with real columns.
Recommendation: (a). No migration for a new field, one read with the record, and one save in the same transaction. A filter by a value works in Postgres and a project can add an index for a field that it filters often. (b) needs a join for each field of a list. (c) stays open for a project with a lot of data of its own, as today.
Decided by: the owner, 2027-01-02

### D3. How a field is described

One file `own-fields.ts` in a module of the project:

```ts
export const ownFields = defineOwnFields({
  "contacts.company": [
    {
      key: "segment",
      kind: "choice",
      labelKey: "own-segment",
      options: {
        retail: "own-segment-retail",
        wholesale: "own-segment-wholesale",
      },
      required: true,
      inList: true,
      filter: true,
    },
    { key: "opened-on", kind: "day", labelKey: "own-opened-on" },
  ],
});
```

Texts are keys in the messages of that module. Two modules may add fields to the same model. The saved key is `<module>.<key>`, so they never meet. A wrong description (a repeated key, a choice without options, a filter on a long text) stops the app at the start, with the name of the file.

Kinds: `text`, `long-text`, `number`, `day`, `yes-no`, `choice`, `link`. A field may also have its own Zod `schema`, which runs after the check of the kind.

Alternatives: (a) as above; (b) in `src/gato.config.ts`.
Recommendation: (a), the same as events, slots and jobs. A module that is removed takes its fields with it.
Decided by: the owner, 2027-01-02

### D4. Old records and changed descriptions

- A new required field does not break old records. The page says "Not given", and the form asks for it at the next save.
- A command without `ownFields` keeps the saved values, so an integration written earlier still works. With `ownFields` only the fields it names change.
- A removed field disappears from the screens, and its values stay in the database. A field that comes back shows them again. A sent version of a quote is the exception, see D7.
- A removed option of a choice stays on records that have it, with its saved value as the text, and cannot be chosen again.

Alternatives: (a) as above; (b) values of a removed field are deleted.
Recommendation: (a), because a mistake in the code must not delete data. The documentation gives the SQL that removes the values for good.
Decided by: the owner, 2027-01-02

### D5. Forms and pages

Own fields are a section at the end of the form and of the page, with the title "More information", in the order from the file. A module may name its section (`sectionKey`).

Alternatives: (a) one section at the end; (b) a chosen place among the built-in fields.
Recommendation: (a). It looks tidy with one field and with ten, and a change of the built-in form does not move them.
Decided by: the owner, 2027-01-02

### D6. Lists, filters and search

- `inList: true` adds a column. People can hide it with the button of columns.
- `filter: true` works for a choice and yes-no. A list shows at most three such filters.
- `search: true` adds a text field to the search of the list.

Alternatives: (a) as above; (b) also filters by a range of numbers and days, and sorting.
Recommendation: (a) for 1.0. Sorting by a value inside JSON cannot use an ordinary index, and it would be slow on long lists.
Decided by: the owner, 2027-01-02

### D7. A quote: what the customer sees

Values are saved with the **version** of a quote, so a sent version never changes, and a new version starts with a copy. A field with `isForCustomer: true` also shows on the page of the customer. At the start a field is only for the team.

Sending a version also saves what the customer sees of each marked field with a value: its key, and its label and the value as shown in every language of the project, because the page uses the language of the visitor. The page of the customer and the sent version in the app read this saved copy, not the code. So a field that is later renamed, hidden from customers or removed changes drafts and new versions, and never a version that was sent.

Own fields of a company or a product are not copied into a quote.

Alternatives: (a) as above; (b) every own field is visible to the customer.
Recommendation: (a). A field for the team that appears on the page of a customer cannot be taken back.
Decided by: the owner, 2027-01-02

### D8. Export

The lists of companies, people, products and quotes get an export (`list-exports.ts`), with the built-in columns and every own field that is not a long text.

Alternatives: (a) exports are a part of this work; (b) later.
Recommendation: (a). The export is a module that is ready, and own fields without it are lost in the most common report.
Decided by: the owner, 2027-01-02

### D9. Personal data, events and the log

- Removing the personal data of a person clears all own fields of this person. A project cannot turn it off for one field.
- The events keep `changedFields`, with names such as `ownFields.sales.segment` and no values.
- Values are not written to the log of the app.

Alternatives: (a) as above; (b) a mark on each field that says whether it is personal.
Recommendation: (a). Nobody remembers the mark, and the mistake would be found too late.
Decided by: the owner, 2027-01-02

### D10. Own rules of a quote

One file `quote-rules.ts` in a module of the project:

```ts
export const quoteRules = defineQuoteRules({
  approvalReasons: [
    {
      key: "large-quote",
      labelKey: "reason-large-quote",
      applies: ({ currency, net }) =>
        currency === "EUR" && isAbove(net, "50000"),
    },
  ],
  beforeSending: [
    {
      key: "delivery-date",
      labelKey: "missing-delivery-date",
      isMet: ({ ownFields }) => Boolean(ownFields["sales.delivery-date"]),
    },
  ],
});
```

- Both get the same facts: amounts, currency, items, own fields of the version, and the ids of the customer and of the salesperson. The own fields always contain every declared field of a quote, with `null` for an empty one, also when the version was saved before the field was added. The functions may be asynchronous and read the database through `tx`, within the organization.
- A reason is counted when a draft is saved and again when it is submitted, like the built-in ones. When approvals are turned off in the settings, own reasons do not count either.
- A condition is checked inside the transaction that sends the quote. The page of an approved quote lists the conditions that are not met, and the button "Send" is blocked until they are.
- A rule that throws stops the operation, and the log says which one. A broken rule never lets a quote through.
- A saved reason whose rule was removed shows as "Another reason".

Alternatives: (a) as above; (b) only a hook `before` on the commands; (c) a screen with rules.
Recommendation: (a). A hook can refuse, but it cannot add a reason, and it cannot tell the salesperson earlier what is missing.
Decided by: the owner, 2027-01-02

### D11. Messages

Messages visible to users are keys with text in `pl` and `en`: `more-information` ("Więcej informacji" / "More information"), `reason-other` ("Inny powód" / "Another reason"), `sending-blocked` ("Przed wysłaniem uzupełnij:" / "Before sending, complete:"). Texts of own fields and rules belong to the module of the project.

## Order of work

1. The core: `defineOwnFields`, its registry, the checks of values, the section of a form and of a page.
2. Companies and people, with lists, filters, export and the removal of personal data.
3. Products.
4. Quotes: own fields of a version and the page of the customer.
5. Own rules of a quote.
6. `gato new own-field`, the guide, and a section in the skill `gato-extend`.

Tasks 2 and 3 can go side by side. Task 5 does not need 2 and 3.

## Open questions

None. The owner accepted every recommendation on 2027-01-02: fields are defined in code (D1), one section at the end of the form (D5), the customer sees only the fields marked for them (D7), the switch of approvals also turns off own reasons (D10), and the exports of the four lists belong to this work (D8).
