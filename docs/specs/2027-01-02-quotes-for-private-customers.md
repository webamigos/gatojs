# Quotes for private customers: spec

Date: 2027-01-02 · Status: accepted by the owner on 2027-01-02

A company that sells to homes (windows, furniture, heat pumps, renovations) makes quotes for a person, not for a company. Today a quote must have a company, so a salesperson would have to invent one.

## Goals

1. A quote is for a company or for a private person from `contacts`.
2. The rest of the way stays the same: counting, approval, sending, the page for the customer, the answer.
3. The address of the person is in the sent quote, as it is for a company.

## Non-goals

- A quote without any contact.
- Prices entered and counted with tax included.
- Consumer law texts (withdrawal, guarantees). A company puts them into the terms of the quote.
- Households with several people.

## Current state

Checked on `feat/quotes` and `feat/quotes-send`, which are not merged yet.

| Claim                                                                               | Status   | Evidence or correction                                                                                      |
| ----------------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| A quote needs a company                                                             | verified | `companyId String` in `prisma/schema/quotes.prisma`, `requireCompany` in `services/quote-parties.ts`        |
| The recipient must be linked to that company                                        | verified | `requirePersonOfCompany` in `services/quote-parties.ts`                                                     |
| A person can be in contacts without a company                                       | verified | `Person` has no company field; the link is the separate model `CompanyPerson`                               |
| A person has an address                                                             | wrong    | `Person` has a name, an email and a phone. Only `Company` has a street, a postal code, a city and a country |
| Prices can be found without a company                                               | verified | `companyId: string \| null` in `services/price-items.ts`; the preview already asks this way                 |
| The sent version keeps its own copy of the buyer                                    | verified | `contracts/buyer.schemas.ts` on `feat/quotes-send`: one name, one address and an optional person            |
| Removing the data of a person takes them out of drafts                              | verified | `services/forget-person.ts` sets `personId` to null, and keeps the person in a quote that was sent          |
| `quotes` is not released, so its tables can change without a migration for projects | verified | No `gato/modules/quotes.json` on `main`                                                                     |

## Decisions

### D1. How a private customer is stored

Alternatives: (a) `companyId` may be empty, and then the person is the buyer; (b) a hidden company is made for each person; (c) a third model, "customer", above both.
Recommendation: (a). One field changes. (b) fills the list of companies with things that are not companies. (c) changes every module for one case.

The rule "a company or a person" is checked by the server when a draft is saved. It is not a constraint in the database, because of D4.

### D2. The form

Alternatives: (a) a choice "Company / Private person" at the top of the form; (b) two forms.
Recommendation: (a). "Company" is chosen at the start. A change of the choice clears the company and the recipient, and the prices are counted again.

### D3. The address of a person

Alternatives: (a) `street`, `postalCode`, `city` and `country` in `Person`, all optional; (b) an address typed in each quote.
Recommendation: (a), with the same lengths and checks as for a company. Removing personal data removes the address too.

### D4. Removing the data of a private customer

Alternatives: (a) a draft stays without a buyer and cannot be submitted or sent until somebody chooses one; (b) the draft is deleted.
Recommendation: (a), because the draft can have hours of work in it. The list shows "No customer". A sent quote keeps its copy, as today.

### D5. Prices

Alternatives: (a) the price lists that are for everybody; (b) a separate mark "price list for private customers".
Recommendation: (a) in 1.0. A group of customers belongs to a company, so a person has none.

Decided by: the owner, 2027-01-02, as recommended

### D6. What the customer sees

Alternatives: (a) items net, then the tax and a large total with tax, as for a company; (b) for a private person each item also shows its amount with tax.
Recommendation: (b). A private person compares prices with tax. The amounts of items with tax are only shown; the total is still counted by rate, and a note says that the sum of items can differ from it by a rounding.

Decided by: the owner, 2027-01-02, as recommended

### D7. Messages

Every message is an i18n key with a text in `pl` and `en`, not a literal.

## Tasks, if accepted

1. `contacts`: the address of a person (form, page, removal of data).
2. `quotes`: the buyer as a person in the draft, the list, the filters and the page.
3. `quotes`: the buyer as a person in sending and on the page for the customer.

All three before the release of `quotes`, so that no project migrates a required column.

## Open questions

None. Both questions were answered by the owner on 2027-01-02: amounts with tax next to each item (D6), and no separate price lists for private customers in 1.0 (D5).
