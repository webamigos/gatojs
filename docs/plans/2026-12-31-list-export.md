# Export of a list: plan

Spec: `docs/specs/2026-12-31-list-export.md` (accepted 2026-12-31). Task mode: strict. Integration branch: none.

| Wave | Tasks | Notes                                             |
| ---- | ----- | ------------------------------------------------- |
| 1    | T1    | The contract in the core and the two file writers |
| 2    | T2    | The module: registry, route, change log           |
| 3    | T3    | The button, a proof in a generated project        |
| 4    | T4    | Audit log and members, documentation, the skill   |

`gato-cli` changes in T2, so its npm version waits for the owner's approval.

## T1. The contract and the files

**Branch:** `feat/list-export-files` · Depends on: none · Status: in progress

Versions: core next minor; a new module `list-export` 0.1.0, dependency `fflate`, dev dependency `hucre`.

Seams:

`src/shared/lib/list/list-export.ts` (core, no Next.js, no React):

```ts
export type ExportColumn<Row> = { key: string } & (
  | { type: "text"; value: (row: Row) => string | null }
  | { type: "number"; value: (row: Row) => number | string | null }
  | { type: "amount"; value: (row: Row) => string | null }
  | { type: "day"; value: (row: Row) => string | null }
  | { type: "moment"; value: (row: Row) => Date | null }
  | { type: "yes-no"; value: (row: Row) => boolean | null }
);

export interface ListSource<Row> {
  module: ModuleKey;
  groups(context: OrgContext, input: unknown): LoadPageInput<Row>["groups"];
}

export function defineListSource<Row>(source: ListSource<Row>): ListSource<Row>;

export interface ListExport<Row> {
  key: string;
  source: ListSource<Row>;
  permission: PermissionKey;
  columns: readonly ExportColumn<Row>[];
  maxRows?: number;
}

export function defineListExport<Row>(
  definition: ListExport<Row>,
): ListExport<Row>;
export class ListExportError extends Error {}
```

An amount is a decimal text such as `"12000.50"`, as Prisma gives it. A day is `"2026-12-31"`.

`src/features/list-export/files/`:

```ts
export type Cell =
  | { type: "text"; value: string }
  | { type: "number" | "amount"; value: string }
  | { type: "day"; value: string }
  | { type: "moment"; value: string }
  | null;

export function exportCells<Row>(
  rows: readonly Row[],
  columns: readonly ExportColumn<Row>[],
  texts: { timezone: string; yes: string; no: string },
): Cell[][];
export function csvFile(
  headers: readonly string[],
  rows: readonly Cell[][],
  locale: string,
): Uint8Array;
export function xlsxFile(
  sheetName: string,
  headers: readonly string[],
  rows: readonly Cell[][],
): Uint8Array;
```

A `moment` in a cell is the local time without a zone, `"2026-12-31T14:05:09"`.

### Behaviors

`↵` is CR LF.

1. `defineListExport` refuses: no columns; two columns with the same key; a key that is not `<feature>.<name>` in lower case with dashes; a key whose first part is not the module of the source; `maxRows` of 0, 1.5 or 50001. The message names the export. Without `maxRows` it is 10 000.
2. Moment `2026-12-31T23:30:00.000Z`, timezone `Europe/Warsaw` → `2027-01-01T00:30:00`. Yes → `Tak` (from the texts), no → `Nie`, `null` → an empty cell.
3. CSV, `pl`: headers `Nazwa`, `Kwota`, a row `Łódź`, amount `12000.50` → the bytes EF BB BF, then `Nazwa;Kwota↵Łódź;12000,50↵`. `en` → `,` and `12000.50`. `de` → as `pl`. `pt-BR` → as `pl`. `en-GB` → as `en`.
4. An amount `"5000"` and `"5000.5"` → `5000,00` and `5000,50` in `pl`. A number `1234567.125` → `1234567,125`, without spaces. A number `NaN` or `Infinity` → an error, not a cell.
5. Quotes: `a;b` in `pl` → `"a;b"`; `a,b` in `pl` → without quotes; `say "hi"` → `"say ""hi"""`; a text with a line break → in quotes, the break stays.
6. Texts that start with `=`, `+`, `-`, `@`, a tab, CR or LF get `'` in front: `=1+1` → `'=1+1`, `+48 600` → `'+48 600`. The same with spaces or a full-width sign in front (`＝1`). A number `-5` stays `-5`. A header follows the same rule.
7. A day → `2026-12-31`, a moment → `2026-12-31 14:05` in CSV, in every language.
8. No rows → only the line of headers. An empty cell → nothing between the separators.
9. XLSX, read back with `hucre`: texts, `12000.5` as a number, a day and a moment as dates with a date format, an empty cell. `=1+1` is a text, not a formula, and has no `'`. `+48 600` is a text.
10. XLSX: `<`, `&`, `"`, `]]>`, an emoji and spaces at both ends come back the same. A character that XML does not allow (U+0000, U+000B, U+FFFF, half of an emoji) is left out, and the file opens.
11. XLSX: a text over 32 767 characters is cut to 32 767, which is the limit of Excel; half of an emoji does not stay at the end. A number with more than 15 digits is a text, because Excel would change its last digits.
12. XLSX: the first line stays in place when a person scrolls and is bold; the columns have widths from 10 to 60 characters by their longest text of the first 100 rows.
13. A name of the sheet with `[]:*?/\` or over 31 characters → the characters are left out and the name is cut; nothing left → `List`.
14. The same rows give the same bytes.
15. 10 000 rows of 10 columns in XLSX take under 2 seconds in a test (a guard against a slow join of texts).

### Mutations to kill

- The protection against formulas left out for one of the signs → behavior 6.
- The mark at the start of the CSV left out → behavior 3.
- The separator always `;` → behavior 3.
- A formula cell in place of a text → behavior 9.
- UTC in place of the timezone → behavior 2.

Gates: `npm run verify`, mutation tests of the changed files, `gato-code-review`; a file opened in LibreOffice in a container.

## T2. The module: registry, route and change log

**Branch:** `feat/list-export-route` · Depends on: T1 · Status: done

Versions: `list-export` 0.2.0, `gato-cli` minor, `create-gato-app` patch.

Seams:

- `gato generate` collects `src/features/<x>/list-exports.ts` (it exports `listExports`) into `moduleListExports` in `src/modules.generated.ts`, only when the module `list-export` is installed: `enabledModuleEntries([{ module: "customers", value: { load: () => import("@/features/customers/list-exports") } }], gatoConfig)`. Not in `src/server-registry.generated.ts`: the worker loads that file, and the source of a list is server code of Next.js. The import is lazy, as for `workflows`, so a page does not load every list. A `list-exports.ts` without `listExports` gives a note, as `flags.ts` does.
- Core `src/shared/lib/list/list-export.ts`: `export type ExportFormat = "xlsx" | "csv"` and `formats?: readonly ExportFormat[]` in `ListExport`; without it `["xlsx", "csv"]`.
- `src/features/list-export/registry.ts`: `findListExport(key: string): Promise<ListExport<unknown> | null>`; it loads only the module named by the first part of the key; two exports with one key, or an export of another module → `ListExportError`.
- `src/features/list-export/contracts/export-request.ts`: `readExportRequest(params: URLSearchParams): { format: ExportFormat; locale: Locale; input: Record<string, string | string[]> } | null`.
- `src/features/list-export/services/export-list.ts`: `exportList({ definition, context, format, locale, input }): Promise<{ ok: true; file: Uint8Array; name: string } | { ok: false; maxRows: number }>`.
- `src/features/list-export/file-name.ts`: `exportFileName(title, day, format)`.
- `src/app/api/list-exports/[key]/route.ts`.
- `auditActions`: `list-export.downloaded`. Texts of the module: `yes`, `no`, `errors.too-many-rows`, `errors.failed`, `errors.wrong-request`.

The texts of an export are in the messages of its feature: `export-<name>` is the title (the name of the sheet and the first part of the name of the file) and `export-<name>-<column>` is a header. For `customers.list` and the column `taxId`: `customers.export-list` and `customers.export-list-taxId`.

### Behaviors

1. `GET /api/list-exports/customers.list?format=csv&search=a&page=3&pageSize=10` → every row that fits the search, in the order of the list; `page` and `pageSize` do not matter.
2. `text/csv; charset=utf-8` or the type of XLSX, `Content-Disposition: attachment` with the name in ASCII and in UTF-8, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`.
3. No session → 401. An unknown key, a disabled module of the list, a disabled `list-export`, no permission of the export, no access to the module of the list → 404 with the same body. A person without an organization → 403.
4. A permission of the export without access to the module → 404: the export never opens more than the page.
5. `formats` in `defineListExport`: without it both, `xlsx` first; `["csv"]` → only CSV; an empty list or a repeated format → `ListExportError` with the key.
6. `format` missing, different from `csv` and `xlsx`, or not in the `formats` of the export → 400.
7. 10 000 rows → a file; 10 001 → 422 `list-export.too-many-rows` with the limit in the text, no file, no entry in the change log. The query asks for 10 001 rows at most.
8. Two groups: the second one is asked only for the rows that are left; together over the limit → 422.
9. Two organizations → each gets only its rows. A list with a data scope → only the rows of the person.
10. One entry in the change log: the key, the format, the number of rows, and the filters from the address without `format`, `page` and `pageSize`; at most 20 filters of 200 characters. In service mode and as another person the entry says so.
11. The query fails → 500 `list-export.failed`, no entry, the error is in the logs without the filters.
12. The language comes in `locale`, and one that the project does not have → 400; the timezone is of the organization.
13. The name of the file: title `Klienci – Łódź`, day `2026-12-31`, `xlsx` → `klienci-lodz-2026-12-31.xlsx`; a title without Latin letters → the ASCII name is `export-2026-12-31.xlsx` and the UTF-8 name keeps the title. A quote or a line break in a title never gets into the header.
14. `gato generate` without the module `list-export` → no `moduleListExports`; with it and no `list-exports.ts` → `export const moduleListExports: never[] = [];`.

### Mutations to kill

- The check of the module left out → behavior 4.
- The limit checked with `>=` → behavior 7.
- The entry written also after a refusal → behaviors 7 and 11.

Gates: as in T1, `npm run test:integration`, `gato-security-review`.

## T3. The button

**Branch:** `feat/list-export-button` · Depends on: T2 · Status: done

Versions: `list-export` 0.3.0.

`<ListExportButton exportKey="customers.list" />`, a server component that shows nothing without the permission, and a client menu "Export" (`dropdown-menu`) with the formats of the export: "Excel (.xlsx)" and "CSV". With one format it is a plain button without a menu. It reads the filters from the address, fetches the file, saves it, is busy meanwhile, and shows an error as a message. Texts in `en` and `pl`.

The formats are a setting of the definition, `formats: ["xlsx", "csv"]` in `defineListExport`: the order is the order in the menu, without it both are there, and an empty or repeated one is refused. T2 adds the field, because the route has to refuse a format that is not on the list. "PDF" becomes the third format when the module `documents` exists; the menu and the address do not change then.

Seams:

- `src/features/list-export/services/may-export.ts`: `mayExport(definition: ListExport<unknown>): Promise<boolean>` (the module of the list is open to the person and the permission is there). The route and the button both use it.
- `src/features/list-export/components/list-export-button.tsx`: `ListExportButton({ exportKey }: { exportKey: string }): Promise<ReactNode>`, a server component.
- `src/features/list-export/components/list-export-menu.tsx`: `ListExportMenu({ exportKey, formats }: { exportKey: string; formats: readonly ExportFormat[] })`, a client component.
- `src/features/list-export/download.ts`: `fileNameOf(contentDisposition: string | null): string` and `saveFile(file: Blob, name: string): void`.

### Behaviors

1. The person has no permission, or the module of the list is closed to them, or `list-export` is turned off → the button renders nothing.
2. The person may export → the menu gets the formats of the definition in their order.
3. A key that no export has → `ListExportError` "There is no export customers.nothing" (a mistake of the developer, not a missing right).
4. Formats `xlsx` and `csv` → a button "Export" that opens a menu with "Excel (.xlsx)" and "CSV (.csv)" in the order of the formats. Only `csv` → a button "Export" without a menu, which downloads at once.
5. The address `?search=alf&status=new&status=old&page=3&pageSize=50&sortBy=name`, language `en`, choice CSV on `customers.list` → one request to `/api/list-exports/customers.list` with `search=alf`, `status=new`, `status=old`, `sortBy=name`, `format=csv`, `locale=en`, without `page` and `pageSize`. A `format` or `locale` that is already in the address does not count.
6. The answer 200 with `attachment; filename="platnosci-2026-12-31.csv"; filename*=UTF-8''platnosci-2026-12-31.csv` → the file is saved with this name, and the address of the blob is freed.
7. `fileNameOf`: `filename*=UTF-8''%D0%B7-2026-12-31.csv` → `з-2026-12-31.csv`; without a header, or with a broken encoding → `export`.
8. While the file is made, the button is busy and a second click sends nothing. The focus stays on the button.
9. The answer 422 `{ error: "…", code: "list-export.too-many-rows" }` → a toast with this `error`. An answer without `code` (401, 404, a page of a proxy), and no network → a toast "The file was not made. Try again.". The button works again.
10. The answer 200 without `Content-Disposition`, such as the page of a proxy or a sign-in page → nothing is saved, and the toast "The file was not made. Try again.".

### Texts

| Key           | en            | pl            |
| ------------- | ------------- | ------------- |
| `export`      | Export        | Eksportuj     |
| `format-xlsx` | Excel (.xlsx) | Excel (.xlsx) |
| `format-csv`  | CSV (.csv)    | CSV (.csv)    |

### Mutations to kill

- `mayExport` left out in the button → behavior 1.
- `page` sent with the filters → behavior 5.
- The text of an answer without a code shown to the person → behavior 9.

A proof: a project from `create-gato-app` with an own module, `list-exports.ts` and the button; the file is downloaded in a browser.

Gates: as in T1, `gato-ui-screenshots`.

## T4. Lists of GatoJS and documentation

**Branch:** `feat/list-export-core-lists` · Depends on: T3 · Status: in progress

Versions: core 0.127.0, `list-export` 0.4.0, `audit-logs` 0.19.0. `requiresCore` of both modules is the new core.

Two gaps came out while these lists were read. A status, a role or an action is saved as a code and shown as a text, so a column has to know the language of the page. And a page of the core cannot import the button, because `list-export` may be missing.

Seams:

- `src/shared/lib/list/list-export.ts`: `interface ExportTexts { locale: string; text(key: string, values?: Record<string, string>): string }`. The columns of the type `text` get it as the second argument: `value: (row: Row, texts: ExportTexts) => string | null`. A column with one argument works as before. `key` is a full key, such as `"audit-logs.action-member-invited"`.
- `src/features/list-export/files/export-cells.ts`: `CellTexts` gets `texts: ExportTexts`. `services/export-list.ts` makes it for the language of the address.
- A slot of the core `app.list.actions`, server, context `{ list: string }`: "Buttons of a list, next to its title, rendered with the key of the list". `src/features/list-export/slots.ts` puts the button there: contribution `list-export.button`, priority 50, component `components/list-slot-button.tsx`, `ListSlotButton({ list }: { list: string })`, which renders nothing for a list without an export.
- `src/features/audit-logs/services/audit-log-list.ts`: `auditLogList = defineListSource({ module: "audit-logs", … })`; `listAuditLogsQuery` reads its page through the same groups, so the list and the file cannot differ. `src/features/audit-logs/list-exports.ts`: `audit-logs.entries`, permission `audit-logs.export`.
- `src/features/organizations/services/member-list.ts`: `memberList = defineListSource({ module: "organizations", … })`, used by `listOrganizationMembersQuery` too. `src/features/organizations/list-exports.ts`: `organizations.members`, permission `organizations.export-members`.
- Both permissions: `defaultRoles: ["owner", "admin"]`, an entry in `extension-points.json`.
- `audit-log/page.tsx`: the slot in `actions` of the page header, only on the tab of the organization. `users/page.tsx`: the slot goes to `OrganizationMembers` as `actions: ReactNode`, next to the heading "Members"; the list of all accounts gets none.

Columns of `audit-logs.entries`, in this order:

| Column         | Type     | Value                                                                                                    |
| -------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `created-at`   | `moment` | when                                                                                                     |
| `action`       | `text`   | the text of the action as on the page; an action that no module declares → its code                      |
| `entity-type`  | `text`   | as saved                                                                                                 |
| `entity-id`    | `text`   | as saved, empty without one                                                                              |
| `actor`        | `text`   | the name; without a person `source-system` of the module                                                 |
| `actor-email`  | `text`   | the address, empty without a person                                                                      |
| `impersonator` | `text`   | the name of the person who acted as the actor; the id when the account is gone; empty without one        |
| `channel`      | `text`   | the text of the badge: `badge-api`, `badge-mcp`, `badge-system`; empty for an ordinary change in the app |
| `service-mode` | `yes-no` | as saved                                                                                                 |

The data before and after a change are not in the file: they have any shape and any length, and the page shows them one at a time.

Columns of `organizations.members`: `name`, `email`, `role` (the text of the role as on the page), `status` ("Active" or "Suspended" as on the page), all `text`, and `joined-at`, a `moment`.

### Behaviors

1. A text column with `value: (row, { text }) => text("audit-logs.action-" + row.kind)`, language `pl`, kind `member-invited` → the cell has the Polish text of `audit-logs.action-member-invited`; the same export in `en` → the English one. A column with one argument works as before.
2. `ListSlotButton` with `customers.nothing` → nothing, no error. With `audit-logs.entries` and the permission → the button with this key.
3. Without `list-export` in the project the page of the audit log and the page of the members render without the button and without an error.
4. A CSV of the audit log in `en` with an invitation made by Alex → the first line `Date,Action,Entity,Entity ID,Actor,Email of the actor,Acting for them,Channel,Service mode`, and a row with the text of the action, not `member.invited`.
5. An entry without a person → "System" as the actor and an empty address. An entry of an impersonated person → the name of the impersonator in its own column. An impersonator without an account → the id.
6. Filters `action`, `userId`, `from`, `to`, `sortBy`, `sortDir` of the page work the same in the file. `page` in the address does not count.
7. Entries of organization B are not in the file of A, also when `entityId` of B is in the address.
8. The members sorted by `status` → the active ones first, then the suspended ones, each with its text; `status=suspended` → only the suspended ones.
9. A custom role `accountant` with the label "Accountant" → "Accountant" in the file; a role that no longer exists → the text `role-unknown` with the code, as on the page.
10. A member of the organization without the permission → no button on either page, and 404 from the address.
11. The tab of the accounts in the audit log and the list of all accounts → no button.
12. The page of the audit log and the page of the members show the same rows, order and page numbers as before this task. One difference: an address past the last page, such as `page=9` of a list with one page, now shows the last page, as the other lists do.

### Texts

| Key                                       | en                         | pl                        |
| ----------------------------------------- | -------------------------- | ------------------------- |
| `audit-logs.permission-export`            | Export the audit log       | Eksport dziennika zdarzeń |
| `audit-logs.export-entries`               | Audit log                  | Dziennik zdarzeń          |
| `audit-logs.export-entries-created-at`    | Date                       | Data                      |
| `audit-logs.export-entries-action`        | Action                     | Akcja                     |
| `audit-logs.export-entries-entity-type`   | Entity                     | Obiekt                    |
| `audit-logs.export-entries-entity-id`     | Entity ID                  | ID obiektu                |
| `audit-logs.export-entries-actor`         | Actor                      | Kto                       |
| `audit-logs.export-entries-actor-email`   | Email of the actor         | E-mail osoby              |
| `audit-logs.export-entries-impersonator`  | Acting for them            | Działa za tę osobę        |
| `audit-logs.export-entries-channel`       | Channel                    | Kanał                     |
| `audit-logs.export-entries-service-mode`  | Service mode               | Tryb serwisowy            |
| `organizations.permission-export-members` | Export the list of members | Eksport listy członków    |
| `organizations.export-members`            | Members                    | Członkowie                |
| `organizations.export-members-name`       | Name                       | Imię i nazwisko           |
| `organizations.export-members-email`      | Email                      | E-mail                    |
| `organizations.export-members-role`       | Role                       | Rola                      |
| `organizations.export-members-status`     | Status                     | Status                    |
| `organizations.export-members-joined-at`  | Joined                     | Dołączono                 |

### Mutations to kill

- The filter `organizationId` removed from either source → behavior 7.
- The code of the action written in place of the text → behavior 4.
- The groups of the status in the wrong order → behavior 8.
- The button on the tab of the accounts → behavior 11.

Documentation: skill `gato-new-module` ("An export of a list"), one row in `AGENTS.md` (at most 30,600 bytes in all), a page `modules/list-export` in gatojs-docs, a release note. The page says: a project permission needs an entry in `extension-points.json`; two groups are two queries; `'` in front of a phone number in a CSV.

Gates: as in T1, `gato-ui-screenshots`.
