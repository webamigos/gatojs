# Inquiries from a public form: spec

Date: 2027-01-02 · Status: draft

People ask for an offer by email, by phone and through a form on the website. Some questions get lost, and nobody can say how many are waiting. This module gives a company a public form and one list of inquiries. Its name is `inquiries`. A service company, a school or a landlord needs it as much as a manufacturer, so it knows nothing about quotes.

## Goals

1. A person without an account sends an inquiry through a public page and gets a confirmation.
2. Employees see inquiries in one list, with a status and a person who takes care of each.
3. An inquiry becomes a contact, and a quote when `quotes` is installed, without typing the data again.
4. Robots do not fill the list, and the form cannot be used to send mail to strangers.

## Non-goals

- A builder of forms with own questions. Own fields have their own spec, and the form takes them later.
- Files from people without an account.
- Reading a mailbox, answers written by AI, a chat.
- A sales funnel with values and chances.

## Current state

| Claim                                                                    | Status   | Evidence or correction                                                                                                          |
| ------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| A page can work without a session and with the tenant guard on           | verified | `src/features/share-links/services/with-share-link.ts`: the id of the organization is in the address, then a lookup with a hash |
| A public page needs no change in the core                                | wrong    | The route group `(shared)` comes with the second part of `share-links`, which is not merged yet                                 |
| There is a limit of requests for an address                              | verified | `src/shared/lib/rate-limit/`, used by `share-links` in `services/failed-openings.ts`                                            |
| There is protection from robots                                          | wrong    | No captcha, hidden field or similar in `src/`                                                                                   |
| A record can have statuses, a history and "waiting for me"               | verified | `src/features/workflows/define-workflow.ts`                                                                                     |
| A module can add a section to a page of another module without an import | verified | Slots in `EXTENSION_POINTS.md`                                                                                                  |
| An organization's own website can send data with a key                   | verified | `apiKeyRoute`, `src/features/api-keys/services/api-key-route.ts`                                                                |
| A schedule can delete old records                                        | verified | `defineSchedules` in `jobs.ts`, module `jobs`                                                                                   |

## Decisions

### D1. Where the form is

Alternatives: (a) a page of the app with its own link, which a website links to; (b) code to paste into a website; (c) an endpoint for the company's own website.
Recommendation: (a) and (c) in 1.0. The endpoint is an `apiKeyRoute`, `POST /api/v1/inquiries`, so the key stays on the server of the website. (b) needs cross-site rules and exceptions in the security headers, so it waits for a real need.

### D2. What the form asks about

Alternatives: (a) a fixed set: name, email, phone, company, message, each except the email and the message can be turned off or required; (b) own questions from the start.
Recommendation: (a). An organization has one or more forms, each with a title, a text above, a text of consent and an address that can be changed when it gets spam.

### D3. The address of a form

Alternatives: (a) the id of the organization and a random key, as in `share-links`; (b) a readable name such as `/forms/acme`.
Recommendation: (a). It uses the tenant guard in the ordinary way, and nobody finds forms by guessing names. The key is not a secret, because the address is public. It only names the form.

### D4. Statuses

Alternatives: (a) a workflow in code: `new` → `in_progress` → `done`, and `spam` from each of the first two; (b) own statuses typed by an organization.
Recommendation: (a), built on `workflows`, so a project can change it in code. `done` has a result: "quote", "answered" or "not for us". `spam` can go back to `new`.

### D5. Robots and abuse

Alternatives: (a) our own simple checks; (b) an outside captcha.
Recommendation: (a): a hidden field, a minimum time of filling, a limit for an address of the visitor and a limit for a form. Nothing goes to an outside service, which GatoJS promises. A project can add its own check in one documented place. A rejected robot gets the same answer as a person, so it learns nothing.

### D6. The confirmation mail

Anyone can type somebody else's address, so this mail can be abused.
Alternatives: (a) a fixed text with the name of the company, without anything the sender typed, at most one mail an hour for one address; (b) a copy of the whole inquiry; (c) no mail.
Recommendation: (a). It can be turned off for a form. The page always shows a confirmation.

### D7. Who is told about a new inquiry

Alternatives: (a) a mail to people chosen in the settings of the form, and the list; (b) everybody who can see inquiries.
Recommendation: (a). The mail has a link, and not the message, so personal data stays in the app.

### D8. From an inquiry to a contact and a quote

Alternatives: (a) a person decides: the page of the inquiry shows contacts with the same email, and a button adds a new one or links the old one; (b) a contact is made automatically.
Recommendation: (a), so that a false inquiry never gets into contacts. With `quotes` installed there is a button "Make a quote" with the customer filled in. `inquiries` requires `contacts` and `workflows`; `quotes` adds its button through a slot.

### D9. How long inquiries are kept

Alternatives: (a) spam is deleted after 30 days, and a finished inquiry after a time set by the organization, 12 months at the start; (b) nothing is deleted.
Recommendation: (a). Removing the personal data of a contact removes them from linked inquiries too.

### D10. Permissions

`inquiries.view` and `inquiries.edit` for every member, `inquiries.manage` (forms and settings) for an owner and an admin.

### D11. Messages

Every message, also on the public page and in both mails, is an i18n key with a text in `pl` and `en`. A form has a language of its own, chosen from the languages of the project.

## Tasks, if accepted

1. Forms and their settings, and the public page with the checks against robots.
2. The list and the page of an inquiry, statuses, the person in charge, both mails.
3. A contact from an inquiry, the button in `quotes`, deleting after a time.
4. The endpoint for the company's own website.

Depends on: the second part of `share-links` (`(shared)` pages), `contacts` with people.

## Open questions

1. [open] Is the endpoint for the company's own website a part of 1.0 (D1)? Recommendation: yes, most companies already have a form on their website.
2. [open] Is it enough that the questions of a form are a fixed set (D2)? Recommendation: yes, until own fields are ready.
3. [open] Is a finished inquiry deleted after 12 months, with a setting to change it (D9)? Recommendation: yes.
4. [open] Is the confirmation without the text of the inquiry fine (D6)? Recommendation: yes, a copy would let strangers send any text from your address.
