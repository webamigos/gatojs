# Export of a list to Excel and CSV: spec

Date: 2026-12-31 · Status: accepted 2026-12-31

People in a company take a list out of the app all the time: customers for a mailing, orders for the accountant, stock for a meeting. Today every project writes this alone, and the usual mistakes come back: a file cut after the first page, broken letters in Excel, amounts read as text, and an export that shows more than the screen.

## Goals

1. A developer adds an export to an existing list in about 20 lines: the columns and a button.
2. The file has the rows of the list with the filters, the search and the order from the screen, from all pages.
3. Nobody exports a row that they cannot see on the list, and an export needs its own permission.
4. The file is complete, or there is no file and a message says why.
5. Excel, LibreOffice and Google Sheets open the file with correct letters, numbers and dates.
6. The change log says who exported which list, with which filters, how many rows and when.

## Non-goals

- PDF of a list. It can come after the `documents` module, which brings the connection to Gotenberg.
- Large files made in the background, sending by e-mail, exports on a schedule.
- Import. An import of old data has its own tools.
- Choosing columns on the screen.
- An export for an API key or an MCP tool. They read pages of data.

## Current state

| Claim                                                                      | Status   | Evidence or correction                                                                                                                     |
| -------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| GatoJS has an export of a list                                             | wrong    | No such code in `src/`; CSV appears only in plans about import                                                                             |
| The state of a list is in the URL and one function reads it safely         | verified | `readListParams` in `src/shared/lib/list/list-params.ts`, ADR-114                                                                          |
| `count` and `find` of a list already stand apart from the paging           | verified | `ListGroup` in `src/shared/lib/list/load-page.ts`: a list is one or two groups, so an export can call the same `find` with a larger window |
| `gato generate` can collect a file such as `list-exports.ts` from features | verified | It does so for other files, `packages/gato-cli/src/generate/registry.ts`                                                                   |
| A feature can add a permission with default roles                          | verified | `permissions` in `defineModule`, for example `uploads.view-all`                                                                            |
| A project can narrow what a person sees                                    | verified | `defineDataScope` in `src/shared/lib/auth/data-scope.ts`; the condition is a part of the `where` of a list                                 |
| `trackAudit` tells the caller that an entry was not saved                  | wrong    | It logs the error and goes on (`src/shared/lib/audit.ts`), see D6                                                                          |

## Decisions

### D1. Where does it live?

- (a) a module `list-export`;
- (b) the core.

Recommendation: (a). A project without exports gets no route and no button. The two definitions, `defineListSource` and `defineListExport`, are in the core, as `defineMcpTools` is: a module such as `audit-logs` can then describe its export, and it does nothing in a project without `list-export`.

### D2. How is an export described?

The list gives out its source, and both the page and the export use it. There is no second query that could differ.

```ts
export const customerList = defineListSource({
  module: "customers",
  groups: (context, input) => {
    const where = customerWhere(context, readCustomerListFilters(input));
    return [{ count: …, find: … }];
  },
});

export const listExports = [
  defineListExport({
    key: "customers.list",
    source: customerList,
    permission: "customers.export",
    columns: [
      { key: "name", type: "text", value: (row) => row.name },
      { key: "taxId", type: "text", value: (row) => row.taxId },
      { key: "createdAt", type: "moment", value: (row) => row.createdAt },
    ],
  }),
];
```

The first line of the file has the texts `<feature>.export-<name>-<column>` of the feature in the language of the page. A test of the module fails when a text is missing in a language of the project.

Only the listed columns go out. A new field of the model never gets into a file on its own.

### D3. How are the rows read?

- (a) page by page, with a check that the number of rows agrees at the end;
- (b) one query with a limit.

Recommendation: (b). Pages read one after another can lose or repeat a row when somebody changes the list in the meantime, and the check only turns this into an error. One query gives one state of the data. The limit is 10 000 rows, and an export can set its own up to 50 000. The query asks for one row more than the limit: when it comes back, the person gets "The list has more than 10,000 rows. Narrow it with filters." and no file.

A list with two groups makes two queries, as the page does today, so a row that moves between the groups at that moment can be missing or appear twice. The documentation says so.

### D4. What does the file look like?

| Topic            | Decision                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Letters          | UTF-8 with the mark at the start (BOM); without it Excel breaks letters                                                                                                   |
| Separator        | `;` and a decimal comma where the language of the page writes a decimal comma (Polish, German), else `,` and a point. Excel of that language expects it                   |
| Number, amount   | Digits without spaces and without the currency: `12000,50`. The currency goes into the text of the column or into its own column                                          |
| Day, moment      | `2026-12-31` and `2026-12-31 14:05`, in the timezone of the organization                                                                                                  |
| Yes and no       | A text in the language of the page                                                                                                                                        |
| Text             | A text that starts with `=`, `+`, `-`, `@`, a tab or a line break gets `'` in front, so a spreadsheet does not run it as a formula. Numbers from the code are not changed |
| Name of the file | `customers-2026-12-31.csv`; the first part is a text in the language of the page, written without special letters                                                         |

A phone number that starts with `+` also gets `'`. That is the price of the protection, and the documentation says so.

### D5. How does a person get it?

A button "Export CSV" from the module, put next to the search. It takes the filters from the URL and is shown only with the permission. It fetches the file and saves it, so an error is a message on the page and not a page with a code. During the fetch it is busy.

`GET /api/list-exports/<key>` checks in this order: a session (401), the module of the list and the permission (404, so that a key does not tell what the app has), the limit (422). In service mode no confirmation is needed, because nothing changes, but the entry in the change log says that it was service mode.

### D6. What is written down?

`list-export.downloaded` with the key, the filters and the number of rows, in the change log of the organization, before the file is sent. The search text can be a name of a person: it is saved, because without it nobody can say what went out. The rows are never saved.

When the change log cannot be written, the export still works and the error is in the logs of the server, as for every other entry of the change log.

### D7. Which lists of GatoJS get it?

The audit log and the list of members of an organization, each with its own permission, as a second task. They also serve as examples.

### D8. A real Excel file (`.xlsx`) too?

- (a) CSV only;
- (b) both from the same definition, `GET /api/list-exports/<key>?format=xlsx`, and a menu "Excel / CSV" on the button.

Decision: (b). The source, the permission, the limit, the change log and the button are the same; only the writer of the file differs. In an `.xlsx` numbers, amounts and days have a type, so the separator, the letters and the `'` in front of a phone number are no longer a problem. A value is written as a text or a number, never as a formula.

A value of a column therefore says what it is: a text, a number, an amount with two places, a day, a moment, or yes and no. CSV needs this too.

Library, checked on 2026-12-31 with 50,000 rows of 10 columns on Node 24:

| Way                             | Time  | Highest memory | Packages it installs |
| ------------------------------- | ----- | -------------- | -------------------- |
| `fflate` and a small own writer | 0.6 s | 362 MB         | 1                    |
| `hucre`                         | 0.6 s | 391 MB         | 1                    |
| `write-excel-file`              | 1.1 s | 383 MB         | about 40             |

Decision: `fflate` for the zip and an own writer of one sheet. The file has six small parts, and `fflate` has no dependencies. A test reads the file back with another library (`hucre`, only for tests), and the file is opened once in LibreOffice before the release. Not included: colors, formulas, several sheets.

## Tasks (a plan follows)

1. The module: source, definition, route, file, button, texts, a proof in a generated project.
2. The two lists of GatoJS, documentation, the skill `gato-new-module`.

## Answers of the owner

Decided by: the owner, 2026-12-31. All four recommendations were accepted.

1. Owner and admin may export by default; a project gives the permission to other roles.
2. The limit is 10,000 rows, up to 50,000 for a chosen export.
3. The audit log and the list of users get an export from the start.
4. `.xlsx` is in the first version, next to CSV (D8).
