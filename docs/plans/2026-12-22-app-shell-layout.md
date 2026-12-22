# App shell layout: organization switcher in the sidebar, tables without an empty row

Owner's review of the webhooks demo, 2026-12-22. Ships with the webhooks release.

## Why

- The organization switcher sits above every page title. Other apps keep it in the sidebar, and here it takes a row from the page.
- The `Columns` button of a table takes a row of its own, so there is an empty band between the page header (or the filters) and the table.

## Design

**Switcher.** `OrgSwitcher` moves into the sidebar, between the brand and the navigation. It is one button that opens a
dropdown menu (`src/components/ui/dropdown-menu.tsx`): the organizations as radio items, then a separator and `Create organization`.
The layout passes it to `AppSidebar` as the prop `organizationSwitcher?: ReactNode` (shared code does not import a feature).
It reads `collapsed` and the mobile state from `useSidebar()`.

**Header row.** The row above the page content keeps only the `app.header.actions` slot, aligned right. Without contributions it takes no space.

**Tables.** `DataTable` gets `toolbar?: ReactNode`: content on the left of the row that holds `Columns`. Pages without filters show
`Columns` elsewhere through the existing controlled props (`columnVisibility`, `onColumnVisibilityChange`) with
`useColumnVisibility` and `DataTableColumnVisibility`; the uncontrolled default stays as it is for project tables.

| Page                 | Where `Columns` goes                                          |
| -------------------- | ------------------------------------------------------------- |
| Webhooks, API keys   | page header, left of the main button                          |
| Webhook endpoint     | the row of the `Delivery log` heading, right                  |
| Users                | the row of the `All` / `Suspended` filters, right (`toolbar`) |
| Audit log, both tabs | the filter row, right, aligned to the bottom of the fields    |

**One frame for every table.** Today Users puts the filters and the table in a padded card, the audit log puts the table in a
card without padding, and Webhooks and API keys have no card. Every `DataTable` page uses the audit log's form: the table
alone in `<Card className="py-0"><CardContent className="p-0">`, with the header, filters and pagination outside it. `DataTable`
itself draws no frame, because project tables may already sit in a card. Empty states stay outside the card.

New message `organizations.switcher-current`: en `Organization: {name}`, pl `Organizacja: {name}`.

## Behaviors

1. Two organizations, `Acme` active: a group named `Organization` holds one button named `Organization: Acme`. No combobox and no separate plus button.
2. Opening it lists `Acme` (checked) and `Globex` as `menuitemradio`. Choosing `Globex` calls `enterOrganizationCommand` with its id once and refreshes the router. Choosing `Acme` calls nothing.
3. While switching the button is disabled. A refused or thrown command shows the same toast texts as today and enables the button again.
4. `canCreateOrganization`: the menu ends with `Create organization`, which opens the dialog of today. Without the flag there is no such item.
5. One organization and `canCreateOrganization`: the button shows its name, the menu has it checked plus `Create organization`. One organization without the flag: nothing is rendered.
6. The active organization is not on the list: the button shows and is named `Organization`.
7. Collapsed sidebar: the button shows the initials (`Acme Demo` gives `AD`), keeps the name `Organization: Acme Demo` and has it as `title`.
8. On the mobile menu a successful switch closes the drawer; a refused one leaves it open.
9. The app layout renders the switcher inside the sidebar (`complementary`) and not inside `main`.
10. No contribution to `app.header.actions`: `main` has no visible header row before the page content. With one: it is in `main`, before the content.
11. `DataTable` with `toolbar`: the toolbar and `Columns` share one row, `toolbar` first. With fewer than two hideable columns the toolbar still shows. Without `toolbar`: as today.
12. Webhooks and API keys with rows: `Columns` is in the page header (`data-slot="page-header"`) before the main button, exactly once on the page; hiding a column there removes it from the table. With no rows there is no `Columns`.
13. Webhook endpoint: `Columns` is in the same row as the heading `Delivery log`, once; hiding a column works. No deliveries: no `Columns`.
14. Users: `Columns` shares the row with the `All` and `Suspended` buttons, once.
15. Audit log, both tabs: `Columns` is in the filter card, once; the choice is still stored under `data-table:columns:audit-log` and `data-table:columns:audit-log-accounts`. No results: no `Columns`.
16. E2E (`e2e/multi-org.spec.ts`, `e2e/impersonation.spec.ts`): the same scenarios through the new menu; on a phone the switcher is in the drawer.
17. Webhooks, API keys, the deliveries of an endpoint and Users: the table is inside a card (`data-slot="card"`), and the card holds neither the page header, the `Columns` button nor the `All` / `Suspended` filters. An empty list renders no card.

## Mutations to kill

- `Create organization` shown without `canCreateOrganization`.
- The switcher rendered with one organization and no permission to create.
- The command called for the active organization, or with another id.
- The drawer closed after a refused switch.
- `Columns` rendered twice, or detached from the table's state.
