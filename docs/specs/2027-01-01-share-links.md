# Share links: a public address of one record: spec

Date: 2027-01-01 · Status: accepted by the owner on 2027-01-01

Part of the [overview of the sales modules](2027-01-01-sales-modules-overview.md). One general module, `share-links`.

## Problem

A customer without an account should open one thing: a quote, a document, a form. Today a project writes this alone, and the usual mistakes come back: a number that can be guessed, a link that never ends, a token stored as plain text, and a query that reads another organization, because there is no session.

## Goals

1. A feature gives a record a public address with one function, in the transaction of its own command.
2. The address cannot be guessed, and a copy of the database does not open anything.
3. Every link has an end, and can be closed at once.
4. A page behind a link reads data of one organization only, **with the tenant guard on**.
5. A person in the company sees when a link was opened.
6. The same mistake is not possible twice: a test finds a public page that reads data without the check of a link.

## Non-goals

- What is behind the link. The feature has its own page and decides which fields a stranger sees.
- Passwords, codes by SMS or email, and a check of who opened the link. Who has the link, has access.
- Sending the link. The module `quotes` shows it to a salesperson, who sends it from their own mailbox.
- Accounts of customers, and a portal with all their records.
- Statistics of visits: no address of a computer, no browser, no country.

## Current state

| Claim                                                                                  | Status   | Evidence or correction                                                                                                                                                            |
| -------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A query without `organizationId` is refused                                            | verified | `src/shared/lib/tenant-scope/tenant-scope.ts`                                                                                                                                     |
| An API key is found before its organization is known, with the guard off for one query | verified | `withoutTenantScope("api key lookup by hash", …)` in `src/features/api-keys/services/authenticate-api-key.ts`. This module does not need it                                       |
| A scope of an organization can be opened without a session                             | verified | `runInRequestOrganization({ organizationId }, fn)` takes only an id (`src/shared/lib/tenant-scope/request-organization.ts`)                                                       |
| The same function refuses to switch to another organization                            | verified | Same file. A page behind a link must not read the session of the visitor first                                                                                                    |
| Failed attempts can be limited for each address                                        | verified | `createFailedCallLimit` in `src/shared/lib/rate-limit/failed-calls.ts`: 60 in a minute. Without a trusted address it is off, with one warning in the log                          |
| Every exported server action and query must call a guard of a session                  | verified | `src/__tests__/server-entrypoints-guard.test.ts`. The test accepts the first guard it finds, so `withShareLink` must **not** be added to that list. It gets its own check, see T2 |
| The app sends `Referrer-Policy: strict-origin-when-cross-origin`                       | verified | `src/shared/lib/security-headers.ts`. So another site never gets the path                                                                                                         |
| The path of a request can be in a log of a proxy in front of the app                   | assumed  | True for most proxies. See D2                                                                                                                                                     |

## Data

### `ShareLink`

| Field                               | Type             | Rule                                                                   |
| ----------------------------------- | ---------------- | ---------------------------------------------------------------------- |
| `id`, `organizationId`, `createdAt` |                  | cascade from `Organization`                                            |
| `target`                            | text             | the key of a definition, such as `quotes.version`                      |
| `targetId`                          | id               | the record. No foreign key, because the module does not know the table |
| `tokenHash`                         | text             | SHA-256 of the secret, in hex                                          |
| `expiresAt`                         | date and time    | required, at most 10 years from now                                    |
| `revokedAt`, `revokedById`          | date?, → `User`? | on delete of the person: set null                                      |
| `createdById`                       | → `User`?        | on delete: set null                                                    |
| `lastOpenedAt`                      | date?            | for the limit of entries, D5                                           |

`@@unique([organizationId, tokenHash])`, index `(organizationId, target, targetId, createdAt)`.

### `ShareLinkOpening`

`organizationId` (cascade), `shareLinkId` (cascade), `openedAt`, `result`: `opened`, `expired` or `revoked`. Index `(organizationId, shareLinkId, openedAt)`. Nothing about the visitor.

## The token

65 characters, without a separator: 22 for the id of the organization and 43 for a secret of 32 random bytes, both in base64url.

```
https://app.example.com/shared/quotes/AZ3k…22 characters…Q7f…43 characters…
```

The order of checks in `withShareLink`:

1. The module is on, and the token has 65 allowed characters with a valid id. Otherwise: closed, without a query.
2. The address is not over the limit of failed attempts. Otherwise: limited.
3. `findFirst({ where: { organizationId, tokenHash } })`, both from the token. Nothing found: closed, and one failed attempt is counted.
4. The `target` of the row is the one that the page asked for. Otherwise: closed, and one failed attempt is counted.
5. `revokedAt` is empty and `expiresAt` is in the future, by the clock of the server. Otherwise: closed, and the attempt is saved with its reason.
6. `runInRequestOrganization({ organizationId: row.organizationId }, …)` runs the function of the page.

The id in the token is only a hint. Someone who changes it searches for the hash in another organization and finds nothing.

## Interface

```ts
export const shareTargets = [
  defineShareTarget({
    key: "quotes.version",
    label: { en: "Quote", pl: "Oferta" },
    permission: "quotes.send",
    path: (token) => `/shared/quotes/${token}`,
  }),
];
```

It is the file `share-targets.ts` of a feature, collected by `gato generate`. `permission` decides who sees and closes the links of this kind.

```ts
createShareLink(tx, context, { target, targetId, expiresAt }): Promise<{ id: string; url: string }>
deleteShareLinks(tx, context, { target, targetId }): Promise<void>
revokeShareLinks(tx, context, { target, targetId }): Promise<{ ids: string[] }>

withShareLink<T>(
  request: { token: string; target: string },
  fn: (link: { id: string; organizationId: string; targetId: string }) => Promise<T>,
): Promise<
  | { status: "open"; value: T }
  | { status: "closed" }
  | { status: "limited"; retryAfterSeconds: number }
>
```

- `createShareLink` is called in the command that publishes the record. That command checks the permission, so the function does not. It returns the address **once**.
- `withShareLink` is for a page, a route handler and a server action. It is the only way to read the record behind a link.
- `deleteShareLinks` is for a feature that deletes its record.
- `revokeShareLinks` closes every active link of a record, for a feature that takes the record back. The calling command checks the permission and emits `share-links.revoked` for each id after the commit. `events.ts` lists both events in `emittedByCallers`, so the extension point check does not look for an emit in the module.
- `<ShareLinkList target targetId />` shows the links of a record. `<ClosedLinkPage />` and `shareLinkMetadata` are for the page.

The page of a feature is in `src/app/[locale]/(shared)/shared/<feature>/[token]/page.tsx`. It has its own layout without a menu and without a session.

## Commands, queries and events

| Command                      | Permission                 | Event                                             |
| ---------------------------- | -------------------------- | ------------------------------------------------- |
| (function) `createShareLink` | of the calling command     | `share-links.created`                             |
| `share-links.revoke`         | `permission` of the target | `share-links.revoked`                             |
| `share-links.record-opening` | the link itself            | `share-links.opened`, only when a row was written |

`share-links.created` is given to the caller, who emits it together with its own events after the commit.

Query: `listShareLinks({ target, targetId })` with the permission of the target: dates, state (`active`, `expired`, `revoked`), number of openings, the last one, and who made it. Never the hash.

## Permissions

The module has no permission of its own.

| Action                                   | Who                                                                         |
| ---------------------------------------- | --------------------------------------------------------------------------- |
| Make a link                              | Who may run the command of the feature                                      |
| See the links and openings, close a link | Who has the `permission` of the target                                      |
| Open a link                              | Anyone who has it, signed in or not. A session changes nothing on this page |

## Screens and states

**On the page of a record** (a part, not a page):

Every text below is an i18n key in the messages of the module from the first task, for each language that the project declares. GatoJS ships `en` and `pl`.

| State      | Text (en)                                                           | Text (pl)                                                                  |
| ---------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Just made  | "Copy the link now. We do not keep it, so we cannot show it again." | "Skopiuj link teraz. Nie przechowujemy go, więc nie pokażemy go ponownie." |
| No links   | "No link yet."                                                      | "Nie ma jeszcze linku."                                                    |
| Not opened | "Not opened yet"                                                    | "Jeszcze nie otwarto"                                                      |
| Opened     | "Opened 3 times, last on 1 March 2027, 12:40"                       | "Otwarto 3 razy, ostatnio 1 marca 2027, 12:40"                             |
| Closing    | "Close this link? Nobody will be able to open it."                  | "Zamknąć link? Nikt go już nie otworzy."                                   |

Under the openings there is a short note: "A mail program can open a link on its own", because some check links before a person does.

**For the visitor:**

| State                             | Status                          | Text (en)                                                            | Text (pl)                                                      |
| --------------------------------- | ------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------- |
| Closed: unknown, expired, revoked | 404                             | "This link does not work. Ask the person who sent it for a new one." | "Ten link nie działa. Poproś osobę, która go wysłała, o nowy." |
| Limited                           | 404 for a page, 429 for a route | "Too many attempts. Try again in a minute."                          | "Za dużo prób. Spróbuj ponownie za minutę."                    |
| An error                          | 500                             | "Something went wrong. Try again."                                   | "Coś poszło nie tak. Spróbuj ponownie."                        |

The three reasons of "closed" look the same. The page does not name the company either, because that would confirm that the organization exists.

## Decisions

### D1. How does a link go together with the tenant guard?

- (a) turn the guard off for one query, like API keys;
- (b) put the id of the organization into the token;
- (c) a separate table without `organizationId`, outside of the guard.

Recommendation: (b). The guard stays on and there is no exception to review later. The id is visible in the address. It is random and opens nothing.

Decided by: the owner, 2027-01-01, in the overview

### D2. Where in the address is the secret?

- (a) in the query, `?token=`;
- (b) in the path;
- (c) after `#`, which a browser does not send; a script then sends it in a `POST`.

Recommendation: (b). A query is copied into more places, such as statistics. (c) is the only one that keeps the secret out of the log of a proxy, but the page is then empty without a script, and a PDF cannot be a plain link. The documentation for self-hosting shows how to leave `/shared/` out of the log of the proxy. Our own logs never write the path of these pages, and a test checks it.

Decided by: the owner, 2027-01-01, as recommended

### D3. Can a link be shown again?

- (a) no, only its hash is stored;
- (b) yes, it is stored encrypted.

Recommendation: (a), as you asked. A person who lost it makes a new one. The old one still works, because the customer may have it in their mailbox. It can be closed by hand. One record can have at most 10 working links.

Decided by: the owner, 2027-01-01, as recommended

### D4. Who shows the record?

- (a) one page of this module that asks the feature for its content;
- (b) each feature has its own page and calls `withShareLink`.

Recommendation: (b). A quote has buttons, a form has fields, and a file has neither. An architecture test keeps the features honest: a file under `(shared)` or `api/shared` that reads data without `withShareLink` fails.

Decided by: the owner, 2027-01-01, as recommended

### D5. What is an opening?

- (a) each request for the page;
- (b) a message from the page after it was shown in a browser.

Recommendation: (b). A program that only reads the address is not counted. Two openings of one link with the same result within 30 minutes are one, so a visitor who keeps reloading cannot fill the table. An attempt on an expired or revoked link is saved by the server without the browser, with the same rule of 30 minutes.

Openings are kept as long as the link, without a time limit (decided in the overview). A link goes away with its record or its organization.

Decided by: the owner, 2027-01-01, as recommended

### D6. Must a link have an end?

- (a) yes, always;
- (b) it can work forever.

Recommendation: (a). The feature chooses the day. A link without an end is forgotten, and works years after the person who got it changed the job.

Decided by: the owner, 2027-01-01, as recommended

## Security

- The secret comes from `crypto.randomBytes(32)`. SHA-256 without a salt is enough for 256 random bits.
- The page is never stored by a cache, has `robots: noindex, nofollow` and `referrer: no-referrer` (`shareLinkMetadata`), and loads nothing from another site.
- Opening the page changes nothing except the record of openings. Everything that decides is a `POST` after a click, so a program that checks links in a mailbox cannot accept a quote.
- A server action gets the token and checks it again. It never trusts an id from the page.
- The log has the id of the link, never the token, the hash or the path.
- The limit of attempts protects the database from load. Guessing is not possible with or without it.
- A stranger gets only fields that the feature listed by hand. Each feature with a link has a test that looks for its secret values in the whole answer.

## Personal data and audit

The module stores no personal data of a visitor. Audit: `share-links.created` and `share-links.revoked`, with the target and the ids. Openings have their own table and are not in the log of changes. The existing warning about failed attempts writes the address of a computer to the log of the app, like the one for API keys; the documentation names it.

## Edge cases

| Case                                                       | Result                                                                                                            |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| The visitor is signed in to another organization           | The link works and shows the data of its own organization. The layout reads no session                            |
| The link is closed while the page is open                  | The next click gets "This link does not work"                                                                     |
| The link ends at 12:00:00.000 and is opened at that moment | Closed. It works only while `now < expiresAt`                                                                     |
| The record was deleted without `deleteShareLinks`          | The feature finds nothing, and its page shows the closed page                                                     |
| The module or the feature is turned off                    | Closed, without a query                                                                                           |
| A token of a form is pasted into the address of a quote    | Closed: the target does not match                                                                                 |
| The organization is deleted                                | Links and openings are gone                                                                                       |
| Two people close the same link                             | The first time and person stay, and both see "closed"                                                             |
| The eleventh link                                          | `share-links.too-many`. Two at the same moment: the count runs under `lockForOrganization`, so there are never 11 |
| The transaction of the calling command fails               | No link exists, and the address was not shown                                                                     |

## Acceptance criteria

Setup: organizations A and B, a test target `test.record` with records in both, a person P in A with the permission of the target, and a person Q without it. The clock is 2027-03-01 10:00 UTC.

1. A link of A is made → the address has 65 characters after the last `/`. No table has the secret or the whole token.
2. It is opened without a session → `open`, with the `targetId` of A. The function of the page reads a record of A without an error of the guard, and a query for B inside it is refused.
3. In the token, the id of A is replaced with the id of B → `closed`.
4. One character of the secret is changed → `closed`. 64 or 66 characters, or a space → `closed`, and the database gets no query.
5. `expiresAt` is 2027-03-01 10:00:00.000 → `closed`. One millisecond later → `open`.
6. P closes the link → the next opening is `closed`, and there is a row with `revoked`.
7. The answers for an unknown, an expired and a revoked link are equal byte for byte, except for values that the framework makes for each request.
8. The link of A is opened by a signed-in member of B → `open`, with the data of A.
9. Opened at 10:00, 10:10 and 10:31 → two rows, and two events `share-links.opened`.
10. 60 wrong tokens in a minute from one address → the next attempt is `limited`, also with a good token. Another address is not limited. After a minute it works again.
11. Q closes the link → `core.denied`. Q asks for the list → `core.denied`. P of A with the id of a link of B → not found, and the link of B works.
12. 10 links work, the next one → `share-links.too-many`. One is closed → it succeeds.
13. `expiresAt` in the past, or 11 years ahead → the function throws, and nothing is saved.
14. The command that made the link fails after it → no row.
15. In service mode without the confirmation, closing returns `core.service-mode-confirmation-required`.
16. A search of the log after criteria 1–15 finds no token, no hash and no path with a token.
17. A file under `(shared)`, or a server action or query for it, that reads with Prisma outside of the function given to `withShareLink` → the architecture test fails and names the file. The same when the file calls `withShareLink`, ignores `closed`, and reads after it: the call is not a guard for what follows.
18. A record has 3 active links and one that expired. `revokeShareLinks` → the 3 are `closed`, and it returns their 3 ids. Links of another record and of B work.

## Files for the mutation gate

All of `src/features/share-links/services/`, above all `token.ts`, `with-share-link.ts` and `record-opening.ts`.

Mutations that must die: removing `organizationId` from the lookup; skipping the check of `target`; `<=` instead of `<` for the end; using the organization from the token instead of the row; leaving out `revokedAt`; counting no failed attempt.

## Tasks

| #   | Task                                                                                                                                    | Depends on |
| --- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| T1  | Models, token, `createShareLink`, `withShareLink`, `deleteShareLinks`, the limit, the definition of a target and its generated registry | —          |
| T2  | The architecture tests: public access only inside the function given to `withShareLink`                                                 | T1         |
| T3  | Openings: saving, the rule of 30 minutes, the event                                                                                     | T1         |
| T4  | The list on the page of a record, closing, `<ClosedLinkPage />`, the layout of `(shared)`                                               | T3         |
| T5  | Documentation: a page behind a link step by step, the log of a proxy, a trusted address                                                 | T4         |

## Answers

Decided by the owner on 2027-01-01. "Accepted with the spec" means that the recommendation was taken without a separate word about it.

1. [answered] May a lost link be shown again? Answer: no (D3). The price: a salesperson who did not copy it makes a second one.
2. [accepted with the spec] Is a link closed by itself when a new one is made for the same record? Answer: no, the customer may still use the first one.
3. [accepted with the spec] Is "opened" worth showing, when a mail program can cause it? Answer: yes, with the note under the list.
