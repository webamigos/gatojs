---
name: gato-new-module
description: A new feature in a GatoJS project (a project module in `projectModules`) or a new GatoJS module. Walks through `defineModule`, the manifest, `gato generate`, schema and migration, organization isolation tests, an endpoint for an API key. Triggers - "new module", "new feature", "add a feature", "scaffold module", "new section of the app", "new database model", "API endpoint", "nowy moduł", "nowa funkcja", "dodaj feature", "nowa sekcja aplikacji", "nowy model w bazie".
---

# A new feature or module

The full walk-through on the `notes` example: https://docs.gatojs.com/guides/build-a-feature and https://docs.gatojs.com/guides/finish-a-feature.

## 1. Project feature or GatoJS module

- **Project feature** (default): code for this client only. An entry in `projectModules` in `.gato/state.json`, just a `manifest`, no version or hashes. `gato state sync` leaves it alone.
- **GatoJS module**: a feature many projects need. It is built in the `webamigos/gatojs` repo as `gato/modules/<x>.json`, with a version and an owner for every file and dependency (https://docs.gatojs.com/contributing/new-kit-module).

In neither case does a module edit core files. Change core behaviour (a slot, a component override, an event, a command hook, configuration) through the keys in `EXTENSION_POINTS.md`, following the `gato-extend` skill (`.agents/skills/gato-extend/SKILL.md`). Describe the module's own points (navigation ids, slots, events, commands, permissions) in `src/features/<x>/extension-points.json` and run `npx gato generate`.

## 2. Steps

Run `npm run task:mode` first.

Then scaffold the boilerplate with `gato new` and write the logic by hand:

```bash
npx gato new feature <x> [--icon <lucide-name>] [--no-page]
npx gato new model <x> <Name> [--table <name>] [--archivable] [--archive-reason]
npx gato new query <x> <name> [--kind list|get] [--model <Name>]
npx gato new command <x> <name> [--kind create|update|delete|archive|restore|custom] [--model <Name>] [--permission <key>] [--event <name>] [--reason required|optional]
npx gato new page <x> <path> [--query <name>]
npx gato new mcp-tool <x> <name> [--kind list|get] [--model <Name>] [--query <name>] [--permission <key>]
npx gato new workflow <x> <name> [--model <Name>]
```

- `--dry-run` prints the plan (files to create, files to edit, refusals) and writes nothing; run it first.
- `--json` prints the same report as JSON for a tool or an agent; combine it with `--dry-run`.
- `--no-generate` skips the `gato generate` run that follows a kind which changes the module registry.
- A command never overwrites a file and never touches a Gato file, a generated file or a test path: it refuses and exits with code 1, and writes nothing (all or nothing). `new feature` accepts a folder that holds only tests. It also refuses inside the GatoJS repository; run it in a project.

What each command writes:

- `new feature`: `src/features/<x>/module.ts`, `src/features/<x>/i18n/<locale>.json` for every locale in `.gato/state.json`, `src/features/<x>/extension-points.json`, a `projectModules` entry, and (without `--no-page`) `src/app/[locale]/(app)/<x>/page.tsx` guarded by `requireModuleAccess`; then `gato generate`.
- `new model`: a Prisma model in `prisma/schema/<x>.prisma` (native uuid id, `organizationId`, the index and the `Organization` relation) and the matching `schemaRelations` and `files` entries in the manifest. Run the migration yourself: `npx prisma migrate dev --name <name>`, then `npm run db:generate`. `--archivable` adds `archivedAt` and `archivedById`: queries then return only active records unless the `where` mentions `archivedAt`. `--archive-reason` next to it adds `archiveReason`.
- `new query`: `src/features/<x>/services/queries/<name>-query.ts` guarded by `requireModuleAccess("<x>")`, filtered by `organizationId`, and the row type in `contracts/`.
- `new command`: `src/features/<x>/services/commands/<name>-command.ts` with `"use server"`: a command built with `defineCommand` and exported through `runCommand`, registered in the `commands` array of `module.ts` and in `extension-points.json`, with a Zod schema in `contracts/` and the error messages in every locale file. It declares and emits an event after the write (`<x>.created`, or `<x>.<model>-created` when the model is not the feature's own entity) with its schema in `src/features/<x>/events.ts`; add the fields a subscriber needs. `--event <x>.<name>` overrides the name; `--kind custom` gets an event only with `--event`. A command that writes and emits no event fails `src/__tests__/command-events-guard.test.ts`; a write that is not a domain change gets an entry with a reason in `command-events.project.json` (`{ "commandsWithoutEvents": { "<command key>": "<reason>" } }`).
- `new command --kind archive` and `--kind restore` (an archivable model only): the command through `runArchive` or `runRestore`, the event `<x>.<model>-archived` or `-restored`, and the definition `src/features/<x>/<model>-archive.ts`, written once. `--reason required|optional` (only with `--kind archive`, needs `archiveReason`) says whether the person must give a reason; without it a model with the column gets `optional`, and an existing definition is edited by hand. The report names the button to show. `--kind delete` for an archivable model deletes archived records too.
- `new page`: `src/app/[locale]/(app)/<path>/page.tsx` for a route inside the feature, with the heading message in every locale file; `--query` binds it to an existing query.
- `new mcp-tool`: a read-only tool for AI apps, `<x>.<name>`, in `src/features/<x>/mcp-tools.ts` and in `extension-points.json`, with a new query `<name>-query.ts` (a list takes `limit` and `offset`; `--kind get` takes an `id`); then `gato generate`. `--query <name>` uses an existing query with the parameters `()`, `(limit: number)`, `(limit: number, offset: number)` or `(id: string)` instead; the tool then returns only `id`. Edit the title, the description and the output fields: an AI app reads everything `output` lists. Without `--permission <key>` every member can use the tool; with it, call `requirePermission("<key>")` in the query too. AI apps reach the tools when the project has the `mcp` module (`npx gato add mcp`); the rules are in the skill `gato-extend`.
- `new workflow`: statuses with rules for a model of the feature; needs the `workflows` module. It writes `src/features/<x>/<name>-workflow.ts` (draft, submitted, approved, rejected), `services/commands/transition-<name>-command.ts`, the event `<x>.<name>-transitioned`, the registration in `workflows.ts`, the permissions `<x>.submit-<name>` and `<x>.decide-<name>`, the texts in every locale file and `workflows` in `requires`. It adds `status`, `statusSince` and an index to the model when they are missing. It refuses a model that already has a workflow, and a model whose `id` is not a UUID. See "A record with a status" for what is left.
- No command writes tests, with one exception: `new workflow` writes `src/features/<x>/__tests__/<name>-workflow.test.ts`, which fails when a status, a transition, a permission or a kind of record has no text in a language. Each report lists the tests to write (an isolation test for a query, a command or an MCP tool, a page test, a unit test); they come from `test-writer`, below. Generated messages are placeholders in every locale; the report lists the keys under `toTranslate` for you to translate.

Then the hand-written steps, which the commands do not replace:

1. **Directory and definition:** `src/features/<x>/module.ts` with `export default defineModule({...})`, strings in `src/features/<x>/i18n/<locale>.json` for every language in `locales` in `.gato/state.json`. Optionally `src/features/<x>/env.ts` (`envSchema`), `src/features/<x>/auth.ts`, `src/features/<x>/auth-client.ts`, `src/features/<x>/mail-transport.ts` (a mail provider: `defineMailTransport`, see the `gato-extend` skill), `src/features/<x>/signup.ts` (client-safe `defineSignupFields([...])`: fields and consents on the sign-up form) and `src/features/<x>/signup.server.ts` (`defineSignupHandler`: stores the module's own values after the user is created; worker-safe, no Next or React).
   `auth.ts` exports one better-auth plugin as `authPlugin`, or several as the array `authPlugins`, added in the array's order; `npx gato generate` refuses a file that exports both names.
   A module that cannot work without another one names it in `requires: ["jobs"]`, in `module.ts` and in the manifest: `module.ts` stops the start when `src/gato.config.ts` disables the needed module, the manifest of a GatoJS module makes `gato add` install it, and a project manifest is refused while it is not installed.
2. **`projectModules` entry:** the key equals `manifest.name`, `files` has the pattern `src/features/<x>/**`. Without the entry `npx gato generate` prints `No changes` and the feature does not reach the registry.
3. `npx gato generate`. Don't fix generated files or `gato:*` regions by hand.
4. **Schema:** the model in its own file `prisma/schema/<x>.prisma`, with `id String @id @default(uuid(7)) @db.Uuid`, a required `organizationId String @map("organization_id") @db.Uuid` (every foreign key is `@db.Uuid`; the architecture test `prisma-ids-are-native-uuids` fails otherwise), an `@@index([organizationId])` index and a relation to `Organization` with `onDelete: Cascade`. Declare the back-relation field on `Organization`, `User` or a model of another module in the manifest's `schemaRelations`; the generator writes it into the `gato:relations` region of that model. For a model of another module name that module in `requires`; `new model` gives every model an empty region (`// gato:relations:start` and `// gato:relations:end` on two lines), and `generate` says where one is missing. A relation with `onDelete: Restrict` to another module needs an own `organizationId` with a cascade in the same model, or an organization cannot be deleted. Prisma generates the id, so a raw SQL insert passes `newId()` from `@/shared/lib/ids`, and contracts validate ids from clients with `idSchema` from the same place (a malformed id then behaves like an unknown one). A model with a scalar `organizationId` is covered by the organization guard automatically: a query without an `organizationId` filter, or for another organization than the one of the request, throws `TenantScopeError`. Give every domain table an `organizationId`, also a child table such as invoice lines: the guard does not check a table without it. A foreign key between two such tables is composite, so the database refuses a link to another organization: `@@unique([organizationId, id])` on the parent and `@relation(fields: [organizationId, customerId], references: [organizationId, id])` on the child.
5. **Migration:** `npx prisma migrate dev --name <name>`, then `npm run db:generate` (`migrate dev` does not generate the client). The project commits the migration directory; GatoJS does not commit migrations.
6. **Contracts:** types and Zod schemas in `contracts/`.
7. **Tests, implementation and gates:** run `npm run task:mode` first, then follow the `gato-task` skill (`.agents/skills/gato-task/SKILL.md`): a plan with "Behaviours" (and "Mutations to kill" in strict mode), tests from `test-writer` before the code, the implementation with locked tests, `test-reviewer` (with mutation testing in strict mode), the gates. For a module also:
   - every query and command has an isolation test on a real database (`*.integration.test.ts`, helpers in `src/test/integration/`): two organizations, and a read or write with one's context doesn't touch the other's data;
   - a query in `services/queries/` after `getOrgContext()` or `requireModuleAccess(key)`, with an `organizationId` filter;
   - a command in `services/commands/` with `"use server"`, signature `(input: unknown, confirmation?: unknown)`, `assertServiceModeConfirmed(context, confirmation)` before Prisma, result `OperationResult<T>`;
   - or a command through `defineCommand` from `src/shared/lib/commands/define-command.ts`, when other modules must be able to stop it with a `before` hook: the export `(input, confirmation?)` returns `runCommand(command, input, confirmation)` directly, and the command key (`<x>.<name>`) goes into `commands` in `module.ts` (https://docs.gatojs.com/guides/command-hooks#hookable-commands-in-your-own-module, ADR-62);
   - a component calls the command through `useServiceModeAction().run` (a self command is called directly, see "Extending the user");
   - a form that edits an existing record sends the version it was loaded with, so nobody overwrites the change of another person: `recordVersion(record.updatedAt)` on the page, `recordVersionSchema` in the contract, `...unchangedSince(version)` in the `where` of `updateMany`, `recordChangedOrNotFound` when `count` is 0 (all from `src/shared/lib/commands/record-version.ts`), and `RecordChangedNotice` from `src/shared/components/record-changed-notice.tsx` over the fields. Keep the typed text and the loaded version until the person presses the button of the notice: `useReloadedRecord(record)` from `src/shared/hooks/use-reloaded-record.ts` gives the `record` to edit and `reload` for `onReload`; put the form in a component with `key={record.version}`;
   - ask before a destructive action: `useConfirmDialog` from `src/shared/components/use-confirm-dialog.tsx`, never `window.confirm`;
   - a page in `src/app/[locale]/(app)/<x>/` protected by `requireModuleAccess(key)`.

## 3. Send an email

A module sends mail through `sendEmail` from `@/shared/lib/mail` and never touches a provider itself.

1. **Template:** `src/features/<x>/emails/<name>.tsx` with `defineEmail({ id: "<x>.<name>", props, subject, render })`. Put the copy in `src/features/<x>/i18n/<locale>.json` (every locale in `.gato/state.json` `locales`; GatoJS itself: `pl` and `en`) under `<x>.emails.<name>` keys (ICU text, `{name}` placeholders) and read it with `t("subject")` from the render context (`t(` is scoped to the email id, works in the worker and lets projects override the text); inline `messages` per locale in a typed `LocalizedMessages` object (every language of the project; `EmailMessages` needs only `en`) still works but cannot be overridden, so prefer `t`; read such an object with `pickMessages(messages, locale)`, not `messages[locale]`. `next-intl` is not available in the worker.
2. **Send:** `await sendEmail({ template, to, props, locale, organizationId })`. Pass the recipient's `locale` (default is `defaultLocale`) and, for organization mail, `organizationId` from `getOrgContext().organizationId`; the layout then shows the organization name, and `replyTo` and `senderName` are options. The result is `{ ok: true, ... } | { ok: false, code }`; a provider failure does not throw.
   - `delivery`: `auto` (default) queues through `jobs` when it is enabled, else sends directly and returns `id: null` when queued; `queued` requires `jobs`; `delivery: "direct"` sends now and returns the provider result.
   - `idempotencyKey` stops a retried caller from sending twice; `tx` writes the outbox row in your transaction.
   - Layout: build module templates with `EmailLayout` and `EmailButton` from `@/shared/lib/mail/layout`, so they carry the project's `branding.email`.
3. **Secrets:** mark a template or a call `sensitive: true` when the body carries a credential or a one-time link; sensitive mail is never queued.
   **Organization and queue:** `organizationId` must come from `getOrgContext()` or the triggering event's origin, never from user input; inside an organization scope a different `organizationId` throws `MailOptionsError`. With `tx`, `mail.queue-failed` means the transaction is aborted: treat it as fatal. In `auto` without `tx`, a transient queue failure is not retried directly.
   **Attachments:** `attachments` takes at most 10 files, a MIME allow-list with a matching extension, and a total under `MAIL_MAX_MESSAGE_BYTES`. Bytes in memory go with `delivery: "direct"` only; queued mail takes a storage reference `{ source: "storage", key, organizationId, filename, contentType }`. The `key` must come from a record the caller may read, never from user input.
4. **Test:** `captureMail()` from `@/shared/lib/mail/testing` records what was sent, with the delivery decision, without a provider, a network or mailpit. To see queued mail run, pair it with `createMemoryJobRuntime` from `@/shared/lib/jobs/testing`.
5. Never import `nodemailer`, `resend` or the mail config of `@gatojs/env` in a module, and never import other files under `@/shared/lib/mail/`.
   The exception is a mail transport (`mail-transport.ts`): it imports its vendor SDK, `defineMailTransport` and `MailTransportError`, and `buildRawMailMessage` when the provider wants raw MIME, all from `@/shared/lib/mail`; never `nodemailer`.

Works the same from a command, a subscriber and a job handler (it is worker-safe).

## Store files

Import only `@/features/storage/api` and list `storage` in the `requires` of the module. Every call takes a scope (`organizationScope(context)`), and the namespace of a key is the key of your module.

- **Large files:** write with `putObjectStream`, read with `openObject`. A route checks access first and then answers with `await streamToCaller(stored, request.signal)`; never return `stored.body` directly, because a slow caller would hold the connection to the storage.
- **Links for a service:** `createReadLink` and `createWriteLink` open one object to a server, for 15 minutes by default and 6 hours at most. Create them in a job or a command and send them only in the signed body of a service call. Never log a link or put it in a job payload, an audit entry or a page. A link cannot be revoked.
- **Size of a written object:** `s3` does not enforce `maxBytes`. After the service has written, the job reads `objectSize(scope, key)` and deletes an object that is too large.
- **Deleting too early:** a deleted object can be written again with the same link until its `expiresAt`. Use a new key for every link, and delete a refused object again after `expiresAt`.

## Attach an uploaded file to a record

List `uploads` in the `requires` of the module and put `<FileUpload>` from `@/features/uploads/components/file-upload` on the page. In service mode the person confirms once: pass the confirmation of the upload on to your command, called directly and not through `useServiceModeAction().run`, which would ask again.

```tsx
<FileUpload
  purpose="offer"
  accept=".pdf"
  onUploaded={async (upload, { confirmation }) => {
    const result = await attachOfferFileCommand(
      { offerId, uploadId: upload.id },
      confirmation,
    );
    setError(result.success ? null : result.error);
    return result.success;
  }}
/>
```

The field stays disabled until the promise settles. `false` or a rejection means "not used": the field shows no success, and you show the error. The command still calls `assertServiceModeConfirmed` and looks up the upload with `organizationId`.

## A list page

A list that can grow reads one page at a time on the server (ADR-114). The state of the list (`page`, `pageSize`, `search`, `sortBy`, `sortDir`, your filters) is in the URL. Models: `src/features/users/` (the table and its state) and `src/features/organizations/` (stable cells, two reads next to the list).

1. **Input:** in `contracts/<x>-list.schemas.ts` list the sort columns and write `read<X>ListFilters(input: unknown)` with `readListParams(input, { sortColumns, defaultSort })` from `@/shared/lib/list/list-params`. It returns safe values for any input. Read your own filter with `valueOrUndefined(schema, toRecord(input).<name>)` from the same file. A filter by a person, a customer or a date: "A select, a date, a number" below.
2. **Query:** `list<X>Query(input: unknown)` in `services/queries/` calls the session guard, reads the filters itself and returns `loadPage(...)` from `@/shared/lib/list/load-page`, a `PaginatedResult`:

   ```ts
   const { organizationId } = await requireModuleAccess("invoices");
   const { page, pageSize, search, sortBy, sortDir } =
     readInvoiceListFilters(input);
   const where = {
     organizationId,
     ...(search === undefined ? {} : { number: containsText(search) }),
   };
   return loadPage({
     page,
     pageSize,
     groups: [
       {
         count: () => prisma.invoice.count({ where }),
         find: (window) =>
           prisma.invoice.findMany({
             ...window,
             where,
             orderBy: [
               { [sortBy]: sortDir },
               { createdAt: "desc" },
               { id: "asc" },
             ],
             select: { id: true, number: true, createdAt: true },
           }),
       },
     ],
   });
   ```

   - `count` and `find` use the same `where`, always with `organizationId`. Search goes through `containsText` from `@/shared/lib/list/search-text`, which reads `%` and `_` as text. End `orderBy` with a unique field, or rows repeat or get lost between pages.
   - Every name in `sortColumns` must be a field that `orderBy` accepts; map the others, as `MEMBER_ORDER` does in `organization-queries.ts`. For an order Prisma cannot express, such as a calculated status, pass two groups in the order they are shown.

3. **Page:** `page.tsx` awaits `searchParams` and passes them to the query, and `read<X>ListFilters(searchParams)` to the client component as `filters`, next to `result`.
4. **Table** (client component):
   - `useListUrlParams("/<x>")` gives `update`, `setFilter` and `isPending`; `useListSorting(filters, update)` gives `sorting` and `onSortingChange`. A new search, filter, order or size goes back to page 1.
   - `SearchField`, then `ListRegion` (`label`, `isPending`) around `DataTable` and `ListPagination` (`result`, `update`), all from `@/shared/components/list/`. For a list of people `AccountListToolbar` has the search and the "Suspended" filter.
   - `DataTable` gets `getRowId={(row) => row.id}`, `sorting`, `onSortingChange` and `enableMultiSort={false}`. Without `getRowId` the state of a row moves to another record on the next page.
   - The `id` or `accessorKey` of a sortable column equals its name in `sortColumns`; set `sortDescFirst` on it, and `enableSorting: false` on the others. Create the cell components once, outside the render, as `organization-member-columns.tsx` does: a new function remounts the cells on every refresh and drops the focus.
   - Narrow windows: spread `LG_COLUMN` or `XL_COLUMN` into the `meta` of a less important column, and `stickyActionsColumn(label)` into the actions column (all from `list-columns`).
   - When a row action can remove the row from the page, `useRowFocus(ids)` and `rowControlProps` move the focus to the next row. They know the controls `role`, `remove`, `menu` and `cancel-invitation`. When the list disappears with its last row, pass a heading (`tabIndex={-1}`) as `useRowFocus(ids, headingRef)`: it takes the focus then.
   - Show "nothing here yet" only without a search and a filter. `DataTable` shows "No results" itself.
5. **A list without a table**, for example a grid of cards in a fixed order. Steps 1-3 stay, with these differences:
   - No sort columns: build the filters from `readPage` and `textSchema` (also in `list-params`) instead of `readListParams`, and write a fixed `orderBy` that ends with a unique field:

     ```ts
     const raw = toRecord(input);
     return {
       ...readPage(raw, { pageSizes: [24], defaultPageSize: 24 }),
       search: valueOrUndefined(textSchema, raw.search),
     };
     ```

   - `ListRegion` goes around the grid (a `<ul>` with one `<li key={row.id}>` per card) and `ListPagination`, which gets the same sizes: `pageSizeOptions={[24]}`. With one size it shows no page size select.
   - Nothing shows "No results" for you. When `result.totalItems` is 0, show one of three texts inside `ListRegion` instead of the grid, checked in this order: a search or a filter is set, "no results"; `archived` is true (only with `readArchivedFilter`), "the archive is empty"; otherwise "no records yet". The "Archived" view does not count as a filter here.

6. **Tests:** two organizations (rows and `totalItems`, also with a search), a page after the end, rows equal in the chosen order, an unknown `sortBy`.

## An export of a list

With the module `list-export` a person downloads a list as an Excel file or a CSV, with the filters and the order of the page.

1. Move the reading of the list to a source, and let the page use it too: `loadPage({ page, pageSize, groups: customerList.groups(context, input) })`.

```ts
export const customerList = defineListSource<CustomerRow>({
  module: "customers",
  groups: ({ organizationId }, input) => {
    const where = customerWhere(organizationId, readCustomerFilters(input));
    return [
      {
        count: () => prisma.customer.count({ where }),
        find: (window) => prisma.customer.findMany({ ...window, where }),
      },
    ];
  },
});
```

2. Declare the export in `src/features/<x>/list-exports.ts` and run `npx gato generate`:

```ts
export const listExports = [
  defineListExport({
    key: "customers.list",
    source: customerList,
    permission: "customers.export",
    columns: [
      { key: "name", type: "text", value: (row) => row.name },
      {
        key: "status",
        type: "text",
        value: (row, { text }) => text(`customers.status-${row.status}`),
      },
      { key: "created-at", type: "moment", value: (row) => row.createdAt },
    ],
  }),
];
```

3. Add the permission to `module.ts` (and to `extension-points.json` when the feature has one), and the texts `export-list` (title and file name) and
   `export-list-<column>` in every locale.
4. Put `<ListExportButton exportKey="customers.list" />` in `actions` of `PageHeader`. It shows nothing without the permission.

- Only the listed columns leave the app. `defineListSource` and `defineListExport` are in `@/shared/lib/list/list-export`.
- 10,000 rows by default, `maxRows` up to 50,000. `formats: ["csv"]` gives a plain button in place of the menu.
- A list of a GatoJS module that must work without `list-export` uses the slot `app.list.actions` in place of the button.
- Each download is in the audit log, with the filters and the number of rows.

## A select, a date, a number

Ready fields for forms and list filters. Don't write your own, and don't use `<input type="date">` or `type="number"`: they follow the language of the browser, not of the app. Models: the filters in `src/features/audit-logs/components/`, the form in `src/features/workflows/components/transition-fields.tsx` (modules `audit-logs` and `workflows`; without them the rules below are enough).

**Choose one of many:** `SearchableSelect` from `@/shared/components/fields/searchable-select`, with `value: string | null` and `onChange`. For a few fixed choices keep `Select`.

- Up to about 500 options the page passes them all: `options={[{ value, label }]}`.
- Above that, or when the list grows with the data, it asks the server: `search={searchCustomers}`, where `const searchCustomers = fetchOptions("/api/customers/options")` (`@/shared/lib/options/fetch-options`) stands outside the component. Pass the chosen one as `selected={{ value, label }}`, read by a query limited to the organization; for an unknown id pass `null`. Read an id from the URL with `idSchema` from `@/shared/lib/ids`: a text that is not an id would fail in the database.
- The query in `services/queries/` takes `organizationId` from `requireModuleAccess("<x>")`, filters by it, searches with `containsText`, orders by the name and then the `id`, and ends with `take: OPTIONS_TO_READ` and `toOptionPage(rows.map(({ id, name }) => ({ value: id, label: name })))` (`@/shared/lib/options/option-page`).
- The route checks in this order, as `src/app/api/audit-logs/actors/route.ts` does: `isModuleEnabled` (404), `readOrgContextForApi` from `@/shared/lib/auth/api-org-context` (its `status`, 401 or 403), `checkModuleAccess("<x>")`, or `checkPermission(key)` when the list has its own permission (`null` is 403), then the query with `readOptionsQuery(request)` (`@/shared/lib/options/read-options-query`) in one `runInRequestOrganization`. Answer with `Cache-Control: private, no-store`. Don't use `requirePermission` there: it answers with a page. Add `src/app/api/<x>/**` to `files` of the module.
- The command checks the chosen id again, with `organizationId`. The list in the browser protects nothing.

**A day** (due date, paid on) is the text `2026-03-04` in the field, the URL and the contract. It has no timezone, so never pass it through `new Date()`.

| Place      | Use                                                                                                                                                                                                |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Field      | `DayField` from `@/shared/components/fields/day-field`, with `value: string` (`""` is empty). It also gives back a text that is not a day, so the schema must check it                             |
| Contract   | `calendarDaySchema`, `optionalCalendarDaySchema` (`""` becomes `null`) from `@/shared/lib/timezone/calendar-day-schemas`                                                                           |
| Error text | `t("day-invalid", { example: typedDayExample(today, locale) })` from `common`                                                                                                                      |
| Column     | `DateTime @db.Date`; `dayToDateColumn(day)` to write, `dateColumnToDay(date)` to read                                                                                                              |
| Shown text | `formatCalendarDay(day, locale)`                                                                                                                                                                   |
| Today      | `calendarDayInTimeZone(new Date(), context.timezone)`; in a component `calendarDayInTimeZone(new Date(), useTimezone())`, with `useTimezone` from `@/shared/components/timezone/timezone-provider` |

The other helpers without a path come from `@/shared/lib/timezone`. A moment (`createdAt`) is not a day: show it with `formatDateTime`.

**A range of days in a list filter:** `DayRangeField` from `@/shared/components/fields/day-range-field`. It calls `onChange` once per change, and only when each end is empty or a real day and the order is right.

- Read it with `...readDayRange(toRecord(input))` from `@/shared/lib/list/day-range` next to `readListParams`; other names in the URL: `readDayRange(toRecord(input), { from: "dueFrom", to: "dueTo" })`.
- In the query both ends are included. For a moment: `createdAt: momentsOfDays({ from, to }, timezone)`. For a day: `dueOn: { gte: from && dayToDateColumn(from), lte: to && dayToDateColumn(to) }`.
- Change both parameters in one `update` and delete `page`, as `setDayRange` in `src/features/audit-logs/components/use-audit-log-url-params.ts`. `setFilter` twice would load the list twice.
- "Clear filters" must also remove a wrong text that never reached the URL: give the field a `key` that changes on each clear, as `clearCount` in the same file.
- Its error takes no space: leave a gap of 20 px under it, as `gap-y-5 pb-2` in `audit-log-view.tsx`.
- Not for a form: it keeps a wrong range to itself, and the form would send the older one. Use two `DayField`s and check the order in the schema.

**A number** (price, discount, size) is a decimal text such as `1500.5` in the field, the contract and the props, and `""` is empty. Never pass an amount through `Number()` or `parseFloat()`: `0.1 + 0.2` is not `0.3` there.

| Place      | Use                                                                                                                                                                                                                                                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Field      | `MoneyField` (required `currency`, such as `EUR`), `PercentField` (`7.25` is 7.25%), `DecimalField` (`unit="mm"`) from `@/shared/components/fields/{money,percent,decimal}-field`. They also give back a text that is not a number, so the schema must check it |
| Contract   | `decimalSchema({ integerDigits: 10, fractionDigits: 2 })`, `optionalDecimalSchema` (`""` becomes `null`) from `@/shared/lib/numbers/decimal-schemas`. `min` is `"0"` unless you give another; `max` is a text too. Don't trim the text before the schema        |
| Error text | `t("number-invalid", { example: shownDecimal("1500.5", locale, 2) })` from `common`                                                                                                                                                                             |
| Column     | `Decimal @db.Decimal(12, 2)` (10 digits before the dot, 2 after). Write the text; read `amount.toFixed()`, because `toString()` can give an exponent                                                                                                            |
| Shown text | `formatMoney(amount, currency, locale)`, `formatPercent`, `formatDecimal`; they throw on `""`, so the page decides what an empty value looks like                                                                                                               |
| Compare    | `compareDecimals(left, right)`, never `<` on the texts                                                                                                                                                                                                          |
| Calculate  | `addDecimals`, `subtractDecimals`, `multiplyDecimals`, `divideDecimals(a, b, digits)`, `percentOf(amount, percent)`, `roundDecimal(value, digits)` on texts, never `Number`. Only rounding and division round, half away from zero: round each line, then add   |

The helpers without a path come from `@/shared/lib/numbers`.

## A document number

A number such as `REQ/12/01/2027` comes from the `numbering` module (`npx gato add numbering`, then a migration). Never `count() + 1` or `max + 1`: two saves at once get the same number. Why it works this way: ADR-116.

1. **Requires:** `requires: ["numbering"]` in `module.ts` and in the manifest.
2. **Model:** a text field and `@@unique([organizationId, number])` with its default name. Without the constraint the definition does not compile; with a `map:` of your own the person does not see "already taken".
3. **Definition**, one key per model and field, in `src/features/<x>/<x>-numbers.ts`:

   ```ts
   import { defineNumbering } from "@/features/numbering/define-numbering";

   export const requestNumbers = defineNumbering({
     key: "requests.request",
     model: "Request",
     field: "number",
     format: "REQ/{n}/{MM}/{YYYY}",
     reset: "monthly",
     manual: "format",
   });
   ```

   Leave out `manual` when nobody may type a number.

4. **Command:** take the number and save the record with the same `tx`; `withUniqueNumber` goes around the transaction:

   ```ts
   const request = await withUniqueNumber(requestNumbers, () =>
     prisma.$transaction(async (tx) => {
       const { number } = await nextNumber(tx, context, requestNumbers);
       return tx.request.create({
         data: { organizationId: context.organizationId, number, title },
         select: { id: true, number: true },
       });
     }),
   );
   ```

   - The counter is locked until the transaction ends: no mail, HTTP or other slow work in it. Keep the default isolation level.
   - The module checks no permission. A typed number goes through `claimNumber` after `can(context, "<x>.set-number")`; `raiseSequence` needs a check too.
   - A document with its own date passes `{ day: "2027-01-20" }`, validated with `z.iso.date()`.
   - After an import, and before a change of `reset` or `yearStartsIn`, call `raiseSequence` once per period.

5. **UI:** `previewNextNumber` reserves nothing, so say that the number can change until the record is saved. Sort the list by `createdAt`, not by the number.
6. **Tests:** two organizations both get number 1; 20 saves at once give 1 to 20; a failed save leaves the counter alone; a typed number without the permission, and one that is taken.

## A record with a status

Statuses with rules (who may approve, from which status, with what reason) and a history come from the `workflows` module (`npx gato add workflows`, then a migration). Why it works this way: ADR-118.

Start with `npx gato new workflow <x> <name>`: it writes steps 1 to 4, the command that changes the status and the texts. Change the statuses and transitions in the definition to yours, with a text for each. The report lists what is left for you:

- the migration and `npm run db:generate`,
- `startWorkflow` in the create command and `deleteStatusHistory` in the delete command (step 5),
- `refuse`, when a person must not decide on their own record,
- `describe` in `workflows.ts`: the label and the link of a record on the page `/waiting`,
- the link to `/waiting` in `nav` of one feature: no module adds it by itself,
- the tests (step 8).

The steps below explain each part, and how to write it by hand.

1. **Requires:** `requires: ["workflows"]` in `module.ts` and in the manifest. Declare a permission for each kind of transition.
2. **Model:** a text field or an enum, `status String @default("draft")`, and `@@index([organizationId, status])`. Ids are `uuid`.
3. **Definition**, in `src/features/<x>/<x>-workflow.ts`:

   ```ts
   import { defineWorkflow } from "@/features/workflows/define-workflow";

   export const requestWorkflow = defineWorkflow({
     key: "requests.request",
     model: "Request",
     field: "status",
     initial: "draft",
     statuses: {
       draft: { labelKey: "status-draft", badge: "secondary" },
       approved: { labelKey: "status-approved", badge: "success" },
     },
     transitions: {
       approve: {
         from: ["draft"],
         to: "approved",
         permission: "requests.approve",
         labelKey: "transition-approve",
         refuse: (request, { userId }) =>
           userId !== null && request.createdById === userId
             ? "requests.own-request"
             : null,
       },
     },
   });
   ```

   - The part of `key` before the dot is the key of your module. A mistake there gives a 404 in `StatusHistory`.
   - `refuse` returns an error code of your module or `null`. It has no side effects: the page calls it too. It sees the current record with the old status and the old `since`. When it needs the date of the last change, name that field `updatedAt`: another `@updatedAt` field shows the time of this change.
   - More options: `reason: "required"` or `"optional"`, `destructive`, `blockedWhenImpersonating`, and `onTransition(tx, change, { organizationId, actorUserId }, input)` for writes that must succeed together with the status.
   - A change made by a person without an account, behind a link: `external: true` with `permission: null`. Only `applyTransition(tx, workflow, externalActor({ organizationId }), input)` inside the scope of that organization may use it, followed by `auditTransition`; the history says "Customer, through a link".
   - Values from the person, such as a payment date: `input: { schema, fields, keep }`. `schema` is a `z.object`, `fields` has a `labelKey` for each of its keys (plus `options` for a `z.enum`, `multiline` for a long text), and the caller sends `values`. `check` and `onTransition` get the cleaned values. A rule with a code of your module as its message shows that text. The menu asks for the fields in a dialog. A schema that the field kinds do not cover (a list, a file) needs `form: "custom"`, with the texts for the history in `labels`, and your own component in the dialog (step 7). Not together with `approvals` or `afterDays`: put `input` on the step before or after. The schema is synchronous: a rule that needs a query belongs in `check`. A rule must not throw.
   - The dialog checks what is required, the lengths, and `min` and `max` of a number. Only the server checks a whole number, `positive()`, a pattern, the limits of a date and your own rules: the person sees a toast, and the dialog keeps the values. So give such a rule a code of your module with a clear text. A schema with `fields` cannot have `default`, `prefault` or `catch`: the dialog would not show that value, so it is a definition error. An untouched checkbox sends `false`.
   - `keep` names the fields to store in the history, which everyone with access to the module reads. A kept value stays there for as long as the record has its history, also after the record itself is corrected. So keep no free text and no personal data, such as an IBAN or an identity number: nothing recognizes those. Save them in your own model in `onTransition`. A name that looks like a secret, also inside a kept object or list, is a definition error.
   - A condition that needs a query: `check: async (tx, { record, input, organizationId, userId }) => code or null`. The page does not call it, so the action stays visible, and "Waiting for me" does not call it either, so a record in the list can still be refused. It only reads. A write in it is undone when `check` refuses and stays when it returns `null`, and for the last approval `check` runs twice, so write in `onTransition`. No HTTP call either: the row is locked, and the transaction ends after 5 seconds.

4. **Event:** `"requests.request-transitioned": statusTransitionEvent` in `events.ts`, from `@/features/workflows/contracts/transition.schemas`. It has no reason and no values, because they can hold personal data.
5. **Commands**, with functions from `@/features/workflows/api`:
   - Create: after the insert, `await startWorkflow(tx, requestWorkflow, context, id)` with the same `tx`. Do the same for an import.
   - Change the status: `input: transitionInputSchema`, no `permission` on the command, and return the result of the engine:

     ```ts
     run: (input, context, emit) =>
       runTransition(requestWorkflow, context, input, (tx, change) =>
         emit("requests.request-transitioned", change, { tx }),
       ),
     ```

   - Change more than the status at once: `applyTransition(tx, …)` in your own transaction, `emit` with this `tx`, and `auditTransition(requestWorkflow, context, change)` after the commit. For many records use one transaction for each record, and never catch a refusal inside it: `refuse` and `check` run after the update, so the new status would be saved without a history row. Catch it around `$transaction`.
   - Delete: in one transaction delete the record first, then call `deleteStatusHistory(tx, requestWorkflow, context, id)`.
   - A seed script (demo data, run with `tsx`): `seedTransition(requestWorkflow, { organizationId, userId }, { recordId, transition, from }, announce)` from `@/features/workflows/seed`, approvals included. It acts as that active member, with the same rules, history and event, and audits with the `SYSTEM` channel. It refuses `TARGET_ENV=production`, a request, a command and a job; never import it in `src/app/`, a `"use server"` or a `"use client"` file.
   - Never write the status with Prisma: it skips the rules and the history.

6. **Job:** `runSystemTransition(requestWorkflow, ctx, input, (tx, change) => emitEvent(ctx, "requests.request-transitioned", change, { tx }))`. The callback must return the result of `emitEvent`. A `runTransition` callback that uses `emitEvent` returns it too: there the types do not check it, and without it normal subscribers do not run. No permission is checked, so the command that enqueues the job checks it. A refusal is a thrown `DomainError`: catch it, because a job can run twice.
7. **UI**, from `@/features/workflows/server` and `@/features/workflows/components/`:
   - On the server, for each row: `statusView(views, row.status)` with `views` from `getStatusViews(requestWorkflow)`, and `availableTransitions(requestWorkflow, context, row)` with the whole record. Pass the results and only the fields that the page shows to the client.
   - `StatusBadge`, `TransitionActions` (`recordLabel` with the number or the name of the record) and `StatusHistory`, which also shows the kept values.
   - A transition with `form: "custom"` needs its component: `<TransitionActions … forms={{ "mark-paid": PaymentFields }} />`. The key is the name of the transition. The component is in a `"use client"` file and gets `TransitionFormProps` (from `components/transition-actions`): `values`, `onChange` and `disabled`. `onChange` replaces all values. It is inside the form of the dialog, so it has no `<form>` of its own, and its buttons have `type="button"`. It shows its own errors. Without the component the page throws in development, and in production the action is missing.
   - When a change can take the row off a list (a status filter), give `rowMayLeave` from `useRowFocus(ids)` to `RowMayLeaveProvider` (`@/shared/hooks/use-row-focus`) around the table, and the focus moves to the next row.
   - Everyone with access to the module can read the history and its reasons. When some records are hidden from some members, check the record first.
8. **Tests:** a person without the permission, `refuse`, `check`, wrong values, two changes at once, a record of another organization, the delete command, and `missingWorkflowMessages(requestWorkflow, messages)` from `@/features/workflows/testing` gives `[]` for every locale.

A new label needs only a new text. A new name of a status needs a migration of the record table and of `from_status` and `to_status` in `status_changes`. To retire a status that records still have, set `retired: true`.

## A record that can be archived

Archive instead of delete is in core, without a module. A model with `organizationId`, a nullable `archivedAt` and `archivedById` is archivable, and every query through `prisma` then hides its archived rows by itself. Why it works this way: ADR-123. What a query can say:

| In `where`                          | Rows     | Meaning                        |
| ----------------------------------- | -------- | ------------------------------ |
| nothing, or `archivedAt: undefined` | active   | the default                    |
| `archivedAt: null`                  | active   | the same, written out          |
| `archivedAt: archivedOnly`          | archived | the "Archived" view            |
| `archivedAt: anyArchiveState`       | both     | one record by its id, a delete |

Both constants come from `@/shared/lib/archive/archive-state`. A mention counts only for its own level: a list in `include`, `select`, `_count` or `some` gets its own filter. `delete`, `deleteMany` and `upsert` must mention `archivedAt`, or they throw `ArchiveFilterError`. A single relation (`invoice.customer`) is never hidden, and raw SQL is not filtered: write `archived_at IS NULL` there.

1. **Model:** `npx gato new model <x> <Name> --archivable`, with `--archive-reason` when people should say why. For a model you already have, add the lines and run a migration:

   ```prisma
   archivedAt    DateTime? @map("archived_at") @db.Timestamptz
   archivedById  String?   @map("archived_by_id") @db.Uuid
   archiveReason String?   @map("archive_reason")
   ```

   Then look for each `delete`, `deleteMany` and `upsert` of the model.

2. **Commands:** `npx gato new command <x> archive-<name> --kind archive`, then `restore-<name>` with `--kind restore`. Declare one permission in `module.ts` and give it to both with `--permission`. `reason: "required"` or `"optional"` in the definition asks for a reason.
3. **Children** are not archived by themselves. Do it in the callback of `runArchive`, in the same transaction and with the same time:

   ```ts
   run: (input, context, emit) =>
     runArchive(
       requestArchive,
       context,
       input,
       async (tx, { recordId, archivedAt }) => {
         await tx.requestItem.updateMany({
           where: {
             organizationId: context.organizationId,
             requestId: recordId,
           },
           data: { archivedAt, archivedById: context.userId },
         });
         await emit("requests.archived", { recordId }, { tx });
       },
     ),
   ```

   In `runRestore` find them with `archivedAt: withinMillisecond(archivedAt)` (`@/shared/lib/commands/record-version`) and set both columns to `null`. A child that somebody archived earlier stays archived.

4. **List:** add `archived: readArchivedFilter(input)` (`@/shared/lib/list/archived-filter`) to the filters and `archivedAt: archived ? archivedOnly : null` to the `where`. With a reason, search in `archiveReason` too when `archived` is true. Show `ArchivedFilter` above the table.
5. **Page of one record:** read it with `anyArchiveState`, or a link from the "Archived" view gives a 404. For an archived record show the date, the reason and `RestoreButton`, and hide the edit form and the status menu.
6. **Buttons:** `ArchiveButton` and `RestoreButton` from `@/shared/components/archive/`. `description` tells the person what else is archived, for example "3 open items". `reason` of the button only draws the field; the server decides.
7. **Adding a child:** read the parent first. The default filter gives `null` for an archived one; the foreign key alone accepts it.
8. **Delete for good**, for example an erasure: `deleteMany` with `archivedAt: anyArchiveState`. A reason stays in the audit log, so an erasure looks there too.
9. **Tests:** two organizations; an archived record is gone from the list, the total and the search; archive twice; an edit of an archived record changes nothing; restore brings back the right children; the delete removes an archived record.

- An archived record keeps its number, email and status. A new record with the same number is refused as taken.
- The reason is not in the event, because it can hold personal data. A restore clears the column, and only the `audit-logs` module keeps the text.
- In an import `runArchive` and `runRestore` throw: see "Import data from another app" in the skill `gato-extend`.
- A list where most rows are archived can get slow. Add a partial index in a migration: `CREATE INDEX … ON "<table>" ("organization_id", "created_at") WHERE "archived_at" IS NULL`.

## Who sees which record

By default every member who can open a module sees all its records of the organization. When people should see only their own, define a scope next to the queries, in `src/features/<x>/services/<name>-scope.ts` (experimental, ADR-125):

```ts
import { defineDataScope } from "@/shared/lib/auth/data-scope";

export const requestScope = defineDataScope({
  model: "Request",
  everyRecord: "requests.view-all",
  own: ({ userId }) => ({ createdById: userId }),
});
```

Declare the permission `requests.view-all` in `module.ts`. A person who has it sees every record, and so do a global administrator and service mode. Everybody else sees what `own` describes, which is any Prisma condition of the model:

| Who sees it                        | `own`                                                       |
| ---------------------------------- | ----------------------------------------------------------- |
| the author                         | `{ createdById: userId }`                                   |
| the author and the assigned person | `{ OR: [{ createdById: userId }, { assigneeId: userId }] }` |
| the team                           | `{ team: { members: { some: { userId } } } }`               |
| a customer, through own requests   | `{ requests: { some: { createdById: userId } } }`           |

Use it in every query of the model:

- **List, search, count, export:** `where: requestScope.where(context, { organizationId, ...filters })`. Never spread the result or put it in an `OR`. Pass search conditions as `filters`: they cannot widen what the person sees.
- **Page of one record, command, status change, archive, restore, status history:** `await requestScope.assertVisible(prisma, context, id)` first, or with the `tx` of the command. It throws `core.record-not-found`. For an archived record pass `{ archivedAt: anyArchiveState }` as the last argument.
- **Job or API key:** there is no person, so `where: { organizationId, ...requestScope.every("nightly report") }`.

`own` must always say something. `undefined`, `{}` and an empty list throw `DataScopeConditionError`, because Prisma drops them and the person would see everything. For a list of ids write `{ teamId: { in: teamIds } }`, not an `OR` built from it. An empty text in `contains`, `startsWith` or `endsWith` and a `mode` alone throw too. Compare with `equals` when you can: `%` and `_` in `contains` match any text.

`src/__tests__/architecture/scoped-models-use-their-scope.test.ts` names the function that forgot the scope. An exception goes to `data-scope.project.json` with a reason: `{ "withoutDataScope": { "src/features/requests/services/export.ts#exportAll": "..." } }`. One call of the scope covers its whole function, so keep one query in a function. The test does not see a query built in a helper of another file, a condition on a relation in `where`, `prisma.customer.findUnique(...).requests()`, a nested write, or raw SQL.

- People who approve a record must see it: put that work in `own`, or give them `everyRecord`.
- The link of an uploaded file checks the organization only. Serve secret files through your own route: `assertVisible`, then `openUpload`.
- Test it: the author, another member, a person with the permission and another organization, for the list and for one record.

## Extending the user

`User` belongs to authentication (better-auth, the `users` feature, the `auth` code, the admin scripts). Don't add columns to it and don't write it from a feature. Own a model instead:

- **User-global facts** (phone, bio, locale preference): `UserProfile { userId @unique }` in `prisma/schema/<x>.prisma`, `onDelete: Cascade` to `User`, read with the session `userId`.
- **Facts about a member in one organization** (department, rate): a model with `organizationId` and `userId`, `@@unique([organizationId, userId])`; the tenant-scope guard applies; clean up on `organizations.member-removed`.
- Add only the back-relation to `User` through `schemaRelations` in the manifest (`{ "model": "User", "field": "profile UserProfile?" }`), then `npx gato generate`. A scalar column on `User` is not a relation: put it in your own model. Every relation to `User` needs `onDelete: Cascade` or `SetNull`; otherwise a refused sign-up cannot be cleaned up.
- **Collect it at sign-up:** declare the field in `signup.ts` and store it in `signup.server.ts`; the handler gets only my module's values, runs after the user and membership exist, and a failure undoes the sign-up (make it idempotent). Side effects of a sign-up (mail, CRM) belong in this `defineSignupHandler` or in a subscriber of `auth.signed-up`, not in a `user.create.after` database hook, which also runs for a sign-up that is refused afterwards. Admin invites skip the form, so `required` means required on self sign-up.
- React to identity changes through events (`auth.signed-up`, `organizations.member-added`, `account.profile-updated`, `users.banned`) and better-auth `after` hooks; change behaviour with command `before` hooks (`users.*`); show your data through slots (`account.sections`, `users.table.columns`). See `gato-extend`.
- **Self-service settings** (a signed-in user changes their own data): a command with `access: "self"` through `defineCommand`, not a hand-written action with `requireUser()`. `run` gets a `SelfContext` (`userId`, `userRole`, `impersonatedBy`; no organization), read without the cookie cache; filter by `context.userId` and never take a user id or `organizationId` from the input. Set `blockedWhenImpersonating` explicitly (`true` for sensitive data). There is no `permission` and no service-mode confirmation: export `(input)` returning `runCommand(command, input, undefined)` and call it from the UI directly. It may emit only user events (`userEvent(...)` with `userId`) about the signed-in user. Model: `src/features/account/services/commands/update-account-name-command.ts` (ADR-101).
- Never call `prisma.user.create|update|upsert|delete*` (also through `tx`) outside `src/features/users/`, `src/features/auth/`, `src/shared/lib/auth/` and the `scripts/admin-*` scripts: `src/__tests__/architecture/only-owners-write-the-user-model.test.ts` fails with the file and line. Reads are fine.

## An endpoint for an API key

An external system calls the app with an organization API key. Such an endpoint is an `apiKeyRoute` under `/api/v1`. Needs the `api-keys` module (`npx gato add api-keys`). A GatoJS module that ships such an endpoint names it in `requires`. Why it works this way: ADR-112.

1. **Scope:** declare it in `module.ts`, with the label in every locale file of the module. A scope that no enabled module declares gives `403` for every key. A key gets its scopes when it is created, so an old key never gets a new scope: create a new key.

   ```ts
   apiScopes: [{ key: "invoices:read", labelKey: "scopes.invoicesRead" }],
   ```

2. **Service:** put the data access in `src/features/<x>/services/<x>-api.ts`, not in `services/queries/`, where a test asks for a session guard. A key has no user and no session: never call `getOrgContext()`, `requireModuleAccess()`, `can()` or `runCommand` there. Filter by the organization of the key:

   ```ts
   import type { ApiKeyContext } from "@/features/api-keys/services/authenticate-api-key";
   import { prisma } from "@/shared/lib/prisma";

   export async function readInvoiceForApiKey(
     { organizationId }: ApiKeyContext,
     id: string,
   ) {
     return prisma.invoice.findFirst({
       where: { id, organizationId },
       select: { id: true, number: true },
     });
   }
   ```

3. **Route:** `src/app/api/v1/<x>/[id]/route.ts`. Add `src/app/api/v1/<x>/**` to `files` and `api-keys` to `requires` of the module: a project feature under `projectModules` in `.gato/state.json`, which an agent may edit by itself, a GatoJS module in its manifest.

   ```ts
   import { apiKeyRoute } from "@/features/api-keys/services/api-key-route";
   import { readInvoiceForApiKey } from "@/features/invoices/services/invoices-api";
   import { idSchema } from "@/shared/lib/ids";

   export const runtime = "nodejs";
   export const dynamic = "force-dynamic";

   export const GET = apiKeyRoute<{ id: string }>(
     {
       module: "invoices",
       scope: "invoices:read",
       operation: "invoices.read",
     },
     async ({ context, params }) => {
       const id = idSchema.safeParse(params.id);
       const invoice = id.success
         ? await readInvoiceForApiKey(context, id.data)
         : null;
       return invoice === null
         ? Response.json({ error: "not_found" }, { status: 404 })
         : Response.json(invoice);
     },
   );
   ```

   - `module` is the key of the module that owns the route, as a literal. `operation` is a string literal like `invoices.read`: it goes to the call log, so it must never hold a value from the request. No spread after them.
   - The handler gets `{ request, context, params, correlationId }`. A route without a dynamic segment needs no type argument.
   - An expensive endpoint gets its own limit next to the 300 calls a minute of the key: `limits: [{ name: "export", max: 5 }]` means 5 a minute. The name is counted per key and module, so two routes of one module with the same name share it.

What `apiKeyRoute` does, so the handler does not: it checks both modules, the key, the scope and the limits, runs the handler in `runInRequestOrganization`, sets `Cache-Control: no-store`, `x-correlation-id` and the quota headers, and writes one row to the call log. Never call `authenticateApiKey` or `checkApiKey` in a route: such calls are not logged. An architecture test (`src/__tests__/architecture/api-routes-use-the-wrapper.test.ts`) reports that, and a method under `/api/v1` without the wrapper. A deliberately public one goes with a reason into `api-routes.project.json`: `{ "withoutApiKeyRoute": { "<path>#<METHOD>": "<reason>" } }`.

What the handler must do:

- **Return its own error answers.** Anything it throws becomes `500` with `{ "error": "internal" }`, also `notFound()` and `redirect()`.
- **Validate the input** with a Zod schema from `contracts/`: the path `params`, the query string (`new URL(request.url).searchParams`) and the body. `request.json()` throws on a broken body, so read it like this, and answer `422` (or `400`) for wrong input:

  ```ts
  const body = createInvoiceSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!body.success) {
    return Response.json({ error: "invalid_input" }, { status: 422 });
  }
  ```

- **Record a write itself.** Do the write in the service, with `organizationId` in `data` or `where`. After it, call `trackAudit({ organizationId, actorUserId: null, channel: "API", credentialId: context.apiKeyId, action, entityType, entityId })` from `@/shared/lib/audit` (list the action in `auditActions` of `module.ts`), and `emitEvent({ organizationId, actorUserId: null }, "<x>.created", payload)` from `@/shared/lib/events` (declared in `src/features/<x>/events.ts`) when other modules react to the change. There is no service-mode confirmation.
- **Wrap each read of a streamed answer** in `runInRequestOrganization(context, () => …)`: the organization scope ends after the first chunk, and an async generator has none at all. The call log records the start of a stream, so one that breaks later is still `ok`.
- **Call an external service** (`defineExternalService`) with a caller made from the key: `service.call({ organizationId: context.organizationId, actorUserId: null, serviceMode: false }, request)`. The `context` of the key is not a caller, because a key has no user. Never invent an `actorUserId`.
- **Log nothing from the request:** no key, header, URL, query string or body. Log `apiKeyId`, `operation` and `correlationId`.

Tests: call the exported method in an `*.integration.test.ts` with a `Request` and `{ params: Promise.resolve({ id }) }`. Cover two organizations (the key of A gets `404` for a row of B), a key without the scope (`403`), no key (`401`) and wrong input. To make a key, create a `prisma.apiKey` row with `hashedKey: hashApiKey(key, apiKeyPepper())`, from `api-key-secret` and `api-key-pepper` in the services of `api-keys`. Call `await flushCallLog()` from `@/shared/lib/call-log` before `resetDatabase()` and before you read `api_call_logs`.

Try it: create a key with the scope on the "API keys" page, then `curl -i -H "Authorization: Bearer $API_KEY" http://localhost:3000/api/v1/<x>/<id>`. The call is under "Activity" of the key a second later. If it is missing and the log says `[CALL LOG] Rows dropped`, the project has no migration for `api_call_logs` yet: `npx prisma migrate dev --name api_call_log`.

## 4. Pitfalls

- An address that a user typed is called only with `safeFetch(url, init, outboundPolicy(gatoConfig, env.TARGET_ENV))` from `@/shared/lib/outbound`, in a job, never with `fetch`: it refuses internal addresses, checks DNS on every call, follows no redirects and has time and size limits. Check the address with `checkOutboundUrl` when you save it. `safeFetch` sends only `POST`.
- Prisma reports a missing back-relation and suggests `prisma format` or a manual edit. Do neither: add `schemaRelations` and run `npx gato generate`.
- No `npm run db:generate` after a migration: TypeScript doesn't know the model (`Property '<x>' does not exist on type 'PrismaClient'`).
- A cross-organization read, and raw SQL, only through `withoutTenantScope(reason, fn)` with a reason. Usually this means a missing filter, not a need for an exception. A page needs the exit even when it works without one: another component may set the organization scope first. A subscriber that looks up all organizations of a user needs it too.
- "is outside the organization of this request": the query names another organization, or a list in `include` or `select` has no filter of its own. Add `where: { organizationId }` to the list. A to-one relation such as `include: { customer: true }` needs none.
- The same error also stops these forms (`"warn"` only logs them):

  | Refused                                                                                                         | Write instead                                                                                                                |
  | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
  | `customer: { disconnect: true }` in an invoice update                                                           | `customerId: null`                                                                                                           |
  | `customer: { connect: { id } }`                                                                                 | `customer: { connect: { id, organizationId } }`                                                                              |
  | `invoiceLine.findUnique({ where: { id }, include: { invoice: true } })`, a child table without `organizationId` | start from the parent: `invoice.findFirst({ where: { organizationId, lines: { some: { id } } }, include: { lines: true } })` |
  | `organization.findUnique({ where: { slug } })`                                                                  | `where: { id: organizationId }`                                                                                              |

- A route handler or a hand-written action (also one inside a page) does all its work in one wrapper; `runCommand`, `apiKeyRoute` and pages need none:

  ```ts
  const context = await checkPermission("<x>.view");
  if (context === null) {
    return failure("<x>.forbidden");
  }
  return runInRequestOrganization(context, async () => ({
    success: true,
    data: await listItems(context),
  }));
  ```

  A route handler answers 403 instead of `failure`. `requirePermission` calls `notFound()`: use it in pages only.

  `src/__tests__/architecture/organization-entrypoints-set-the-scope.test.ts` reports an entry point without it. It does not see a query on a branch outside the wrapper. An entry point that needs no scope goes with a reason into tenant-guard.project.json: `{ "entrypoints": { "<path>#<export>": "<reason>" }, "rawSql": { "<path>": "<reason>" } }`.

- A test that checks only `success: true` can hide a refused query, because the error of a subscriber is only logged. Assert the row.
- An API route (`src/app/**/route.ts`) or a `"use server"` file in `src/app/` outside the `files` patterns of every module (except `core`), including a project's own route, has no module: `src/__tests__/architecture/module-entry-points-check-enabled.test.ts` reports each of its methods (`<path>#GET`), because the guard has no key. Fix: add the route directory to the entry's `files` (for example `src/app/api/<x>/**`) and start every method with `if (!isModuleEnabled("<x>"))` returning 404, or with `await requireModuleAccess("<x>")`; `apiKeyRoute({ module: "<x>", … })` counts as the check. Don't change the `ALLOWED` map in the core test.
- `src/__tests__/server-entrypoints-guard.test.ts` is syntactic: it doesn't see the context or Prisma in a service from another file. Call the guard and the assert in the action itself.
- Core tests compare the registry with core modules only (`src/test/core-modules.ts`), so a new feature doesn't require changing core tests. If a core test fails, look for the bug in the feature.
- A project template under src/app/emails/ is not required any more (the directory is gone): keep templates in `src/features/<x>/emails/`.
