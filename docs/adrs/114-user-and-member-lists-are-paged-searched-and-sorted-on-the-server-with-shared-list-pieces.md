# ADR-114: User and member lists are paged, searched and sorted on the server, with shared list pieces

**Status:** Proposed
**Date:** 2026-12-24
**Decided by:** an agent with the owner (spec D1 to D8, accepted 2026-12-23)

## Context

The users list and the members list read every row, rendered every row and sent the same data again for the browser. With 5,000 accounts the users page was 28 MB of HTML, took 2.2 s, and the server stopped answering its healthcheck. The audit log already had server pages, but its helpers lived in an optional module, so core could not use them.

## Decision

`/users` reads one page of rows. The page number, page size, search, filter and order are in the URL, so a link, a reload and the back button work. `listUserAccountsQuery(input)` and `listOrganizationMembersQuery(input)` replace `getUserAccountsQuery()` and `getOrganizationMembersQuery()`, which are removed. Members are now a table like users.

### Shared pieces

| Piece                                                                          | File                                          |
| ------------------------------------------------------------------------------ | --------------------------------------------- |
| `readListParams`, `readPage`: page, size, order and search from the URL        | `src/shared/lib/list/list-params.ts`          |
| `loadPage`: counts and reads a page from one or two groups                     | `src/shared/lib/list/load-page.ts`            |
| `containsText`: search that ignores case and reads `%`, `_` and `\` as text    | `src/shared/lib/list/search-text.ts`          |
| `useListUrlParams`, `useListSorting`: change the URL                           | `src/shared/hooks/`                           |
| `useRowFocus`, `useFocusAfterBusy`: focus after a row action                   | `src/shared/hooks/use-row-focus.ts`           |
| `SearchField`, `ListRegion`, `ListPagination`                                  | `src/shared/components/list/`                 |
| `LG_COLUMN`, `XL_COLUMN`, `stickyActionsColumn`                                | `src/shared/components/list/list-columns.tsx` |
| For lists of people: `AccountListToolbar`, `PersonNameCell`, `PersonEmailCell` | `src/shared/components/list/`                 |
| For lists of people: `accountSearchWhere`                                      | `src/shared/lib/list/account-search-where.ts` |
| For lists of people: `suspendedUserWhere`, `activeUserWhere`                   | `src/shared/lib/auth/account-status-where.ts` |

The table stays `DataTable` (`src/components/ui/data-table.tsx`). A module adds its own sort columns, query, conditions and table columns. The audit log keeps its file names and exports and calls the shared code.

### Limits of the input

| Parameter  | Allowed                                               | Otherwise                                        |
| ---------- | ----------------------------------------------------- | ------------------------------------------------ |
| `page`     | a whole number from 1 to 1,000,000                    | 1                                                |
| `pageSize` | 25, 50, 100                                           | 50                                               |
| `search`   | 1 to 200 characters after trimming, no null character | no search                                        |
| `status`   | `suspended`                                           | all                                              |
| `sortBy`   | a column from the fixed list of this list             | users `createdAt`, members `joinedAt`            |
| `sortDir`  | `asc`, `desc`                                         | the default of the list; `asc` for other columns |

A repeated parameter is invalid. A column name from the URL never reaches Prisma. Search and filter are joined with the organization condition by `AND`.

### Pages and order

- A page after the end shows the last page, for example after the last person on it was removed.
- Equal rows come newest first, then by id, so no row is repeated or lost between pages.
- Prisma cannot sort by a calculated status, or by one membership out of many. `loadPage` therefore takes one or two groups. For `status` they are active and suspended accounts. For `organizationRole` in the users list they are people outside the organization, and its members by role. Both groups are counted, then only the part that falls on the page is read.

### Contributed columns

A column from `users.table.columns` gets the rows of the current page and cannot be sorted. Contributed row actions keep their props.

### Layout and focus

- The layout follows the width of the window and uses CSS only. Below `xl` the email is under the name instead of in its own column. Below `lg` the date column is hidden too. The members table also hides its Status column below `lg` and shows a "Suspended" badge under the email. The actions column sticks to the right edge.
- After a row action the focus returns to the control of that row. When the row has left the page, it goes to the same control in the next row that has one, else in the closest previous one, else to the list region. Focus that the person has already moved elsewhere is left alone.

## Rejected alternatives

- Send all rows and render only the visible ones in a client-side table: the server still reads and sends everything.
- Cursor pages, loaded with "more", as webhook deliveries do: good for a log, bad for finding a person.
- Raw SQL for the two special orders: the tenant guard ([ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md)) refuses raw SQL inside a request without an exit. With two groups the conditions stay in Prisma, where the guard checks them.
- Drop the two special orders: it takes away a feature.
- Copy the audit log helpers into users and organizations: three copies.
- Keep the old queries: unbounded, the slow path stays one import away; cut to 50 rows, a select would silently lose people.
- Let a contribution add a sort or a filter: it puts project code inside a security filter and needs its own design.
- Keep the search only in the memory of the browser: a reload loses it, and the server cannot render the page.

## Consequences

- A new list page reuses the pieces above; the steps are in the `gato-new-module` skill, section "A list page".
- Project code that calls a removed query fails in the type check. A page uses the new query. A select needs a small query of its own with `organizationId` and `take`.
- The search text, which can be a name or an email, is in the page address, so the access log of a reverse proxy may hold it.
- A list that needs an order Prisma cannot express has two groups at most.

## Enforcement

- Input and pages: `list-params.test.ts`, `load-page.test.ts`, `search-text.test.ts` and `search-text.integration.test.ts` in `src/shared/lib/list/__tests__/`.
- Access, organization isolation, groups and order: `list-user-accounts-query.test.ts` and `list-user-accounts-query.integration.test.ts` in `src/features/users/services/queries/__tests__/`; `list-organization-members-query.test.ts` and `list-organization-members-query.integration.test.ts` in `src/features/organizations/services/queries/__tests__/`.
- URL, layout and focus: `src/shared/hooks/__tests__/use-list-url-params.test.tsx`, `src/features/users/components/__tests__/users-manager-list.test.tsx`, `src/features/organizations/components/__tests__/organization-members-list.test.tsx`.
- Contributed columns: `src/features/users/components/__tests__/users-manager-slots.test.tsx`, and the `people` fixture in a generated project.
- Shipped files and removed queries: `scripts/gato/__tests__/server-side-lists-release.test.ts`. In the browser: `e2e/user-lists.spec.ts`.
- Convention only: that a new list in a module uses the shared pieces.

## Sources

- Spec: [`2026-12-23-server-side-lists-and-one-session-read.md`](../specs/2026-12-23-server-side-lists-and-one-session-read.md), D1 to D8.
- Plan: [`2026-12-23-server-side-lists-and-one-session-read.md`](../plans/2026-12-23-server-side-lists-and-one-session-read.md), L1 to L8.
- Measurements: [performance audit](../notes/2026-12-23-app-performance-audit.md).
