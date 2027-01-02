# Own fields in the sales modules, and own rules of a quote: plan

Spec: [`2027-01-02-own-fields-and-quote-rules.md`](../specs/2027-01-02-own-fields-and-quote-rules.md), accepted. Base: `main` at `be972b191`. Task mode: strict.

Integration branch: none. The modules are `experimental`. Without a file `own-fields.ts` or `quote-rules.ts` in a project, nothing changes on any screen, so each task can go to `main` alone.

## Process per task

As in `gato-task`, strict mode: the skeleton first, tests by `test-writer` from the Behaviors, code with locked tests, `test-reviewer` with one pass of mutation tests at the end, gates.

Gates of every task: `npm run verify`, `npm run test:integration` for T3 to T6, `gato-code-review`. T2 to T6: `gato-ui-screenshots`, light and dark, desktop and 320 px, with a module made only for the screenshots. T5: `gato-security-review`, because the page of the customer shows more.

GatoJS itself declares no own fields. Tests give the functions their own definitions or replace the generated registry, and no test needs a project.

## Details that the spec leaves open

1. **The language of the customer.** A quote has no language of its own: the page of the customer uses the language of the visitor. So the copy saved at sending holds the label and the value in every language of the project. A language added later shows the default language.
2. **Creating without `ownFields`.** A command that creates a record and gets no `ownFields` at all saves it, also when a field is required, so an inquiry or an integration can still create a company. With `ownFields`, all required fields are checked.
3. **Updating.** A required field is checked only when `ownFields` names it. The form always names every field.
4. **Yes or no.** Three states: yes, no, not given. Such a field cannot be required. The filter "No" shows only a saved "no".
5. **Numbers** are saved as decimal text, like amounts, and days as `YYYY-MM-DD`.
6. **Columns of an export** are built at the start of the app. `defineListExport` gets a second way to give columns, a function, which runs when the export runs, so the registries do not import each other in a circle.
7. **A condition before sending** is usually fixed in a draft. The page of an approved quote already has "Reopen", and the list of missing things is shown next to it.

## Messages and locale

| Key                                | pl                                           | en                                                 |
| ---------------------------------- | -------------------------------------------- | -------------------------------------------------- |
| `core.own-fields.more-information` | Więcej informacji                            | More information                                   |
| `core.own-fields.not-given`        | Nie podano                                   | Not given                                          |
| `core.own-fields.required`         | Uzupełnij to pole                            | Fill in this field                                 |
| `core.own-fields.wrong-value`      | Ta wartość jest nieprawidłowa                | This value is not correct                          |
| `core.own-fields.too-long`         | Ten tekst jest za długi                      | This text is too long                              |
| `core.own-fields.yes`              | Tak                                          | Yes                                                |
| `core.own-fields.no`               | Nie                                          | No                                                 |
| `quotes.reason-other`              | Inny powód                                   | Another reason                                     |
| `quotes.sending-blocked`           | Przed wysłaniem uzupełnij:                   | Before sending, complete:                          |
| `quotes.errors.sending-not-ready`  | Oferta nie spełnia jeszcze warunków wysłania | The quote does not meet the conditions to send yet |
| `contacts.permission-export`       | Eksport firm i osób                          | Export companies and people                        |
| `catalog.permission-export`        | Eksport produktów                            | Export products                                    |
| `quotes.permission-export`         | Eksport ofert                                | Export quotes                                      |

Headers of the exports are keys in `en` and `pl`, listed in the pull request of each task.

## Waves

| Wave | Tasks  | Notes                                                            |
| ---- | ------ | ---------------------------------------------------------------- |
| 1    | T1     | core and the generator of `gato-cli`                             |
| 2    | T2     | components, used by all later tasks                              |
| 3    | T3, T4 | different modules, side by side                                  |
| 4    | T5, T6 | both edit `quotes`, so one after the other; T6 needs facts of T5 |
| 5    | T7     | the scaffold and the documentation                               |

## T1. Descriptions, the registry and the checks of values

**Branch:** `feat/own-fields-core` · Depends on: none · Status: todo

Versions: `core` and `gato-cli`, minor.

Seams:

- `src/shared/lib/own-fields/define-own-fields.ts`: `defineOwnFields(fields)`, type `OwnFieldDefinition`, `OWN_FIELD_MODELS = ["contacts.company", "contacts.person", "catalog.product", "quotes.quote"]`, `ownFieldProblems(entries)`, `assertOwnFields(entries)`.
- `src/shared/lib/own-fields/own-field-values.ts`: `ownFieldsInputSchema`, `checkOwnFields(fields, { typed, saved, isNew }): { values, changed } | { problems }`, `readOwnFields(fields, saved): OwnFieldValues`, where every declared field is present and an empty one is `null`.
- `src/shared/lib/own-fields/index.ts`: `ownFieldsOf(model)`, from the registry, only of modules that are on.
- `packages/gato-cli/src/generate/registry.ts`: `own-fields.ts` with the export `ownFields` goes to `src/modules.data.generated.ts` as `ownFieldEntries`, and a file without the export is reported as for `list-exports.ts`.
- `EXTENSION_POINTS.md` through `extension-points.json` of the core.

### Behaviors

1. Module `sales` with the key `"segment"` -> the saved key `"sales.segment"`. Module `service` with the same key -> `"service.segment"`, and both exist.
2. A repeated key in one model, a key `"Opened On"`, a `choice` without options, `filter: true` on `text`, `search: true` on `number`, `required: true` on `yes-no`, a fourth field with a filter for one model, `isForCustomer` outside `quotes.quote`, an unknown model `"contacts.firm"` -> the start stops with one error that lists every problem with `src/features/sales/own-fields.ts`.
3. `text` `"  Acme  "` -> `"Acme"`. `"   "` -> `null`. 200 characters -> saved, 201 -> `too-long`. `long-text`: 5000 and 5001. A character that Postgres cannot store -> `wrong-value`.
4. `number` `"12,50"` and `"12.50"` -> `"12.5"`. `"12a"`, `"1e5"` -> `wrong-value`.
5. `day` `"2027-02-28"` -> saved. `"2027-02-30"` -> `wrong-value`.
6. `link` `"https://example.com/a"` -> saved. `"javascript:alert(1)"`, `"example"` -> `wrong-value`.
7. `choice` `"retail"` -> saved. `"other"` -> `wrong-value`. A removed option that is the saved value and is sent again -> stays. The same removed option on another record -> `wrong-value`.
8. An unknown key `"sales.nothing"` -> `wrong-value`, nothing is saved.
9. `typed` is `undefined` -> the saved values, `changed` is empty, also for a new record with a required field.
10. `{ "sales.segment": "retail" }` on a record with `{ "sales.segment": "wholesale", "sales.opened-on": "2027-01-02", "old.field": "x" }` -> `segment` changes, both others stay, `changed` is `["ownFields.sales.segment"]`.
11. A new record with `{}` and a required field -> `required` at `"sales.segment"`. An update with `{ "sales.opened-on": null }` -> saved, although `segment` is empty.
12. An own `schema` that refuses `"AB"` -> `wrong-value`. It runs after the check of the kind, and never for an empty value.
13. `readOwnFields` of `null`, `[]`, `"text"` -> every field `null`. A value saved with another kind (`"abc"` for a `number`) -> `null`.
14. Keys `"__proto__"` and `"constructor"` -> `wrong-value`, and no object gets a new property.
15. A module that is off -> its fields are not in `ownFieldsOf`, and its saved values stay after an update.

### Mutations to kill

- The saved values of unknown fields dropped at an update -> 10 and 15.
- The comparison with the saved option removed -> 7.
- The prefix of the module removed -> 1.
- The check of the protocol of a link removed -> 6.

## T2. The section of a form, of a page, and the parts of a list

**Branch:** `feat/own-fields-components` · Depends on: T1 · Status: todo

Versions: `core`, minor.

Seams:

- `src/shared/components/own-fields/own-fields-section.tsx`: `<OwnFieldsSection fields control errors readOnly />` for a form with the name `ownFields`.
- `own-fields-details.tsx`: `<OwnFieldsDetails fields values />`, for a server and a client component.
- `own-field-columns.tsx`: `ownFieldColumns(fields, { text, format })` for the table. `own-field-filters.tsx`: filters for the toolbar.
- `src/shared/lib/own-fields/own-field-where.ts`: `ownFieldFilterWhere(fields, filters)`, `ownFieldSearchWhere(fields, text)`. `own-field-text.ts`: `ownFieldText(field, value, { text, format })`.
- `src/shared/lib/list/list-export.ts`: `columns` may be a function. `own-field-export.ts`: `ownFieldExportColumns(fields)`.

### Behaviors

1. No fields -> no section, no title, no column, no filter.
2. Two fields of `sales` -> a section `"More information"` with both in the order of the file. `sectionKey` -> its text as the title. Fields of two modules -> one section for each module that names its own, and one shared for the rest.
3. Each kind has a label joined with its control, a required one is marked, and an error is read with the field.
4. A `choice` whose saved option was removed -> it shows `"old-option"` as the chosen value, and after choosing another one it is not offered.
5. The page: an empty field -> `"Not given"`, `true` -> `"Yes"`, `"1234.5"` -> `"1 234,5"` in `pl` and `"1,234.5"` in `en`, a link -> an anchor with `rel="noopener noreferrer"`.
6. A filter `retail` in the address -> only records with `"retail"`. A value that is not an option -> the filter is ignored, as in other lists.
7. A search `"ABC"` with a field `search: true` with `"xabcx"` -> found. `"%"` finds only a record with this character.
8. An export: a `number` is a number in `xlsx`, a `day` is a day, `long-text` is left out, a text that starts with `=` is written as a text.
9. A static `columns` list works as before. A function that returns two columns with the same key -> `ListExportError` at the start of the export.

### Mutations to kill

- `long-text` in an export -> 8.
- The option check of a filter removed -> 6.
- The escape of `%` and `_` removed -> 7.

## T3. Companies and people

**Branch:** `feat/own-fields-contacts` · Depends on: T2, the address of a person · Status: todo

Versions: `contacts`, minor. It requires the new `core`. `list-export` stays optional.

Seams:

- `prisma/schema/contacts.prisma`: `ownFields Json @default("{}") @map("own_fields")` in `Company` and `Person`.
- `contacts.create-company`, `update-company`, `create-person`, `update-person` get `ownFields`. Lists, pages and forms use the parts of T2.
- `person-fields.ts`: `ERASED_PERSON_FIELDS` also clears `ownFields`.
- `list-exports.ts`: `contacts.companies`, `contacts.people`, permission `contacts.export`.

### Behaviors

1. A company saved with `{ "sales.segment": "retail" }` -> the page shows the label of the option, and the event `contacts.company-updated` has `changedFields: ["ownFields.sales.segment"]` and no value.
2. Only an own field changed -> saved, `updatedAt` moves, and a second person with the old page gets `core.record-changed`.
3. Nothing changed -> no event.
4. `ownFields` left out -> the saved values stay, in both update commands.
5. A wrong value -> `core.invalid-input`, nothing is saved, also not the built-in fields from the same form.
6. Removing the personal data of a person -> `own_fields` is `{}`, also values of a module that is off and of removed fields.
7. The list of companies with `inList`, `filter` and `search`, together with the built-in filters and the archive. The same for people.
8. An export has the built-in columns and the own ones, and the same rows as the filtered list. Without `contacts.export` -> the button is hidden and the address of the export refuses.
9. An export does not contain a person whose data was removed.
10. Isolation: a filter or an export of organization A never has a record of B with the same value. An update with the id from B -> `contacts.company-not-found`, and the record of B stays.
11. Service mode without a confirmation -> `core.service-mode-confirmation-required`.

### Mutations to kill

- `ownFields` left out of the erased fields -> 6.
- `organizationId` removed from an export source -> 10.
- The value put into the event -> 1.

## T4. Products

**Branch:** `feat/own-fields-catalog` · Depends on: T2 · Status: todo

Versions: `catalog`, minor.

Seams:

- `prisma/schema/catalog.prisma`: `ownFields` in `Product`. `catalog.create-product`, `catalog.update-product`. `list-exports.ts`: `catalog.products`, permission `catalog.export`.

### Behaviors

1. Behaviors 1 to 5, 7, 8, 10 and 11 of T3, for a product and the event `catalog.product-updated`.
2. An export has no costs and no margins, for everyone. `costs-leak-fixture.ts` lists the new query.
3. A product with three variants is one row in the export.

### Mutations to kill

- A cost in the source of the export -> 2.
- `organizationId` removed from the source -> 1.

## T5. Own fields of a quote and the page of the customer

**Branch:** `feat/own-fields-quotes` · Depends on: T2, quotes for private customers · Status: todo

Versions: `quotes`, minor.

Seams:

- `prisma/schema/quotes.prisma`: `QuoteVersion.ownFields Json @default("{}")` and `customerFields Json?`.
- `services/customer-fields.ts`: `customerFieldsOf(fields, values): CustomerField[]`, `CustomerField = { key: string; texts: Record<string, { label: string; value: string }> }`, and `readCustomerFields(saved, locale)`.
- `draft-content.ts`, `copied-content.ts`, `insert-version.ts`, `send-version.ts`, `customer-quote.ts`, the form, the page and the list of quotes. `list-exports.ts`: `quotes.quotes`, permission `quotes.export`.

### Behaviors

1. A draft with `{ "sales.delivery-date": "2027-03-01" }` -> saved with the version. A new version starts with the same value, and a change in version 2 does not change version 1.
2. An update of a version that is not a draft -> refused as today, and the values stay.
3. A field without `isForCustomer` -> it is in no answer for the page of the customer, also not in the data sent to the browser.
4. A marked field -> the page of the customer shows `"Termin dostawy"` and `"1 marca 2027"` in `pl`, `"Delivery date"` and `"March 1, 2027"` in `en`. An empty one is not shown.
5. After sending: the label renamed, `isForCustomer` removed, the field removed, the module turned off -> the sent version shows the same as on the day of sending, to the customer and in the app.
6. A field marked after sending -> a sent version does not show it.
7. A language added to the project after sending -> the texts of the default language.
8. A version sent before this task (`customerFields` is `null`) -> the page works and shows no own fields.
9. The preview of a draft shows what the customer will see, from the current description.
10. The customer is a private person -> the same as 4.
11. Removing the personal data of a person who is the customer -> own fields of their quotes are treated like the other texts of these quotes, as `forget-person.ts` does today, and a test states it.
12. The list, its filters and the export use the current version. Isolation and service mode as in T3.

### Mutations to kill

- The filter on `isForCustomer` removed -> 3.
- The saved copy replaced by the current description -> 5.
- The copy of the values to a new version removed -> 1.

## T6. Own rules of a quote

**Branch:** `feat/quote-rules` · Depends on: T5 · Status: todo

Versions: `quotes` and `gato-cli`, minor.

Seams:

- `src/features/quotes/define-quote-rules.ts`: `defineQuoteRules({ approvalReasons, beforeSending })`, `QuoteFacts = { currency, net, tax, gross, items, ownFields, companyId, personId, ownerId, tx }`, `isAbove(amount, limit)`.
- The generator puts `quote-rules.ts` into `src/server-registry.generated.ts`.
- `services/own-rules.ts`: `ownApprovalReasons(facts)`, `unmetConditions(facts)`. `approval-reasons.ts` joins them after the built-in ones. `approvalReasonSchema` accepts `"<module>.<key>"`.
- `send-version.ts` and `get-quote-query.ts` use `unmetConditions`.

### Behaviors

1. `large-quote` above `"50000"` EUR: `net` `"50000"` -> no reason, `"50000.01"` -> `["sales.large-quote"]`, and the page shows its text. In PLN -> no reason.
2. A built-in reason and an own one -> both, the built-in first. Two own -> the order of the file.
3. Approvals turned off -> no own reason.
4. The amount lowered and saved again -> the reason is gone, and `confirm` works. The rule added after saving a draft -> counted at `submit` and at `confirm`, and `confirm` refuses with `quotes.approval-needed`.
5. A saved reason whose rule was removed -> `"Another reason"`, and the page works.
6. An empty `delivery-date` -> the page of an approved quote lists `"Before sending, complete:"` with the text of the condition, the button is blocked, and `quotes.send` called by hand -> `quotes.sending-not-ready`, the version stays `approved`, no link and no mail.
7. The date filled -> sent.
8. A field added after the version was saved -> the facts have `null` for it, and the condition is not met.
9. A rule that throws in a draft, at submitting and at sending -> the operation fails with `quotes.save-failed` or its own code of the command, nothing is saved, and the log has `"sales.large-quote"` and no amounts.
10. A rule that throws on the page -> the page opens, and sending is blocked.
11. `tx` is the transaction of the command, so the tenant guard covers it. With `security.requestTenantGuard` set to `"error"`, a rule that reads another organization -> `TenantScopeError`, and the operation fails. With `"warn"` the read is only logged, as for any code of a command, and the guide says so.
12. A repeated key or a key with a space -> the start stops with the name of the file.
13. A module that is off -> its rules do not run.

### Mutations to kill

- The check in `sendVersion` removed, with only the page left -> 6.
- `>` changed to `>=` in `isAbove` -> 1.
- An error of a rule treated as "does not apply" or "is met" -> 9 and 10.
- The switch of approvals ignored -> 3.

## T7. The scaffold and the documentation

**Branch:** `feat/new-own-field` · Depends on: T3, T4, T5, T6 · Status: todo

Versions: `gato-cli`, minor.

Seams:

- `npx gato new own-field <feature> <model> <key> --kind <kind>`: makes or extends `own-fields.ts`, and adds the label to every language of the project. `--dry-run` and `--json` as in the other kinds.
- A section in `gato-extend`, a row in the Task Router of `AGENTS.md` within its limit of bytes, and pages in the documentation: own fields, own rules, an index for a field that is filtered often, and the SQL that removes old values.

### Behaviors

1. `gato new own-field sales contacts.company segment --kind choice` in a project without the file -> the file with one field and two example options, labels in each language, and `gato generate` and the types pass.
2. Run again with another key -> the field is added at the end, and the rest of the file stays.
3. The same key again -> exit code 1, nothing changes.
4. An unknown model or kind -> exit code 1 with the list of the allowed ones.
5. `--dry-run` -> no file changes.
6. A generated project with one field of each kind -> `npm run verify` passes.

### Mutations to kill

- The check of a repeated key removed -> 3.

## Versions

Each task bumps its modules as written above. A release comes after T6 at the earliest, and T7 goes with it. The website and the examples describe own fields only after the release.
