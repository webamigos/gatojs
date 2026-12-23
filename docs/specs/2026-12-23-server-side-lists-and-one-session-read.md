# Server-side lists, one session read and static sidebar icons: spec

Date: 2026-12-23 · Status: accepted by the owner on 2026-12-23 with every recommended answer (open questions 1 to 5)

Rows 1, 2 and 3 of the [performance audit](../notes/2026-12-23-app-performance-audit.md), accepted by the owner on 2026-12-23, to be done before 1.0. Plan: [`2026-12-23-server-side-lists-and-one-session-read.md`](../plans/2026-12-23-server-side-lists-and-one-session-read.md).

Line numbers are from `1fc217c8` (GatoJS 0.131.0, core 0.82.0, `gatoFormat` 24). The audit measured 0.129.1.

## Why

- With 5,000 accounts the users page is 28 MB of HTML, takes 2.2 s and stops the server from answering its healthcheck. With 50 rows it is 358 KB and 46 ms.
- Every page of the app runs six database queries one after another before its own work. At 23.5 ms per round trip that is 164 ms, or 246 ms when the session cookie cache has expired.
- The sidebar loads a list of every icon in the library: 52 KB of gzip JavaScript on every app page and 1,688 extra files in the build.

## Goals

1. The users list (global admin) and the members list read, render and send one page of rows. Search, sorting and filters run in the database and work over all rows.
2. A page render reads the session from the database once. Shell queries that do not need each other run at the same time.
3. The sidebar contains only the icons it shows. A wrong icon name fails at `gato generate` with the module and the name.
4. All three work, and are measured, in this repository and in projects made by `create-gato-app` or moved forward by `gato update`.
5. Nothing that works today is lost: actions, badges, invitations, the suspended filter, sorting, column settings, contributed columns.

## Non-goals

- New extension points for filtering or sorting by a project's column (D7).
- Business records (DEV-1038). D3 says which shared pieces they can use.
- Pages for API keys and webhook endpoints. Those lists are short.
- Any cache of the session, membership or role. It would delay a ban or a role change.
- Rows 4 to 10 of the audit, see "Not now".

## Current state

"Verified" means read in the code at the base commit. "Measured" means taken from the audit. Nothing was run for this spec.

### Lists

| Claim                                                                            | Status          | Evidence                                                                                                                                                                                 |
| -------------------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Both lists read every row                                                        | verified        | `src/features/users/services/queries/user-account-queries.ts:11-50` and `src/features/organizations/services/queries/organization-queries.ts:31-97` have no `take`                       |
| One page serves both                                                             | verified        | `src/app/[locale]/(app)/users/page.tsx:30-49` renders `UsersManager` for a global admin, `:52-62` renders `OrganizationMembers` for others. It does not read `searchParams`              |
| Access                                                                           | verified        | The page calls `requireModuleAccess("users")` (`:28`). The users query also needs `getAdminUserOrNull()`, otherwise `notFound()`                                                         |
| The users list has a status filter (All, Suspended) that runs in the browser     | verified        | `src/features/users/components/users-manager.tsx:53-61`                                                                                                                                  |
| The users list has browser sorting by header and a column menu that is not saved | verified        | `users-manager.tsx:54,177`, `user-account-columns.tsx`                                                                                                                                   |
| The users list has a search, bulk actions or a count                             | **wrong**       | None exists. Row actions exist: sign in as, suspend, restore, reset link, sign out everywhere, organization role                                                                         |
| Row state is tied to the account                                                 | **wrong**       | `DataTable` gets no `getRowId` (`users-manager.tsx:177`), so the key is the row index. The organization role cell keeps local state. With pages, that state could move to another person |
| The members list is a table with sorting                                         | **wrong**       | It is a `<ul>` with avatars (`organization-members.tsx:160-250`), oldest member first, without sorting, search, filter or column settings                                                |
| Pending invitations are shown next to members                                    | verified        | `organization-members.tsx:307-341`, only for people who can invite                                                                                                                       |
| Pending invitations are bounded                                                  | verified        | better-auth's default `invitationLimit` is 100 per organization, and GatoJS does not change it                                                                                           |
| A project's column can be sorted or searched today                               | **wrong**       | `user-table-slot-columns.tsx:20` sets `enableSorting: false`, and a test pins it. `ColumnContribution` has only `id`, `priority`, `roles`, `header`, `cell`                              |
| Other production code calls the two queries                                      | **wrong**       | Only `users/page.tsx`. The rest are tests                                                                                                                                                |
| Last admin and only owner checks need the full list                              | **wrong**       | They have their own queries: `src/features/users/services/commands/last-admin-guard.ts`                                                                                                  |
| An owner transfer or a member select uses the list                               | **wrong**       | Neither exists in GatoJS. A project may have built one on `getOrganizationMembersQuery()` (D6)                                                                                           |
| The audit log already has server pages, URL parameters and shared table parts    | verified        | `src/features/audit-logs/contracts/filter-values.ts`, `services/queries/audit-log-queries.ts:37-65`, `components/use-audit-log-url-params.ts`, `components/audit-log-pagination.tsx`     |
| Core can import those helpers                                                    | **wrong**       | `audit-logs` is an optional module. A project may not have it                                                                                                                            |
| Search needs a new index                                                         | **wrong**       | `ILIKE` over 5,000 users takes 4.6 ms (measured). No migration                                                                                                                           |
| Prisma's `contains` treats `%` and `_` as plain text                             | **assumed: no** | The plan tests it on a real database                                                                                                                                                     |

### Session and shell

| Claim                                                                                                              | Status                | Evidence                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| The shell runs six queries in a row: session, user, member, organization timezone, memberships, organization names | verified and measured | `src/app/[locale]/(app)/layout.tsx:38-57`, `src/shared/lib/auth/org-context.ts:118-184`                          |
| `getOrgContext()` reads the session from the database on every render                                              | verified              | `readAuthoritativeSession()` in `request-auth.ts` uses `disableCookieCache: true` and is memoized for the render |
| The user and the organization switcher read the session again, through the 5 minute cookie cache                   | verified              | `helpers.ts:11-14`, `switchable-organizations-query.ts:14-15`                                                    |

### Is the shell change safe?

Each claim of the audit's section was checked in the code.

| Event                                                          | Today                                                                        | After                                                                    |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Session revoked, account banned                                | The session row is deleted. `getOrgContext()` sees it on the next render     | The same. The name in the menu no longer comes from an old cookie either |
| Role changed                                                   | `getOrgContext()` reads the role from the database                           | The same, and the switcher uses the new role at once                     |
| Impersonation starts or stops                                  | The banner can come from a cached cookie                                     | The banner comes from the same database read as the permissions          |
| Service mode, switching the organization                       | Membership is read on every render                                           | The same                                                                 |
| A server action changes the session and the page renders again | The action calls `forgetRequestAuth()`, and an architecture test enforces it | The same. The rule now also protects the user and the switcher           |

So nothing becomes slower to take effect, and three values become fresher. One new risk: the shell can use up to three connections of the pool (10 by default) at once, for a shorter time. The plan measures it with 20 requests at once.

### Icons

| Claim                                                             | Status                                          | Evidence                                                                                                                                                                             |
| ----------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The sidebar is the only user of `lucide-react/dynamic` in the app | verified                                        | `src/shared/components/app-sidebar.tsx:18,205`. The other hits are six test files that mock it                                                                                       |
| An icon name is a plain string that nobody checks                 | verified                                        | `ModuleNavItem.icon: string` in `src/shared/lib/modules/define-module.ts`. `gato new feature --icon` checks only the shape (`packages/gato-cli/src/scaffold/kinds/feature.ts:14-21`) |
| A wrong name shows an empty space                                 | verified                                        | `DynamicIcon` logs an error in the browser and keeps the fallback, here an empty `<span>`                                                                                            |
| Every name that `DynamicIcon` accepts has a static export         | verified by a script over the installed 0.577.0 | 1,951 names. Upper case at the start of each part plus `Icon` gives an export for every one: `key-round` → `KeyRoundIcon`, `clock-3` → `Clock3Icon`, `home` → `HomeIcon`             |
| Two names can give the same export                                | verified                                        | 1,951 names give 1,947 exports, so the generator must remove duplicates                                                                                                              |
| `gato.config.ts` can change an icon                               | **wrong**                                       | A nav override has only `hidden` and `order` (`gato-config.ts:504-524`)                                                                                                              |
| lucide-react is installed when the generator runs                 | **wrong for new projects**                      | `gato create` runs `generate` before `npm install` (`create.ts:286,446`), and `gato update` also does (`update.ts:615,645`)                                                          |
| The CLI can evaluate `module.ts`                                  | **wrong**                                       | The CLI reads files as text and has no TypeScript compiler at run time                                                                                                               |

### Found on the way

- **Tokens in traces.** Next.js puts the full URL, with the query, into the span attribute `http.target`, and `src/instrumentation.ts` exports spans without a filter. When `OTEL_EXPORTER_OTLP_ENDPOINT` is set, password reset and magic link tokens reach the trace store today. A search text would too. Found by reading, not by running. D8 fixes it.
- **Limit of 100 members.** better-auth's default `membershipLimit` is 100, and GatoJS does not change it. An invitation to a full organization is refused. Larger organizations grow only through paths that write with Prisma (open question 5).

## Decisions

### D1. How do lists get pages, search and sorting?

- **A. Page numbers in the URL, read on the server.** As the audit log does. A link and the back button work.
- **B. Load the first page, then more through an action** (webhook deliveries do this). Good for a log, bad for finding a person.
- **C. Send all rows, render only visible ones.** The server still reads and sends everything.

**Recommendation: A.** Parameters (`page`, `pageSize`, `sortBy` and `sortDir` have the same names as in the audit log):

| Parameter  | Allowed                                                                                                                           | Otherwise                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `page`     | whole number from 1 to 1,000,000                                                                                                  | 1. A page after the end shows the last page |
| `pageSize` | 25, 50, 100                                                                                                                       | 50                                          |
| `search`   | text, trimmed, 1 to 200 characters                                                                                                | no search                                   |
| `status`   | `suspended`, as in today's filter                                                                                                 | all                                         |
| `sortBy`   | users: `name`, `email`, `role`, `status`, `createdAt`, `organizationRole`. Members: `name`, `email`, `role`, `status`, `joinedAt` | users `createdAt`, members `joinedAt`       |
| `sortDir`  | `asc`, `desc`                                                                                                                     | users `desc`, members `asc`                 |

A repeated parameter (an array) counts as invalid. Search looks for the text in the name or the email, ignores case, and treats `%`, `_` and `\` as plain characters. Equal rows are ordered by creation date and then by id, so no row appears twice or is lost between pages.

Decided by: owner accepted server pages; details proposed here.

### D2. How do we sort by status and by organization role?

Both work today. Prisma cannot sort by a calculated status or by one membership out of many.

- **A. Drop these two sorts.** Simple, but takes away a feature.
- **B. Raw SQL.** The tenant guard (ADR-110) refuses raw SQL inside a request without an exit.
- **C. Read the page from two groups in order.** Active accounts then suspended; people outside the organization then members by role. Count both groups, then read only the part of each that falls on the page.

**Recommendation: C.** At most two extra queries, only with these two sorts. The conditions stay in Prisma, so the guard still checks them.

### D3. Where does the shared list code live?

- **A. Copy the audit log helpers into users and organizations.** Three copies.
- **B. Move the general part into core and let the audit log use it.**

**Recommendation: B.** The pieces:

| Piece                                            | File                                      |
| ------------------------------------------------ | ----------------------------------------- |
| Reading page, size, search and sort from the URL | `src/shared/lib/list/list-params.ts`      |
| Counting and reading a page, one or two groups   | `src/shared/lib/list/load-page.ts`        |
| Plain text search                                | `src/shared/lib/list/search-text.ts`      |
| Changing the URL                                 | `src/shared/hooks/use-list-url-params.ts` |
| Search field and page buttons                    | `src/shared/components/list/`             |

The table itself stays `src/components/ui/data-table.tsx`, which already supports server sorting. The audit log keeps its file names and exports as thin wrappers, so an ejected audit log file still compiles. Business records can use all of these pieces; they add only their own query and columns.

### D4. What does the members list look like?

- **A. The same table as users.** Sorting by header, column menu, one code path. On a phone the table scrolls sideways.
- **B. Keep the `<ul>`, add search and page buttons.** Closest to today, but sorting needs a separate select, and business records cannot copy it.

**Recommendation: A.** Kept: avatar, "(You)", suspended badge with its hint, role select under the same rules, Remove with the same conditions, the invite form and the list of pending invitations with Cancel. Invitations are not paged or searched, because there are at most 100. Open question 1.

### D5. What does the user see?

- Search is applied on Enter or when the field loses focus. A search on every key would run a query per letter.
- Changing the search, filter, sort or size goes back to page 1. Row actions keep the URL.
- "No users." appears only when there are no rows and no search or filter. Otherwise the text is "No results".
- The page buttons show "1–50 of 5,000".
- The default sort now shows its arrow in the header.
- A new user is visible at once only on page 1 with the default sort.

### D6. What happens to the old queries?

`getUserAccountsQuery()` and `getOrganizationMembersQuery()` are named in the documentation, and a project may use them, for example in a select.

- **A. Keep them unbounded, marked as deprecated.** The slow path stays one import away.
- **B. Keep the names, return 50 rows.** A select would silently lose people. The worst choice.
- **C. Remove them, add `listUserAccountsQuery(input)` and `listOrganizationMembersQuery(input)`.** Old code fails in the type check, with the fix in the release note.

**Recommendation: C.** For a select, the release note shows a small query of the project's own with `organizationId` and `take`. The type of one row does not change. Open question 4.

### D7. What about columns, filters and files of a project?

- **Contributed columns** (`users.table.columns`) and **row actions** (`users.table.row-actions`) keep their contract and props. Contributed columns could never be sorted or searched, so nothing is lost. A column that loads its own data now does it 50 times at most, not 5,000.
- **New sort or filter extension point?** Alternatives: (A) none now; (B) a contribution gives a Prisma condition. B puts project code inside a security filter and needs its own design. **Recommendation: A.** Open question 2.
- **Ejected files.** `gato update` merges them. If the merge conflicts, the update says so. If an ejected `users-manager.tsx` merges without a conflict but still expects `users`, the type check fails, because the page now passes `result` and `filters`. It must not show 50 rows as if they were all. The plan tests this case.
- **A project's own `page.tsx`** that calls the old query fails in the type check (D6).

### D8. Is it safe to put the search text in the URL?

A name or an email can be there. A shared link and the back button need it, and the audit log already does this.

- **A. Keep it in the URL and remove queries from GatoJS traces.**
- **B. Keep the search only in the browser's memory.** Reload loses it, and the server cannot render the page.

**Recommendation: A**, with a separate small fix that removes the query from span attributes. It also closes the token problem above. GatoJS never logs the search. The access log of a reverse proxy is outside GatoJS; the documentation will say so. Open question 3.

### D9. Which session read do all parts of the shell use?

- **A. One database read, shared by the render.** `getCurrentUser()`, `requireUser()`, the impersonation details and the switcher use `readAuthoritativeSession()`.
- **B. Use the cookie cache everywhere.** Faster, but a ban would work after up to 5 minutes.
- **C. Joins in Prisma.** One query fewer, but a preview feature. Row 10, not now.

**Recommendation: A**, plus:

- the member and the organization timezone are read together; the timezone is used only after the membership or service mode is confirmed;
- the layout starts the organization context, the user and the switcher together;
- the switcher of a normal user becomes one query on `Organization` with `members: { some: { userId } }`.

Expected queries per page (audit's count today, fresh / expired cookie):

| Page                       | Today             | After, both cases         |
| -------------------------- | ----------------- | ------------------------- |
| Dashboard                  | 6 / 12            | 5                         |
| Account                    | 7 / 15            | 6                         |
| Organization settings      | 7 / 11            | 6                         |
| API keys                   | 8 / 12            | 7                         |
| Audit log                  | 10 / 14           | 9                         |
| Webhook detail, Admin jobs | 9 / 13            | 8                         |
| Users                      | 8 / 12            | 8, one more for the count |
| Members                    | 10 / not measured | 10 or fewer               |

These are calculated. The plan measures them.

Reads that stay on the cookie cache, because they are not part of the shell: accepting an invitation (page and command) and changing the password.

### D10. How does the generator learn the icon names?

- **A. Read the `icon` strings from `module.ts` as text.** No new dependency. The value must be a plain string.
- **B. Import `module.ts` in Node.** Path aliases and TypeScript do not load without a compiler.
- **C. Let `module.ts` import the icon component.** The type check finds mistakes, but `module.ts` also loads in the worker, which must not contain React, and every existing project would have to change.

**Recommendation: A.** The generator looks only inside the `nav` array. If `nav` or `icon` is not written as a literal (a constant, a spread, a function call), it stops and says what to write. All eight GatoJS nav items and the scaffold already use literals.

### D11. Which file holds the imports?

- **A. `src/modules.data.generated.ts` or `src/server-registry.generated.ts`.** Not possible: the worker loads them, and they must not import React.
- **B. `src/modules.client.generated.ts`.** Works, but the sign-in form and the auth client import it too, so the icons could reach public pages.
- **C. A new `src/nav-icons.generated.ts`, imported only by the sidebar.**

**Recommendation: C.** It looks like this:

```ts
import { UsersIcon, WebhookIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const navIcons: Readonly<Record<string, LucideIcon>> = {
  users: UsersIcon,
  webhook: WebhookIcon,
};
```

A new generated file means a new `gatoFormat` (25 if it is still free). An older CLI then refuses the update with its existing message instead of leaving a broken import. The worker's bundle check also lists the new file as forbidden.

### D12. What happens with a wrong or old icon name?

| Situation                                                               | Result                                                                                                                                                   |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any of the 1,951 names that work today, aliases such as `home` included | Keeps working                                                                                                                                            |
| Unknown name, lucide-react installed                                    | `gato generate` fails, writes nothing, and names the file, the module and the icon, with the closest name                                                |
| `icon` or `nav` is not a literal                                        | `gato generate` fails and says to write the name as a string                                                                                             |
| lucide-react is not installed yet (`gato create`, a clean checkout)     | The file is written and the names are not checked. `gato generate` says so. A wrong name then fails in the type check, because the import does not exist |
| The project's own lucide-react version has removed the icon             | The same check, against the project's version. If only the later `npm install` removes it, the type check fails                                          |
| `module.ts` was edited and `generate` was not run                       | The sidebar shows the `box` icon, never an empty space, and a test that ships with the project fails and names the command                               |

The names come from the project's own `lucide-react`, not from a list inside the CLI, so a project with another version is checked correctly.

`gato update` runs `generate` at its end. If a project has an unknown name, which today shows as an empty space, the update keeps the updated files and ends with "generate failed. Run: npm run gato -- generate"; that command prints the exact icon.

### D13. How do we keep the dynamic import out?

- **A. An ESLint rule for everyone.** It would break a project that uses dynamic icons on purpose, for example in an icon picker.
- **B. A test in this repository over all GatoJS code, and a file count in the CI job that builds a generated project.**

**Recommendation: B.** The count limit is 200 JavaScript files in `.next/static`: far above 40, far below 1,728. A project that ejected `app-sidebar.tsx` keeps working with the dynamic import but does not get the smaller size. The release note says how to change it.

### D14. Order with other work

| Work                          | Shared files                                                            | Order                                                                                           |
| ----------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Two-factor sign-in            | TF7 edits the users columns, row type and query                         | Lists first. If TF7 is ready earlier, lists rebase and add `twoFactorEnabled` to the new select |
| Two-factor and API key limits | Both change `core.json` and versions, not the files of the session work | Any order; the later one rebases                                                                |
| MCP                           | T0.1 edits `org-context.ts` and `helpers.ts`; T3.2 lists members        | Session work first. T3.2 reuses the members conditions from this work                           |

The three changes do not depend on each other and can be released separately.

## Security rules

- The users query needs an admin with an active organization, as today. The members query filters by `organizationId` from `getOrgContext()`, in every group, count and search.
- Search and filters are combined with the organization condition by `AND`. They can only make the result smaller.
- Sort fields come from a fixed list. A field name from the URL never reaches Prisma.
- The ban reason and end date are returned only for a suspended account and only to an admin, as today. Members never get them.
- No `withoutTenantScope` in either list query.
- Errors and logs do not contain the search text.

## Messages

User-facing text ships in `pl` and `en`. Shared texts already exist under `common` (`search`, `search-placeholder`, `no-results`, `clear-filters`, `table.*`). New keys are in the plan.

## Not now

| Row | What                                                         | Recommendation                                                                |
| --- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| 4   | Cookie banner without Zod (−31 KB gzip)                      | Good next step. Keep checks as strict as today                                |
| 5   | Index on `audit_logs(user_id)`                               | Do it with the next migration. Deleting a user goes from 253 to 1.4 ms        |
| 6   | Keep the timezone options in memory (33 → 11 ms CPU)         | Small and safe with a short lifetime, because offsets change with summer time |
| 7   | Date limit in the webhook list cursor (8.3 → 0.9 ms)         | Small. Round the limit up by 1 ms so no row is lost                           |
| 8   | Send only the needed messages (−8 KB gzip)                   | Wait. It needs a rule and a test, or texts will go missing                    |
| 9   | Limit the audit log count, load actors later (12.5 → 3.4 ms) | Wait until a real organization has a log this large                           |
| 10  | Joins in Prisma, one more query fewer                        | Wait until the feature is stable                                              |

## Open questions

1. `[accepted]` Should the members list become the same table as the users list? Recommendation: **yes**. One pattern, sorting and column settings for free. On a phone it scrolls sideways.
2. `[accepted]` Is it fine that a project's own column cannot be sorted or filtered in 1.0? Recommendation: **yes**. It cannot today either.
3. `[accepted]` May the search text, which can be a name or an email, be in the page address? Recommendation: **yes**. Links and reload work, and GatoJS removes it from its traces.
4. `[accepted]` May we remove the two old queries, so old project code fails in the type check? Recommendation: **yes**. The other choices hide the problem.
5. `[accepted]` Should GatoJS raise better-auth's limit of 100 members per organization? Recommendation: **yes, as a separate small task**. Owner: 10,000 by default, and a project can change it. Otherwise the 101st invitation is refused, and larger member lists are rare.
