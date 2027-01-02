# Quotes for private customers: plan

Spec: [`2027-01-02-quotes-for-private-customers.md`](../specs/2027-01-02-quotes-for-private-customers.md), accepted. Base: `main` at `f49cc2555`. Task mode: strict.

Integration branch: none. All three tasks are merged before the release of `quotes`.

## Process per task

As in `gato-task`, strict mode: the skeleton first, tests by `test-writer` from the Behaviors, code with locked tests, `test-reviewer` with one pass of mutation tests at the end, gates.

Gates of every task: `npm run verify`, `npm run test:integration`, `gato-code-review`, `gato-ui-screenshots` (light and dark, desktop and 320 px). T3 also `gato-security-review`, because it changes what a person without an account sees.

## Messages and locale

| Key                              | pl                                                                                                 | en                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `quotes.errors.buyer-missing`    | Wybierz klienta tej oferty                                                                         | Choose the customer of this quote                                                  |
| `quotes.field-buyer-kind`        | Klient                                                                                             | Customer                                                                           |
| `quotes.buyer-company`           | Firma                                                                                              | Company                                                                            |
| `quotes.buyer-private`           | Osoba prywatna                                                                                     | Private person                                                                     |
| `quotes.field-private-person`    | Osoba                                                                                              | Person                                                                             |
| `quotes.invalid-private-person`  | Wybierz osobę                                                                                      | Choose a person                                                                    |
| `quotes.col-customer`            | Klient                                                                                             | Customer                                                                           |
| `quotes.no-customer`             | Brak klienta                                                                                       | No customer                                                                        |
| `quotes.customer-erased`         | Dane osobowe usunięte                                                                              | Personal data removed                                                              |
| `quotes.filter-buyer-all`        | Firmy i osoby prywatne                                                                             | Companies and private persons                                                      |
| `quotes.quotes-search` (changed) | Szukaj po numerze lub kliencie                                                                     | Search by number or customer                                                       |
| `quotes.customer-item-gross`     | {amount} z podatkiem                                                                               | {amount} with tax                                                                  |
| `quotes.customer-items-rounding` | Podatek liczymy od sumy, więc suma pozycji może różnić się od kwoty do zapłaty przez zaokrąglenie. | Tax is counted from the sum, so the items may differ from the total by a rounding. |

The labels of the address of a person are the existing keys `contacts.field-street`, `field-postal-code`, `field-city` and `field-country`.

## Waves

| Wave | Tasks | Notes                                                |
| ---- | ----- | ---------------------------------------------------- |
| 1    | T1    | waits for the pull request with people in `contacts` |
| 2    | T2    | waits for T3 of `quotes` (approval)                  |
| 3    | T3    | waits for T4 of `quotes` (sending) and T2            |

## T1. The address of a person

**Branch:** `feat/contacts-person-address` · Depends on: none · Status: todo

Versions: `contacts` minor.

Seams:

- `prisma/schema/contacts.prisma`, `Person`: `street`, `postalCode`, `city`, `country`, each `String?`, with a migration.
- `contracts/contact-text.ts`: `addressFields`, shared by a company and a person (200, 20 and 100 characters, a country as two capital letters).
- `contracts/person.types.ts`: the four fields in `PersonFields`, so `PersonForReference`, `PERSON_FIELDS`, `ERASED_PERSON_FIELDS` and `changedPersonFields` get them.
- `components/person-form.tsx`, `new-person-dialog.tsx`, `person-details.tsx`.

### Behaviors

1. A person with street `"Lipowa 5"`, postal code `"00-001"`, city `"Warszawa"`, country `"PL"` -> the page shows `"Lipowa 5"`, `"00-001 Warszawa"`, `"Poland"`.
2. A person without an address -> saved, and the page has no empty lines.
3. A street of 200 characters -> saved; of 201 -> `core.invalid-input` and nothing is written.
4. Country `"pl"` or `"POL"` -> `core.invalid-input`. Country `""` -> `null`.
5. `createPersonCommand` and `updatePersonCommand` without the four fields (an old tab, an import) -> the saved address stays, and a new person has `null` in all four.
6. A change of only the city -> the event `contacts.person-updated` names `["city"]` and does not carry its value.
7. Removing personal data -> all four are `null`, also for a person in the archive.
8. `requirePerson` -> returns the address. A person of another organization -> `contacts.person-not-found`.
9. Somebody without `contacts.edit` -> `core.denied`, and the address is not changed.
10. In service mode without a confirmation -> `core.service-mode-confirmation-required`, and nothing is written.

### Mutations to kill

- The address left out of `ERASED_PERSON_FIELDS` -> 7.
- A missing field written as `null` on an update -> 5.
- `200` changed to `201` -> 3.
- The value of a field put into the event -> 6.

## T2. A private person as the customer of a draft

**Branch:** `feat/quotes-private-drafts` · Depends on: T1 · Status: todo

Versions: none, `quotes` is not released.

Seams:

- `prisma/schema/quotes.prisma`: `companyId String?`; the migration of the unreleased module is changed in place.
- `contracts/quote.schemas.ts`: `companyId: idSchema.nullable()` in the header, and a rule: `companyId === null` needs a `personId`. With a company, `personId` is the recipient, as today. Without one, it is the customer.
- `services/quote-parties.ts`: without a company, `requirePerson` instead of `requirePersonOfCompany`.
- `services/forget-person.ts`: the rule stays, and a private draft ends with both fields `null`.
- `contracts/quote-list.schemas.ts`: the filter `buyer: "company" | "person" | undefined`.
- `contracts/quote.types.ts`: `customer: { kind: "company" | "person"; name: string | null } | null` in a row, instead of `companyName`.
- `components/quote-header-fields.tsx`, `quote-columns.tsx`, `quotes-table.tsx`, `quote-details.tsx`.

### Behaviors

1. `companyId: null`, a person without a company -> a draft; the list and the page show `"Anna Nowak"`.
2. `companyId: null`, `personId: null` -> `core.invalid-input`, no number is used.
3. `companyId: null` and a person of another organization, a person in the archive, a person with removed data -> `contacts.person-not-found`, `contacts.person-not-found`, `contacts.person-erased`, and nothing is written.
4. A company and a person who is not linked to it -> refused as today.
5. A person who belongs to a company can also be a private customer. The quote has no company, and the prices of that company are not used.
6. Prices: a list for everybody `100`, a list of a group `80` -> a private person gets `100`.
7. A change of "Company" to "Private person" in the form -> the company and the recipient are cleared, and the preview is asked with `companyId: null`. Typed items stay.
8. After a version was sent, a change from a person to a company, back, or to another person -> `core.invalid-input`. The recipient at a company can still be changed.
9. Removed data of a private customer -> an unsent draft has no customer, and the list shows `"No customer"`. A quote that was sent keeps the person, and the list shows `"Personal data removed"`.
10. Submitting a draft without a customer -> `quotes.buyer-missing`, the status stays `draft`. Saving it with a new customer, then submitting -> works.
11. Saving a draft whose private person went to the archive after the last save -> works, as for a company.
12. Search `"nowak"` -> finds quotes of the private person Anna Nowak, and does not find a quote whose recipient at a company has this name. Filter `buyer=person` -> only private. `buyer=x` -> no filter.
13. The page of a company -> its quotes only. A quote of its employee as a private person is not there.
14. Isolation: the list of organization A with a private person -> organization B sees `0` rows.
15. In service mode without a confirmation -> `core.service-mode-confirmation-required`.

### Mutations to kill

- The rule "a company or a person" removed -> 2.
- `requirePerson` removed for a private person -> 3.
- The check before submitting removed -> 10.
- `personId` of a private quote left out of "fixed after sending" -> 8.
- `companyId: null` missing in the filter of private persons or in the search -> 12.

## T3. Sending to a private person, and the page for the customer

**Branch:** `feat/quotes-private-sending` · Depends on: T2 · Status: todo

Versions: none, `quotes` is not released.

Seams:

- `contracts/buyer.schemas.ts`: `kind: z.enum(["company", "person"])` in the saved copy.
- `services/buyer.ts`: `buyerOf(tx, context, { companyId, personId })` for a person: the name, the address, `identifierValue: null`, `person: null`.
- `contracts/customer-quote.types.ts`: `gross: string | null` in `CustomerItem`, `null` for a company.
- `components/customer-quote-view.tsx`, `item-view.tsx`.

### Behaviors

1. A quote for Anna Nowak, `"Lipowa 5"`, `"00-001"`, `"Warszawa"`, `"PL"` -> after sending, `buyer` is `{ kind: "person", name: "Anna Nowak", identifierValue: null, street: "Lipowa 5", postalCode: "00-001", city: "Warszawa", country: "PL", person: null }`.
2. Her address changes or her data is removed after sending -> the page of the customer still shows the old copy.
3. A person without an address -> can be sent, and the page shows only the name.
4. An approved version whose customer was removed -> sending gives `quotes.buyer-missing`, no link is made, the status stays `approved`.
5. Two items of `0.33` PLN net with 23% tax, one each -> both items show `0.41` with tax, the totals show net `0.66`, tax `0.15`, gross `0.81`, and the note about rounding is there.
6. The same quote for a company -> items have no amount with tax, `gross` of each item is `null`, and there is no note.
7. A rate of 0% -> the amount with tax is the same as the net amount.
8. Currency `JPY`, an item of `105` net with 10% -> `116` with tax (`115.5` rounded as the tax of a rate is).
9. The data sent to the browser for a private person has no email and no phone.
10. Accepting works as for a company.

### Mutations to kill

- The sum of items with tax used as the total -> 5.
- The condition on `kind` removed from `gross` or from the note -> 6.
- The check of the customer before sending removed -> 4.
- The email added to the copy of a private person -> 1 and 9.

## Versions

`contacts` gets a minor version in T1. `quotes` gets its first version in its release, after T3.
