# Inquiries from a public form: plan

Spec: [`2027-01-02-inquiries.md`](../specs/2027-01-02-inquiries.md), accepted. Base: `main` at `f49cc2555`. Task mode: strict.

Integration branch: none. The module is `experimental`, and the wizard of `create-gato-app` offers it after T3. T4 can come later without a change in the others.

## Process per task

As in `gato-task`, strict mode: the skeleton first, tests by `test-writer` from the Behaviors, code with locked tests, `test-reviewer` with one pass of mutation tests at the end, gates.

Gates of every task: `npm run verify`, `npm run test:integration`, `gato-code-review`. T1, T2 and T3: `gato-ui-screenshots`, light and dark, desktop and 320 px. T1 and T4: `gato-security-review`, because both take data from outside.

## A correction to the spec

The spec says that the form waits for the `(shared)` pages of `share-links`. It does not: those pages must open a link with `withShareLink`, and architecture tests check it. The form has its own group `(forms)` and its own wrapper, so `inquiries` does not require `share-links`. The address of a visitor comes from `src/shared/lib/auth/client-address.ts`, which is in the core.

## Messages and locale

| Key                                 | pl                                         | en                                              |
| ----------------------------------- | ------------------------------------------ | ----------------------------------------------- |
| `inquiries.errors.form-closed`      | Ten formularz jest nieczynny               | This form is closed                             |
| `inquiries.errors.too-many`         | Za dużo zgłoszeń. Spróbuj ponownie później | Too many inquiries. Try again later             |
| `inquiries.errors.not-found`        | Nie ma takiego zapytania                   | This inquiry does not exist                     |
| `inquiries.errors.owner-not-member` | Ta osoba nie należy do organizacji         | This person does not belong to the organization |
| `inquiries.errors.result-missing`   | Wybierz, jak zakończyło się zapytanie      | Choose how the inquiry ended                    |
| `inquiries.errors.already-linked`   | To zapytanie ma już osobę z kontaktów      | This inquiry already has a person from contacts |
| `inquiries.errors.save-failed`      | Nie udało się zapisać                      | Could not save                                  |
| `inquiries.form-sent`               | Dziękujemy. Zapytanie zostało wysłane      | Thank you. Your inquiry was sent                |
| `inquiries.form-consent-missing`    | Zaznacz zgodę                              | Tick the consent                                |
| `inquiries.status-new`              | Nowe                                       | New                                             |
| `inquiries.status-in_progress`      | W toku                                     | In progress                                     |
| `inquiries.status-done`             | Zakończone                                 | Done                                            |
| `inquiries.status-spam`             | Spam                                       | Spam                                            |
| `inquiries.result-quote`            | Oferta                                     | Quote                                           |
| `inquiries.result-answered`         | Odpowiedź                                  | Answered                                        |
| `inquiries.result-not-for-us`       | Nie dla nas                                | Not for us                                      |
| `inquiries.mail-confirmation`       | {organization}: mamy Twoje zapytanie       | {organization}: we have your inquiry            |
| `inquiries.mail-new`                | Nowe zapytanie                             | New inquiry                                     |

Other labels are keys in `en` and `pl`, listed in the pull request of each task.

## Waves

| Wave | Tasks  | Notes                                                                       |
| ---- | ------ | --------------------------------------------------------------------------- |
| 1    | T1     | can start now                                                               |
| 2    | T2     |                                                                             |
| 3    | T3, T4 | T3 waits for people in `contacts` and for T2 of private customers in quotes |

## T1. Forms, their settings and the public page

**Branch:** `feat/inquiries-forms` · Depends on: none · Status: todo

Versions: none until the release of the module.

Seams:

- `prisma/schema/inquiries.prisma`: `InquiryForm` (`organizationId`, `key` unique, `title`, `introduction`, `consentText`, `locale`, `nameField`, `phoneField`, `companyField`: `"off" | "optional" | "required"`, `isConfirmationOn`, `closedAt`) and `Inquiry` (`organizationId`, `formId`, `email`, `name`, `phone`, `company`, `message`, `consentText`, `status`, `statusSince`, `createdAt`).
- `services/form-address.ts`: `formAddress({ organizationId, key })` and `readFormAddress(value)`, with a key of 128 random bits.
- `services/with-inquiry-form.ts`: `withInquiryForm(address, fn)`. It reads the form with the id of the organization and runs `fn` in `runInRequestOrganization` and `runWithoutSession`. The architecture tests get this wrapper on their list of guards, with a reason.
- `services/commands/submit-inquiry-command.ts`: `submitInquiryCommand(address, input)`, public.
- `services/robot-check.ts`: `isRobot({ trap, startedAt, now })`, and `inquiry-check.ts`, a file of the project with one function `checkInquiry(inquiry): Promise<"accept" | "reject">`, described in `EXTENSION_POINTS.md`.
- Commands `inquiries.create-form`, `update-form`, `change-form-address`, `close-form`, `open-form`; permission `inquiries.manage`.
- Pages `src/app/[locale]/(forms)/forms/[address]/page.tsx` and `(app)/inquiries/forms`.

### Behaviors

1. An email, a message and a ticked consent -> one `Inquiry` with the status `new` in the organization of the form, and the page shows `"Thank you. Your inquiry was sent"`.
2. No email, an email `"abc"`, an empty message, a message of 5001 characters -> nothing is saved, and the error is next to the field. 5000 characters -> saved.
3. A phone `required` and empty -> an error. A phone `off` and sent by hand -> `core.invalid-input`, nothing is saved.
4. A consent text in the form and no tick -> `"Tick the consent"`. The saved inquiry keeps the text that the person saw.
5. The text of the form changed while somebody was filling it -> `core.record-changed`, and the page shows the new text with the typed data kept.
6. A filled hidden field, or sending 1 second after opening -> the same answer as in 1, nothing is saved, no mail, no event. After 3 seconds -> saved.
7. `checkInquiry` gives `"reject"` -> as in 6. It throws -> the inquiry is saved, and a warning without personal data is logged.
8. The sixth inquiry from one address in 10 minutes -> `inquiries.too-many`. The 101st for one form in an hour, from any address -> `inquiries.too-many`.
9. A wrong address, an address with the id of another organization, a closed form, a module turned off -> the same page `"This form is closed"`, status 404. Nothing says which one it was.
10. A changed address -> the old one gives 9, and the new one works.
11. The page works with the tenant guard on `error`, without a session, and the same with somebody signed in to another organization: the inquiry goes to the organization of the form.
12. The page is in the language of the form, also when the browser asks for another.
13. The page and its answers have `Cache-Control: no-store`, and the page can be found by a search engine only when the company links to it: `robots` is `noindex`.
14. A member without `inquiries.manage` -> `core.denied` in each of the five commands. Service mode without a confirmation -> `core.service-mode-confirmation-required`.
15. Isolation: the forms of organization A are not in the list of B, and B cannot change or close them.
16. The event `inquiries.received` carries the id of the inquiry and of the form, and no personal data.

### Mutations to kill

- `organizationId` removed from the search of a form -> 9.
- A condition on `closedAt` or on the module removed -> 9.
- Each of the two limits removed -> 8.
- The check of the hidden field, or of the time, removed -> 6.
- A field that is `off` accepted -> 3.
- An answer for a robot different from the answer for a person -> 6.

## T2. The list, statuses and mails

**Branch:** `feat/inquiries-list` · Depends on: T1 · Status: todo

Versions: none until the release of the module. `inquiries` requires `workflows`.

Seams:

- `inquiry-workflow.ts`: `defineWorkflow` with `start` (`new` → `in_progress`), `finish` (`new`, `in_progress` → `done`, needs `result`), `mark-spam` (`new`, `in_progress` → `spam`), `not-spam` (`spam` → `new`), `reopen` (`done` → `in_progress`).
- `Inquiry`: `ownerId`, `result`, `note`. `InquiryForm`: `notifiedUserIds`.
- Commands `inquiries.change-status`, `inquiries.assign`, `inquiries.save-note`; permission `inquiries.edit`.
- `emails/confirmation.tsx`, `emails/new-inquiry.tsx`, both sent after the transaction that saves the inquiry.
- Pages `(app)/inquiries` and `(app)/inquiries/[id]`.

### Behaviors

1. The list shows `new` and `in_progress` at the start, the oldest first. Filters: status, person in charge, form. Search by name, email and company. Spam is only in its own filter.
2. `finish` without a result -> `inquiries.result-missing`, the status stays. With `"answered"` -> `done` and the result is saved.
3. `reopen` -> the result is cleared.
4. `start` by somebody -> that person is in charge when nobody was. Somebody already in charge stays.
5. A person who is not in the organization -> `inquiries.owner-not-member`. `null` -> nobody is in charge.
6. The confirmation mail contains the name of the organization, and not the name, the message or any other typed text. Subject `"Acme: we have your inquiry"`.
7. A second inquiry with the same email within an hour, also through another form of the same organization, also with other capital letters -> saved, and no second confirmation. After an hour -> a mail.
8. Confirmations turned off -> no mail to the sender, the page still confirms.
9. Chosen people get `"New inquiry"` with a link and without personal data. A person who left the organization gets nothing. Nobody chosen -> no mail.
10. The mail fails -> the inquiry stays saved, the page confirms, the error is logged without the address.
11. A member sees and edits inquiries. Without `inquiries.edit` -> `core.denied` in each command.
12. Isolation: the list, the page, the history and each command with the id from another organization -> nothing or `inquiries.not-found`, and the record does not change.
13. Service mode without a confirmation -> `core.service-mode-confirmation-required` in each command.

### Mutations to kill

- The typed name added to the confirmation -> 6.
- The limit of one confirmation an hour removed, or counted with capital letters -> 7.
- The check of membership removed for a person in charge or for a mail -> 5 and 9.
- `needs` removed from `finish` -> 2.
- `organizationId` removed from the list or from a command -> 12.

## T3. A contact, a quote and deleting after a time

**Branch:** `feat/inquiries-contacts` · Depends on: T2, `contacts` with people, T2 of private customers in `quotes` · Status: todo

Versions: none until the release of the module. `inquiries` requires `contacts`. `quotes` gets the button, and does not require `inquiries`.

Seams:

- `Inquiry`: `personId`, `companyId`. Commands `inquiries.link-contact` and `inquiries.create-contact`, permission `inquiries.edit` and also `contacts.edit`.
- The slot `inquiry-actions` on the page of an inquiry; `quotes` fills it with a link to `/quotes/new?companyId=…&personId=…`.
- `subscribers.ts`: `contacts.person-erased` removes the personal data of linked inquiries.
- `InquirySettings.keepMonths` (1 to 120, `12` at the start) and the job `inquiries.prune` with a daily schedule, turned on at the start.

### Behaviors

1. An inquiry with `"anna@example.com"` and a contact with `"Anna@Example.com"` -> the page offers this person. No match -> only "Add to contacts".
2. Adding -> one person with the name, the email and the phone; with a company typed, the form asks whether to add the company too. The inquiry has `personId`.
3. Two clicks, or two people at once -> one contact; the second gets `inquiries.already-linked`.
4. A person from another organization -> `contacts.person-not-found`, the inquiry does not change.
5. With `quotes` and `quotes.edit` -> the button "Make a quote" opens a new quote with the customer filled in: a company, or a private person when there is no company. Without the module or the permission -> no button.
6. A query with an id of another organization in `/quotes/new` -> an empty form.
7. Removed personal data of a person -> in linked inquiries the name, email, phone, company and message are empty, and the status, the dates and the result stay.
8. `done` since 12 months and 1 day -> deleted. Since 11 months -> stays. `in_progress` since 2 years -> stays. `spam` since 31 days -> deleted, since 29 -> stays.
9. `keepMonths: 24` in organization A -> only A keeps them longer.
10. `keepMonths` `0` or `121` -> `core.invalid-input`.
11. A deleted inquiry -> its history is deleted too, and its contact and its quote stay.
12. The job fails in one organization -> the others are cleaned.

### Mutations to kill

- The status removed from the condition of deleting -> 8.
- The setting of another organization used -> 9.
- The message left after removing personal data -> 7.
- The lock against a double contact removed -> 3.
- `contacts.edit` not checked -> a member without it gets `core.denied`.

## T4. The endpoint for the company's own website

**Branch:** `feat/inquiries-api` · Depends on: T2 · Status: todo

Versions: none until the release of the module. Works when `api-keys` is installed, and is not required.

Seams:

- `src/app/api/v1/inquiries/route.ts`: `POST`, an `apiKeyRoute` with the scope `inquiries:write` and the operation `"inquiries.create"`.
- The same `saveInquiry` as in T1, without the checks against robots: the website makes its own.
- The body: `formKey`, `email`, `message`, `name`, `phone`, `company`, `hasConsent`, `visitorId` (optional, for the limit).

### Behaviors

1. A right body -> `201` and `{ "id": "<id>" }`; the inquiry is in the list, with both mails as in T2.
2. A key without the scope -> `403`. No key -> `401`. Nothing is saved.
3. `formKey` of another organization or of a closed form -> `404`, and the same body for both.
4. A wrong field -> `400` with the name of the field, and without the typed value.
5. `hasConsent: false` with a form that has a consent text -> `400`.
6. The limit of a form from T1 counts these inquiries too -> `429` with `Retry-After`.
7. The log of calls has no email and no message.

### Mutations to kill

- The organization of the key not used in the search of a form -> 3.
- The scope removed -> 2.
- The typed value put into an error -> 4.

## Versions

`inquiries` 0.1.0 in its release, after T3. `quotes` gets a minor version when the button comes after its own release.
