# From an enquiry to an accepted quote: overview of the modules

Date: 2027-01-01 · Status: accepted by the owner on 2027-01-01, with the changes in [Decisions](#decisions)

A manufacturer or a distributor goes from an enquiry to an accepted quote in one app. The people: a salesperson, a head of sales who approves discounts, an administrator of prices, and a customer without an account.

## Goals

1. Name the modules, what each one owns and what it must not know.
2. Say what GatoJS already has, so that nothing is built twice.
3. Find the gaps in today's modules before anyone writes code on top of them.
4. Ask the business questions once, and keep the answers.

## Non-goals

A sales funnel and forecasts, mass mailing, invoices, synchronization with a CRM, a mailbox, a calendar and an AI assistant. [Where they plug in later](#where-the-rest-plugs-in-later) lists the places. This document has no code and decides no fields; the specs do.

## Current state

Checked at `e87448e6b`.

### How modules work

| Claim                                                                                                                          | Status   | Evidence or correction                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Specs are in `docs/specs/`, in English, named `YYYY-MM-DD-<slug>.md`, from one template                                        | verified | `.agents/skills/gato-spec/SKILL.md`, `.agents/skills/gato-spec/template.md`                                                                                                   |
| A module is `src/features/<x>/module.ts` plus a manifest `gato/modules/<x>.json` with its files, version and dependencies      | verified | `.agents/skills/gato-new-module/SKILL.md`, `packages/gato-cli/src/manifest/schema.ts`                                                                                         |
| `npx gato add` installs a module with everything in its `requires`, and `remove` refuses while another module needs it         | verified | `packages/gato-cli/src/assemble/resolve-modules.ts`, `packages/gato-cli/src/commands/remove.ts`                                                                               |
| A module can ask for a version of another module                                                                               | wrong    | `requires` is a list of names. Only the core has a range: `requiresCore`                                                                                                      |
| The project makes its own migrations after `add` and `update`                                                                  | verified | `docs/22-numbering-module.md`, "Install"                                                                                                                                      |
| A model of one module can have a Prisma relation to a model of another module                                                  | wrong    | Back-relations are written only into `User` and `Organization` (`packages/gato-cli/src/generate/targets.ts:163-172`). A line for any other model is left out without an error |
| A module can add a part to a page of another module without an import                                                          | verified | slots, events and generated registries: `EXTENSION_POINTS.md`                                                                                                                 |
| Roles of an organization are `owner`, `admin`, `member`; a module adds permissions, a project adds roles such as "salesperson" | verified | `src/shared/lib/modules/define-module.ts`, `organizationRoles` in `src/gato.config.ts`                                                                                        |

### What already exists from this scope

| Need                                                                               | Status                                                    | Evidence or correction                                                                                                                                                                     |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Statuses, approvals by permission, history, "waiting for me"                       | verified                                                  | `src/features/workflows/define-workflow.ts`, `docs/specs/2026-12-27-workflow-approvals.md`                                                                                                 |
| An approval depends on the discount or the margin                                  | verified, with a limit                                    | `approvals.needs(record)` is synchronous and sees only the fields of the record. The result of the check must be stored on the record                                                      |
| A person without an account can change a status                                    | wrong                                                     | `runTransition` needs the context of a signed-in person, `runSystemTransition` works only in a job (`src/features/workflows/services/run-system-transition.ts`)                            |
| A status can end on a date stored in the record                                    | wrong                                                     | `afterDays` is one number for all records, counted from the day the status began                                                                                                           |
| Document numbers without duplicates                                                | verified                                                  | `src/features/numbering/api.ts`                                                                                                                                                            |
| A file that only server code gives out                                             | verified                                                  | `visibility: "server"` in `src/shared/lib/modules/define-module.ts`, from #769                                                                                                             |
| Documents from templates                                                           | in a draft spec                                           | #774, `docs/specs/2027-01-01-documents.md`: DOCX templates, PDF through Gotenberg                                                                                                          |
| Tax numbers and company registers                                                  | designed, no code                                         | `docs/specs/2026-12-16-business-records.md`, section 3: a neutral core and one pack per country                                                                                            |
| Contacts, a catalog, quotes, public links                                          | no code                                                   | No module of this kind in `gato/modules/`                                                                                                                                                  |
| The example apps have something close                                              | verified, in part                                         | `customer-portal` has project features `customers` and `documents`, `requests` has approvals and numbers. They are examples, not modules                                                   |
| Exact decimals                                                                     | verified, in part                                         | `src/shared/lib/numbers/` compares, checks and shows decimals as text. It does not add, multiply or round                                                                                  |
| A logo and colors of each organization                                             | wrong                                                     | `Organization.logo` exists, but no page sets it. Colors are one set for the whole app (`branding` in `src/gato.config.ts`)                                                                 |
| Who sees which record                                                              | verified                                                  | `defineDataScope`, ADR-125, experimental                                                                                                                                                   |
| Archive, forms that notice a parallel edit, rate limits, audit, webhooks of events | verified                                                  | `src/shared/lib/archive/`, `record-version.ts`, `src/shared/lib/rate-limit/`, `src/shared/lib/audit.ts`, module `webhooks`                                                                 |
| Tools for AI apps only read                                                        | verified                                                  | `src/__tests__/architecture/mcp-tools-only-read.test.ts`                                                                                                                                   |
| Export and removal of personal data on request                                     | missing                                                   | Not in any module. It was planned for after 1.0                                                                                                                                            |
| A call to an outside service with XML                                              | wrong                                                     | `defineExternalService` sends and reads JSON (`src/shared/lib/external-services/service-request.ts`)                                                                                       |
| A company register with JSON that answers a question with a tax number             | verified in a working integration outside this repository | rejestr.io: `GET /api/v2/org?nip=…`, a key in the header, a price for each call, answers 401, 403 and 429 with `Retry-After`. It has data of the court register (KRS)                      |
| The same register knows sole traders                                               | assumed not                                               | They are in another register (CEIDG), and rejestr.io describes itself as data of KRS. Its documentation refuses automated reading, so a person checks it and the terms of keeping the data |

## Proposed modules

| Module        | Kind         | Owns                                                                                      | Must not know                |
| ------------- | ------------ | ----------------------------------------------------------------------------------------- | ---------------------------- |
| `contacts`    | general      | Companies, people, notes, history of contact, duplicates, the seam for a company register | Poland, prices, quotes       |
| `contacts-pl` | country pack | The Polish tax number with its check digit, the lookup in rejestr.io                      | Anything outside one lookup  |
| `documents`   | general      | Templates with versions, filling them, DOCX and PDF, files                                | What a quote is              |
| `share-links` | general      | Tokens, expiry, revoking, limits, the record of openings                                  | What is behind the link      |
| `catalog`     | sales        | Products, variants, units, tax rates, price lists, quantity breaks, cost, minimum margin  | Quotes                       |
| `quotes`      | sales        | Quotes, versions, items, totals, discounts, the customer's answer                         | How a PDF or a token is made |

### What differs from the request, and why

1. **The Polish register is a separate module.** You decided on 2026-12-16 that market rules stay out of shared modules. `contacts` stores a pair (type, value), for example `pl.nip` and `1234563218`, and has `defineCompanyLookup`, in the way that mail providers work. Typing the data by hand always works, also without any pack.
2. **`documents` continues #774**, not a second design. Its template is a Word file of the organization, so the logo and the colors are in the template and no branding settings are needed. What the request adds: a language of a template, and a test with Polish letters in the PDF.
3. **Arithmetic on money goes to the core**, next to `numbers`. Both `catalog` and `quotes` need it, and two copies would round differently one day.
4. **The status belongs to a version of a quote, not to the quote.** Version 1 can be sent while version 2 is a draft. The quote holds the number, the customer and the current version.

## Dependencies

```mermaid
graph TD
  quotes --> contacts
  quotes --> catalog
  quotes --> documents
  quotes --> sharelinks[share-links]
  quotes --> workflows
  quotes --> numbering
  quotes --> jobs
  catalog --> contacts
  contactspl[contacts-pl] --> contacts
  documents --> uploads
  documents --> jobs
  uploads --> storage
```

- An arrow is an entry in `requires`. There is no cycle, and no general module points at a sales module.
- `catalog` needs `contacts`, because a customer group is a property of a company and has one place to edit it.
- Optional for all of them, through events and registries and without an import: `audit-logs`, `webhooks`, `mcp`, `list-export`, `contacts-pl`.
- `npx gato add quotes` installs nine other modules. This is the price of not building a second approval, number or file mechanism.

## Gaps to close first

| #   | Gap                                                | Proposal                                                                                                                                                                                         | Who else gains                  |
| --- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| G1  | No relations between models of two modules         | The generator writes back-relations into every model that has a region for them, and fails on a model without one                                                                                | Every pair of modules with data |
| G2  | A customer without an account cannot move a status | `workflows` gets one more kind of actor: a person from outside, allowed only in a transition that says so. The same transaction, history and events; the source of the history row is `external` | Any form or answer from a link  |
| G3  | No arithmetic on decimals                          | Adding, multiplying, dividing and rounding on decimal texts in the core                                                                                                                          | `charts`, orders, invoices      |

Without G1 the links between a quote, a company and a product would be plain ids, and the database would not stop a deleted product from leaving a broken quote.

Without G2 the answer of a customer would be saved first and the status changed by a job a moment later. Between the two the quote could expire or be replaced.

Two limits need no change. The result of the discount check is stored on the version, so `needs` can read it. The expiry date is handled by a daily job of `quotes` with `runSystemTransition`.

## A public link and the tenant guard

The guard refuses a query without `organizationId`. A link is opened without a session, so the organization is not known. API keys solve this today with `withoutTenantScope` around one lookup by hash (`src/features/api-keys/services/authenticate-api-key.ts`). You asked for no way around the guard, so links should do it differently:

1. The token has two parts: the id of the organization and a random secret of 256 bits. Only a hash of the secret is stored.
2. The lookup is `where: { organizationId, tokenHash }`. The guard is satisfied in the ordinary way (`isTenantScopeSatisfied`, `src/shared/lib/tenant-scope/tenant-scope.ts`).
3. A changed organization id finds nothing, because the hash exists only in its own organization. So the id from the address is a hint, never a permission.
4. Everything after the lookup runs in `runInRequestOrganization`, with the organization read from the stored row.

The id of an organization becomes visible in the link. It is random, opens nothing by itself, and is already visible to every signed-in member. An unknown, revoked and expired token get the same answer, except that a link to a replaced version says so, because its secret was right.

## Status of a quote

To the seven statuses of the request one is added: **`superseded`**, for a version that was sent and then replaced. Without it an old version stays `sent` and could be accepted.

| From                          | To                 | Who                                                                        |
| ----------------------------- | ------------------ | -------------------------------------------------------------------------- |
| `draft`                       | `approved`         | Salesperson, only when the server finds no reason for an approval          |
| `draft`                       | `pending_approval` | Salesperson, when the discount or the margin needs an approval             |
| `pending_approval`            | `approved`         | Head of sales, never the author                                            |
| `pending_approval`            | `draft`            | Head of sales with a reason, or the author who takes it back               |
| `approved`                    | `draft`            | Salesperson; the approval is gone                                          |
| `approved`                    | `sent`             | Salesperson; this freezes the version and makes the PDF and the link       |
| `sent`                        | `accepted`         | The customer, or a salesperson who records an answer given outside the app |
| `sent`                        | `rejected`         | The same people, with an optional reason                                   |
| `sent`                        | `expired`          | The daily job, on the day after the last valid day                         |
| `sent`, `rejected`, `expired` | `superseded`       | The salesperson who sends the next version, in the same transaction        |

`accepted` and `superseded` are final. A new version starts as a `draft` and replaces the old one only when it is sent, so the customer is never left without a valid quote.

Replacing is a part of sending, not a move of its own: it is done as the salesperson who sends, with the same permission and in the same transaction. So `workflows` needs no system actor in a request, and no command offers this move alone.

Two rules close the gaps between these moves:

- **The day decides, not the job.** Accepting checks the last valid day itself, in the timezone of the organization. A version that is still `sent` because the daily job is late cannot be accepted any more.
- **One accepted version ends the quote.** A customer may accept version 1 while version 2 is a draft. From then on no other version of this quote can be sent, and the salesperson sees why. What changed later goes into a new quote. Sending and accepting lock the quote first, so one of them always sees the result of the other.

## Money

- An amount is a decimal text in code and `Decimal` in the database, never a JavaScript number. Unit prices have up to 4 decimals, amounts the decimals of the currency.
- Prices are net. Each line is rounded half up. The tax is counted once for each rate, from the sum of its lines. A quote has one currency and nothing is converted.

Example with a tax of 23%:

| Line                    | Count                 | Net        |
| ----------------------- | --------------------- | ---------- |
| 3 × 19.99, discount 10% | 59.97 − 10% = 53.973  | 53.97      |
| 7 × 4.35                | 30.45                 | 30.45      |
| Net                     |                       | 84.42      |
| Tax                     | 84.42 × 23% = 19.4166 | 19.42      |
| Gross                   |                       | **103.84** |

Tax counted for each line would give 12.41 + 7.00 = 19.41, one cent less. The method must be one and written down.

## What is general and what is for sales

- **General, useful without sales:** `contacts` (service companies, associations), `documents` (contracts, certificates), `share-links` (a file for a client, a form without an account), G1 to G3.
- **For sales:** `catalog` and `quotes`. Both pass our own rule of two other industries: installation and service companies, and training companies, quote in the same way. The fields and thresholds of one company stay in its project.
- **For one country:** `contacts-pl`.

## Order

| Step | What                                                        | Can run at the same time |
| ---- | ----------------------------------------------------------- | ------------------------ |
| 1    | G1, G2, G3                                                  | yes, all three           |
| 2    | `documents`, `share-links`, `contacts`                      | yes, all three           |
| 3    | `contacts-pl`, `catalog`                                    | yes, both                |
| 4    | `quotes`                                                    |                          |
| 5    | An example app in `gatojs-examples` with invented companies |                          |

The specs are written in this order: `contacts` with `contacts-pl`, `documents` (#774 extended), `share-links`, `catalog`, `quotes`. G1 to G3 are described in the spec that needs them first.

`customer-portal` in `gatojs-examples` already has a feature named `documents`. It must be renamed before the module can be added to that app.

## Where the rest plugs in later

| Later                | Place                                                                                                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------- |
| Funnel and forecasts | Events of `quotes`; an enquiry may become a record before a quote                                               |
| Invoices             | The event of an accepted quote, with the frozen items                                                           |
| CRM                  | `webhooks`, and the id of the outside system on a company                                                       |
| Mailbox and calendar | The history of contact in `contacts` takes entries with a source                                                |
| AI assistant         | Read tools of `mcp`. A draft written by a model names products and quantities; the server always sets the price |

## Decisions

Decided by the owner on 2027-01-01.

1. `quotes` and `catalog` are modules, marked `experimental` until two different projects use them. This replaces the decision of 2026-12-31 that quotes are only an example app.
2. All modules of this overview belong to 1.0. The release of 1.0 moves.
3. The split is accepted, with `contacts-pl` as an own module and money in the core.
4. `workflows` and the generator are extended (G1, G2).
5. A salesperson sees all companies and quotes of the organization. A project narrows it with `defineDataScope`.
6. One discount threshold for the organization. The minimum margin is on a product, with a default for the organization. No thresholds for a person.
7. One approval by a person with `quotes.approve` who is not the author.
8. To accept, a customer enters first and last name and email, and ticks a checkbox. This is a record of consent, not an electronic signature. No address of the computer is stored.
9. The link alone lets a customer accept, and the page says so.
10. A customer cannot accept a part or change quantities. They reject with a comment, and the salesperson makes a new version.
11. The app makes the link, and the salesperson sends it from their own mailbox.
12. Openings of a link are kept without a time limit, as long as the link. Only the time and the result are stored.
13. When a person asks to be forgotten, their fields are emptied and the notes removed. A sent quote and its acceptance keep the name, as proof of an agreement. A lawyer is asked before the first real use.
14. The first register for Poland is rejestr.io, not GUS.
15. `superseded` is added to the statuses, and [the rules of money](#money) are accepted.

## Encryption of personal data

The owner wants an option that stores the name and the email of a customer encrypted, and still shows them and finds them. It comes after the first version of `contacts`, because of three facts about today's module `encryption`:

- it cannot change its master key, and a lost key means lost data;
- an encrypted column cannot be searched, sorted or kept unique by the database;
- a name is also in a quote, an acceptance and a PDF, so encrypting only the table of people would protect little.

What `contacts` does now, so that the option does not need a rebuild: personal fields are read and written in one place, and the search of a person goes through one function.

What the option needs, in this order: a change of the master key without losing data; a check that the key is backed up before the option can be turned on; a second column with a keyed hash of each whole word, so that a whole name or a whole email is found, but not a part of a word; turning it on for data that already exists, in a job that can be stopped. It gets its own spec.

Recommendation: this is a setting of the whole app made at the deployment, not a switch for an administrator of one organization, because turning it off or losing the key touches all data.

## Check of the specs

The specs of [contacts](2027-01-01-contacts.md), [share-links](2027-01-01-share-links.md), [catalog](2027-01-01-catalog.md) and [quotes](2027-01-01-quotes.md) were compared with this overview, with each other and with `documents` (#774) on 2027-01-01.

| #   | What did not fit                                                                                                            | Result                                                                                           |
| --- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | This overview wanted a function that divides an amount into parts. `quotes` has discounts only on items, so nobody needs it | Removed from G3. It comes back when a discount on a whole quote does                             |
| 2   | `documents` gives a file only to a signed-in person, and a customer needs the PDF                                           | `quotes` D9: `documents` gets `readDocumentFor`, usable only inside `withShareLink`              |
| 3   | `requestDocument` in `documents` has no organization in its example                                                         | It has to take the context, like every function here                                             |
| 4   | `documents` D8 has an example app with its own offers, and this overview has one built on `quotes`                          | One example app, built on `quotes`. Until then `documents` is tested with a small record         |
| 5   | `documents` needs the language of a template for `quotes`, and its decisions do not say how it is chosen                    | Open: the salesperson chooses it on the quote, by default the language of the organization's app |
| 6   | "The system" makes a version `superseded` here, and in `quotes` it is the salesperson who sends the next one                | `quotes` is right: the history shows the person                                                  |
| 7   | The deletion of an organization fails when a row has "restrict" and no `organizationId` of its own                          | Found by a test on PostgreSQL. A rule in all specs, and an architecture test in G1               |
| 8   | `closed` is one answer for all links here, except for a replaced version                                                    | `share-links` needs no exception: the link still works, and the page of `quotes` says "outdated" |

Names and permissions: each module uses only permissions that it declares, or `catalog.view-costs`, which `quotes` reads for the numbers of a margin. Modules call each other only through the functions named in the specs: `requireCompany`, `requirePerson`, `priceFor`, `productFactsFor`, `requireTaxRate`, `marginVerdicts`, `readCosts`, `createShareLink`, `withShareLink`, `requestDocument`, `readDocumentFor`, `nextNumber`, `applyTransition`.
