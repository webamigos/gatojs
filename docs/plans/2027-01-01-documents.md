# Documents from templates: plan

Spec: [`2027-01-01-documents.md`](../specs/2027-01-01-documents.md), accepted. Base: `main` at `71278e2f5` (0.179.0). Task mode: strict.

Integration branch: `feat/documents`. The spec releases the module after the job works, so T1 to T4 wait there together. Before T5 starts, the job has worked in the first app with a real template (spec, answer 1).

## Checked

| Claim                                                             | Status   | Evidence                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gotenberg turns a DOCX into a PDF without a database              | verified | `gotenberg/gotenberg:9.19.1-libreoffice`, digest `sha256:5aeb4cce…`, `POST /forms/libreoffice/convert`, field `files`: 1.5 s for the first file, under 0.1 s for the next ones, about 100 MB of memory. 380 MB to download, 1.3 GB on disk |
| Its license allows it                                             | verified | MIT                                                                                                                                                                                                                                        |
| Polish letters come out right, also without Calibri               | verified | "Zażółć gęślą jaźń" in Calibri → the same text from `pdftotext`, font Carlito inside the file                                                                                                                                              |
| The converter fetches nothing from outside                        | verified | A linked picture (`r:link`) and a field `INCLUDEPICTURE` with an address on the computer: no request came, also without the block. `OUTBOUND_DENY=all` blocks it for certain and is set anyway                                             |
| `defineExternalService` can send a file and receive a file        | wrong    | JSON in, JSON out. The converter uses `safeFetch` of `src/shared/lib/outbound/` with the host from `GOTENBERG_URL` allowed                                                                                                                 |
| The generator can collect a list from `documents.ts` of a feature | verified | The same way as `hasListExports` in `packages/gato-cli/src/generate/{index,registry}.ts`                                                                                                                                                   |
| A module can bring a container                                    | verified | `compose` and `selfhostCompose` in `gato/modules/jobs.json`                                                                                                                                                                                |
| Filling and checking of a template work in a real app             | verified | Written in the first app with the names of this plan, so T1 takes them over with their tests                                                                                                                                               |

## Process per task

As in `gato-task`, strict: skeleton, tests by `test-writer`, code with locked tests, `test-reviewer` with one pass of mutation tests, gates.

## Messages

Namespace `documents`, in `src/features/documents/i18n/{en,pl}.json`.

| Key                         | pl                                                                       | en                                                                                 |
| --------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `nav`, `title`              | Szablony dokumentów                                                      | Document templates                                                                 |
| `add`                       | Dodaj szablon                                                            | Add a template                                                                     |
| `new-version`               | Wgraj nową wersję                                                        | Upload a new version                                                               |
| `make-current`              | Używaj tej wersji                                                        | Use this version                                                                   |
| `make-default`              | Ustaw jako domyślny                                                      | Make it the default                                                                |
| `fields`                    | Pola szablonu                                                            | Fields of a template                                                               |
| `copy-field`                | Skopiuj pole {name}                                                      | Copy the field {name}                                                              |
| `sample`                    | Pobierz przykład                                                         | Download a sample                                                                  |
| `missing-important`         | W szablonie nie ma pola: {name}                                          | The template does not have the field: {name}                                       |
| `state-waiting`             | W przygotowaniu                                                          | In preparation                                                                     |
| `state-ready`               | Gotowy                                                                   | Ready                                                                              |
| `state-failed`              | Nie udało się                                                            | Failed                                                                             |
| `state-off`                 | PDF nie jest skonfigurowany                                              | PDF is not set up                                                                  |
| `try-again`                 | Spróbuj ponownie                                                         | Try again                                                                          |
| `errors.not-docx`           | To nie jest plik .docx albo plik jest uszkodzony                         | This is not a .docx file, or the file is damaged                                   |
| `errors.too-large`          | Plik jest za duży. Największy rozmiar to 15 MB                           | The file is too large. The limit is 15 MB                                          |
| `errors.unknown-field`      | Nie znamy pola {field}. Czy chodziło o {nearest}?                        | There is no field {field}. Did you mean {nearest}?                                 |
| `errors.broken-field`       | Pole nie jest zamknięte: {place}                                         | A field is not closed: {place}                                                     |
| `errors.outside-address`    | Plik wskazuje na obraz lub szablon w sieci: {address}. Wstaw go do pliku | The file points at a picture or a template online: {address}. Put it into the file |
| `errors.name-taken`         | Szablon o tej nazwie już istnieje                                        | A template with this name already exists                                           |
| `errors.template-not-found` | Nie ma takiego szablonu                                                  | There is no such template                                                          |
| `errors.no-template`        | Ten rodzaj dokumentu nie ma szablonu                                     | This kind of document has no template                                              |
| `errors.record-gone`        | Nie ma już danych do tego dokumentu                                      | The data of this document is gone                                                  |
| `errors.pdf-refused`        | Nie udało się zrobić PDF z tego dokumentu                                | This document could not be turned into a PDF                                       |
| `errors.pdf-unavailable`    | Zamiana na PDF chwilowo nie działa                                       | Making a PDF does not work at the moment                                           |
| `errors.save-failed`        | Nie udało się zapisać                                                    | It was not saved                                                                   |

## Waves

| Wave | Tasks  | Notes                                    |
| ---- | ------ | ---------------------------------------- |
| 1    | T1, T2 | no common files                          |
| 2    | T3     | needs T1                                 |
| 3    | T4     | needs T2, T3                             |
| 4    | T5     | needs T3, and the proof in the first app |
| 5    | T6, T7 | T6 needs T2; T7 the released module      |

## T1. Definition, checking and filling

**Branch:** `feat/documents-fill` · Depends on: none · Status: todo

Seams, in `src/features/documents/`:

- `define-document-kind.ts`: `defineDocumentKind(kind)`, as in D1 of the spec. `DocumentField` is `{ label; example; isImportant?; isOld? }` or `{ label; fields }` for a list. `load` returns values typed from `fields`: a text, `{ formatted: string }`, or a list of them.
- `registry.ts`: `documentKind(key): DocumentKind | null`, `documentKinds()`; refuses two kinds with one key and a key that does not start with the name of its feature.
- `templates/check-template.ts`: `checkTemplate(template: Uint8Array, fields): { ok: true; fields: string[]; missingImportant: string[] } | { ok: false; problems: TemplateProblem[] }`, at most 50 problems.
- `templates/fill-template.ts`: `fillTemplate(template, values): Uint8Array`, the same bytes for the same input.
- `templates/sample-values.ts`: `sampleValues(fields)`; a list gives two rows.
- `packages/gato-cli/src/generate/`: `hasDocumentKinds` → `moduleDocumentKinds` in `src/server-registry.generated.ts`, safe for the worker.
- `gato/modules/documents.json`: requires `jobs`, `uploads`; dependencies `docxtemplater`, `pizzip`.

### Behaviors

Checking:

| Template                                                                                     | Result                                                                    |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `{customerName}`, known                                                                      | `ok`, `fields: ["customerName"]`                                          |
| An important field is not there                                                              | `ok`, its name in `missingImportant`                                      |
| `{customerNmae}`                                                                             | `unknown-field`, `nearest: "customerName"`, and the text of the paragraph |
| `{zzzzzz}`                                                                                   | `unknown-field` without `nearest`                                         |
| A field split by Word into three runs; in a header, a footer, a table, a text box            | found                                                                     |
| `{#items}{name}{/items}`                                                                     | `ok`                                                                      |
| `{name}` outside of `{#items}`                                                               | `unknown-field`                                                           |
| `{customerName}` inside `{#items}`                                                           | `ok`: a row sees the fields of the document                               |
| `{items}` without `#`                                                                        | `broken-field`                                                            |
| `{customerName` · `{#items}` without an end · `{#items}…{/other}` · `{}` · `{@customerName}` | `broken-field` with the text of the paragraph                             |
| A PDF, an `.xlsx`, a damaged zip, no bytes, a part that is not XML, a `<!DOCTYPE`            | `not-docx`                                                                |
| 15 MB + 1 byte; more than 100 MB unpacked; 2001 entries                                      | `too-large`, before anything is unpacked                                  |
| An entry that unpacks to more than it says                                                   | `not-docx`                                                                |
| A linked picture, an attached template (`TargetMode="External"`)                             | `outside-address`                                                         |
| A link for a reader                                                                          | `ok`                                                                      |
| A field called `constructor` or `__proto__`                                                  | `unknown-field`                                                           |

Filling:

1. `{customerName}` with `Northwind & <Sons>` → exactly this text, with the font, size and color of the field.
2. A value with a new line → a line break. `{formatted}` with `**bold**` and a list → bold text and bullets.
3. `{#note}Note: {note}{/note}` with an empty `note` → the whole paragraph is gone.
4. `items` with two rows in a table → two rows; with no rows → the row of the template is gone.
5. A value `{customerName}` or `</w:t>` → plain text in the document.
6. A field without a value → `MissingFieldError` with its name; never `undefined` in the file.
7. Property: for any texts as values the result opens, and each text is in it once.

Generator: `documents.ts` with `documentKinds` → an entry; without the export → a note; without the module → no import.

### Mutations to kill

Checking only `document.xml`; believing the size that the zip gives; `Internal` and `External` swapped; the nearest name without a limit; a list field accepted as a text; values not escaped.

Gates: `npm run verify`, the worker build, `gato-security-review` (a file from a person).

## T2. The converter

**Branch:** `feat/documents-pdf` · Depends on: none · Status: todo

Seams:

- `src/features/documents/converter.ts`: `defineDocumentConverter({ toPdf(docx, { signal }): Promise<Uint8Array> })`, `documentConverter(): DocumentConverter | null`. Errors `PdfRefusedError` (no second try) and `PdfUnavailableError` (the job tries again).
- `src/features/documents/gotenberg.ts`: `POST {GOTENBERG_URL}/forms/libreoffice/convert`, a fixed file name `document.docx`, 60 s, the answer at most 50 MB.
- `env.ts`: `GOTENBERG_URL`, optional, `httpUrl()`. `TARGET_ENV=production` without it starts, and the log says once that there is no PDF.
- `docker/documents.compose.yml`, `docker/documents.selfhost.compose.yml`: the image with its digest, `OUTBOUND_DENY: all`, `API_DISABLE: webhook,download-from`, a health check, a limit of memory. Self-hosting has no published port. Locally it listens only on `127.0.0.1`.
- No way out of the container in `docker-compose.selfhost.yml`: the converter is only in the network `documents-converter` with `internal: true`; `app` and `worker` join it next to their default network. The fragments of a module carry only services today, so this task gives the generator a region for networks. Locally the app runs outside Docker and needs a published port, which an internal network does not give: there `OUTBOUND_DENY: all` and the check of T1 are the two guards, and the guide says so.
- `ci/documents.integration-steps.yml`: the same image for the tests.

### Behaviors

1. No `GOTENBERG_URL` → `documentConverter()` is `null`.
2. Answer 200 with `%PDF-` → the bytes. 200 with something else → `PdfRefusedError`.
3. 400 → `PdfRefusedError`. 429, 503, a closed connection, 60 s without an answer → `PdfUnavailableError`.
4. An answer over 50 MB → `PdfRefusedError`, and reading stops.
5. The signal of the job → the request stops.
6. The log has the status and the time, never the address, the name of a customer or a value.
7. Against the real container: "Zażółć gęślą jaźń" → the same text in the PDF. A linked picture on a test server → no request comes.
8. Self-hosting: from inside the container of the converter a connection to an outside address and to the database fails; the worker still gets a PDF from it. Without the module the compose file has no such network.

### Mutations to kill

400 treated as unavailable; no limit of the answer; no check of `%PDF-`; `internal: true` left out.

Gates: `npm run verify`, `npm run test:integration` with the container, and behavior 8 run once on the self-hosted stack, with its output in the pull request.

## T3. Templates and versions in the database

**Branch:** `feat/documents-templates` · Depends on: T1 · Status: todo

`prisma/schema/documents.prisma`; each table has its own `organizationId` with cascade:

- `DocumentTemplate`: `kind`, `name` (unique in the kind, without regard to case), `language?`, `currentVersionNumber`, `lastVersionNumber` (the next number is taken from it under the lock of the row), archive fields.
- `DocumentTemplateVersion`: `templateId`, `number` (unique in the template), `uploadId`, `fields`, `createdById?`, `createdAt`.
- `DocumentDefault`: unique on `organizationId`, `kind`, `language` (empty text: any language), `templateId`.

Seams, in `services/commands/`, all with `documents.manage` (owner, admin):

- `createTemplateCommand({ kind, name, language?, file })`, `addTemplateVersionCommand({ templateId, file })`, `makeVersionCurrentCommand({ templateId, versionId })`, `makeTemplateDefaultCommand({ templateId })`, `renameTemplateCommand({ id, version, name })`, archive and restore with `runArchive`. Input is a `FormData` where there is a file.
- `services/choose-template.ts`: `chooseTemplate(tx, context, { kind, templateId?, language? })`: the chosen one, else the default of the kind and language, else the default of the kind, else `null`.
- Purpose of uploads `documents-template`, `visibility: "server"`.
- Events `documents.template-created`, `documents.template-version-added`, `documents.template-changed`; the same actions in the audit log.

### Behaviors

1. The first template of a kind → version 1, and it is the default.
2. A file with two wrong fields → both problems; no row and no file are saved.
3. A new version → number 2, current at once. "Use this version" on 1 → current again; number 2 stays.
4. Two uploads at once → numbers 2 and 3.
5. `chooseTemplate` with `language: "de"` and only a default for any language → that one. An archived template that a record has chosen → still that one, because the record says so; an archived one is never the default.
6. Archiving the default → the kind has no default, and the page says so.
7. `Offer` when `offer` exists in the same kind → `documents.name-taken`; in another kind → saved.
8. A kind that the code does not know → `core.invalid-input`.
9. Organization B → its own list only; a template of A by id → `documents.template-not-found`.
10. A member, no session → `core.denied`. Service mode without the confirmation → `core.service-mode-confirmation-required`.
11. The storage fails → nothing is saved, `documents.save-failed`.
12. An organization with templates can be deleted.

### Mutations to kill

The `organizationId` filter; the number of a version counted without a lock; the default left on an archived template; the file saved before the check.

Gates: `npm run verify`, `npm run test:integration`, `gato-code-review`.

## T4. Pages and the sample

**Branch:** `feat/documents-pages` · Depends on: T2, T3 · Status: todo

Seams: `/documents/templates`, `/documents/templates/[id]`, `/documents/fields/[kind]`; `GET /api/documents/templates/[versionId]/{template,sample.docx,sample.pdf}` for `documents.manage`.

### Behaviors

1. No kind in the code → an empty state that says how a developer adds one.
2. A refused file → every problem in a list, the chosen name stays in the form.
3. A missing important field → the template is saved, with a warning on its page.
4. The page of fields → label, example and a button that copies `{customerName}`; an old field has the mark "old"; a list shows its fields with the `{#items}…{/items}` around them.
5. "Download a sample" → the template filled with the examples. Without a converter only the DOCX is offered.
6. The converter does not answer → a message on the page, not an empty file.
7. 320 px, dark, only the keyboard → everything works; the state is not only a color.
8. A version of organization B → 404 on each address.

Gates: `npm run verify`, `gato-ui-screenshots`, an e2e test: upload, a wrong field, a good file, the sample.

## T5. The job, the files and the list on a record

**Branch:** `feat/documents-job` · Depends on: T3, the proof in the first app · Status: todo

`Document`: `kind`, `recordId`, `number` (unique with kind and record), `reason`, `templateVersionId?`, `docxState`, `pdfState` (`waiting`, `ready`, `failed`, `off`), `failureCode?`, `docxUploadId?`, `pdfUploadId?`, `requestedById?`, `language`, `values?` (JSON, until the DOCX is ready), `createdAt`, `finishedAt?`.

Seams, exported from `api.ts`:

- `requestDocument(tx, context, { kind, recordId, reason, templateId?, language? }): Promise<{ id: string; number: number }>`: calls `load`, then saves a row with the values, the language and the version of the template, and a job, all in the transaction of the caller.
- `readDocumentFor({ kind, recordId, documentId, format })`: for a page that checks a person in another way, such as a share link. It works only inside the scope of an organization and checks that the document belongs to this record. It does not call `mayRead`; the caller answers for the access.
- `answerDocumentPreview(context, { kind, templateId?, fileName, values }): Promise<Response>`: the preview of a draft, for a route of the feature that owns the record. It fills the current version of the template in this request and answers a DOCX. It does not touch `Document`, the storage or the jobs, and does not check the access to the record: the route of the feature does.
- `retryDocumentCommand({ id })`: who may read the record and has the permission of the kind.
- `GET /api/documents/[id]/[format]`; `<DocumentList kind recordId />`.
- Job `documents.make`, two steps: DOCX, then PDF. Event `documents.document-ready`.

### Behaviors

1. The command of the caller fails after `requestDocument` → no row, no job.
2. The record changes between the request and the job → the document has the values of the request. Two requests with a change between them, both jobs later → number 1 has the older values, number 2 the newer ones. The template gets a new version in between → the version of the request is used.
3. The converter is down → `docxState: ready`, `pdfState: waiting`, the job tries again; after the last try `failed` with `documents.pdf-unavailable`. "Try again" makes only the PDF.
4. The job runs twice → one DOCX, one PDF.
5. `load` returns `null` → `requestDocument` throws `documents.record-not-found`, the command of the caller fails, no row. No template → a row with `failed`, `documents.no-template`.
   The DOCX is ready → `values` is `null`. A final failure → the values stay for 30 days, then the daily job `documents.forget-values` removes them, and "try again" answers `documents.values-gone`.
6. A new version of the template → an older document stays the same, byte for byte.
7. `mayRead` is false, another organization, no session, an unknown format, a document that is not ready → 404 for each.
8. A download → one audit entry before the first byte. The entry cannot be written → no file. Without `audit-logs` → the file.
9. The name of the file: `OF-12-2027.pdf` from the number and the kind; letters outside ASCII in `filename*`.
10. The list refreshes by itself while something is "In preparation", and stops when everything is finished.
11. `readDocumentFor` with a document of another record → `null`.
12. A preview → a DOCX with the values of now and the file name that the feature gave with the mark of a draft ("Szkic oferty …"); no row, no upload, no job, no audit entry of a download; `Cache-Control: private, no-store`. No template → 404. A template that cannot be filled → 422 with a text.

### Mutations to kill

`mayRead` left out; the audit entry after the file; the PDF made again when only the DOCX was missing; `load` called in the job; `values` left after the DOCX is ready; `recordId` left out in `readDocumentFor`; a preview that saves a row or a file.

Gates: as in T3, `gato-security-review`, screenshots, the worker build.

**Release:** the final pull request of `feat/documents`: module `documents` 0.1.0 (`experimental`), `gato-cli` minor, core patch.

## T6. PDF of a list

**Branch:** `feat/list-export-pdf` · Depends on: the release of T5 · Status: todo

`list-export` offers PDF when `documents` is installed and has a converter. One layout: title, filters, day, a table with the header on each page, the number of the page, landscape from 7 columns. At most 2000 rows: with 2001 the button for PDF is off and says why. Values are text only.

## T7. Documentation

**Branch:** in `gatojs-docs` · Depends on: the release of T5 · Status: todo

The module, a guide "Add a document to your feature", self-hosting of the converter (private network, memory, own fonts), the release notes, the website. The example app comes with `quotes`.

## Versions

`feat/documents`, once, in its last pull request: `documents` 0.1.0, `gato-cli` minor, core patch. T6: `list-export` minor.
