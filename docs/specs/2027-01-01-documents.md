# Documents from templates: spec

Date: 2027-01-01 · Status: draft

An organization uploads its own Word template, the app fills it with the data of a record, and keeps the DOCX and the PDF. A module `documents`, and an example app with offers that uses it.

## Goals

1. A person without a developer changes the text and the look of a document: they edit a Word file and upload it.
2. A wrong template is refused at the upload, with the name of the wrong field, and never prints `undefined` in a document.
3. A document that went out stays as it was: a later change of the template or of the record does not change it.
4. A person never waits in a request for a PDF. A failure of the converter does not stop the work, and "try again" repairs it.
5. A feature adds a kind of document with one definition: its fields and a function that reads the values.
6. Only a person who may see the record may download its document.

## Non-goals

- An editor of templates in the browser. Word, LibreOffice and Google Docs are the editor.
- Offers as a module. They are an example app in `gatojs-examples`, because their fields and rules differ in each company.
- Signatures, sending documents by email, a number of a document (the module `numbering` has numbers).
- Texts of one country, such as amounts in words or legal forms. A feature puts them in as ordinary values.
- PDF from HTML. A template in HTML may come later behind the same definition.
- Filling PDF forms, and templates in `.xlsx` or `.pptx`.

## Current state

| Claim                                                                                      | Status   | Evidence or correction                                                                                                 |
| ------------------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------- |
| GatoJS makes no DOCX and no PDF                                                            | verified | no such dependency in `package.json`, no code in `src/`                                                                |
| A stored file can be hidden from the general address of uploads                            | verified | only with #769 (`visibility: "server"`), which waits for a merge; without it every member who knows the id gets a file |
| A job can be enqueued in the transaction of a command, and is tried again                  | verified | `enqueueJob` with `tx`, module `jobs`                                                                                  |
| `defineExternalService` can send a file and receive a file                                 | wrong    | it sends JSON and reads JSON (`src/shared/lib/external-services/service-request.ts`)                                   |
| `gato generate` can collect definitions from a file of a feature                           | verified | `jobs.ts`, `mcp-tools.ts`, `list-exports.ts`                                                                           |
| `docxtemplater` 3.72 and `pizzip` 3.3 may be used in a commercial app                      | verified | licenses MIT, and MIT or GPL-3.0; no paid part is needed for text, conditions and loops                                |
| Gotenberg turns a DOCX into a PDF through LibreOffice, in one container without a database | assumed  | to check in the first task with a real container, also its license and the size of the image                           |
| Filling a template with these two libraries works in a real app                            | verified | done in the first app that needs it: fonts, conditions, loops, fields split by Word                                    |

## Decisions

### D1. What does a feature write?

```ts
export const documentKinds = [
  defineDocumentKind({
    key: "offers.offer",
    label: { en: "Offer" },
    permission: "offers.view",
    fields: {
      number: { label: { en: "Offer number" }, example: "OF/12/2027", isImportant: true },
      customerName: { label: { en: "Customer" }, example: "Northwind Traders" },
      items: { label: { en: "Items" }, fields: { name: { … }, total: { … } } },
    },
    mayRead: (context, recordId) => maySeeOffer(context, recordId),
    load: (tx, context, recordId) => offerValues(tx, context, recordId),
  }),
];
```

- (a) a file `documents.ts` in a feature, collected by `gato generate`;
- (b) a list written by hand in one place of the project.

Recommendation: (a), as for jobs and exports. The type of `load` follows from `fields`, so a missing value is a type error. `mayRead` decides who sees the documents of a record. `load` runs in the job, without a person, and returns `null` when the record is gone.

Decided by:

### D2. How is a template filled?

- (a) `docxtemplater`: `{customerName}`, `{#items}…{/items}`, `{^note}…{/note}`;
- (b) mail merge fields of Word;
- (c) HTML and a browser that prints it.

Recommendation: (a). A person sees the field in the text and can move it. (b) needs hidden dialogs of Word and has no conditions. (c) gives the best control to a developer and none to the person who owns the document.

Decided by:

### D3. What makes the PDF?

- (a) Gotenberg (LibreOffice in a container) next to the app;
- (b) a paid service in the cloud;
- (c) only DOCX.

Recommendation: (a), as an own small seam `defineDocumentConverter`, with Gotenberg as the only one shipped. The documents stay on the server of the company. Without `GOTENBERG_URL` the DOCX is made and the page says that PDF is not set up; the app starts and works. The converter must be reachable only from the private network, and it must not fetch anything from outside.

Fonts: LibreOffice has no Calibri and no Cambria, so it takes Carlito and Caladea, which have the same widths. An own font goes into the image of the converter; the documentation shows how.

DOCX and PDF come together in the first version: no release of the module makes only one of them.

Decided by: the owner, 2027-01-01 (Gotenberg, DOCX and PDF at once)

### D4. When is a document made, and what is kept?

- (a) at each download, from the data of today;
- (b) once, by a job, and kept.

Recommendation: (b). `requestDocument(tx, { kind, recordId, reason })` in the command that issues the record writes a row and enqueues a job in the same transaction. The DOCX and the PDF are two steps: when only the PDF fails, the DOCX can be downloaded already. A new document of the same record gets the next number, and the older one stays.

The job reads the data when it starts. When the record changed in between, the command that changed it has asked for its own document, so the last one is right.

A preview of a draft is filled for one request, as a DOCX, with a mark in the name, and is not kept.

Decided by:

### D5. Templates and versions

A template has a kind, a name and versions; each upload is a new version, and the current one is chosen with one click. A record says which template it uses; without a choice it is the default template of the kind. A document remembers its version, also when the template is archived later.

A check at the upload: a real `.docx`, at most 15 MB packed, 100 MB unpacked and 2000 entries (counted before unpacking), no `DOCTYPE`, every field known. All wrong fields are shown at once, each with the nearest known name: `customerNmae` → "Did you mean customerName?".

"Download a sample" fills the template with the examples from the definition, so a person sees the result before anybody issues a record.

Decided by:

### D6. Who gets a file?

- (a) the general address of uploads;
- (b) an own address of the module, which asks the feature first.

Recommendation: (b). `GET /api/documents/<id>/<format>` checks the permission of the kind and calls its `mayRead(context, recordId)`; every refusal is 404. Each download is in the audit log before the file is sent. The files are stored with `visibility: "server"`.

A feature shows them with `<DocumentList kind="offers.offer" recordId={id} />`: number, day, version of the template, "in preparation", "ready" or "failed" with "try again".

Decided by:

### D7. Which modules does it need?

`uploads` (and through it a storage), `jobs`. Optional: `audit-logs` for downloads, `workflows` as the usual place of "issued". The module imports neither of the optional ones.

Decided by:

### D8. What does the example app show?

`gatojs-examples/offers`: customers, offers with items, a status (`workflows`), a number (`numbering`), two templates written for the example in plain English, DOCX and PDF, an export of the list (`list-export`). Invented companies only. It is also the test of the module: whatever the example has to work around goes back to the module.

Decided by:

### D9. A PDF of a list

After this module, "PDF" becomes the third format of `list-export`: the same converter, one plain layout of a table made by the module, no template. At most 2000 rows, because a longer PDF is of no use and slow.

Decided by:

## Security

- A template comes from a person: it is only read as text and XML, never run; no expression in a field, only a name.
- A value is always text in the document. It cannot add a field, XML or a link.
- The converter gets a file and no address, so it cannot be used to reach the private network.
- The content of a document, the values and the address of the converter never go to the log.

## Steps

The module is released after step 3, with both formats.

| Step | What                                                                                                                                               |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | The definition, reading and checking of a template, filling it; the converter against a real Gotenberg, with its container in `docker-compose.yml` |
| 2    | Tables, pages of templates and versions, the sample as DOCX and PDF                                                                                |
| 3    | The job, the address of a file, the list on the page of a record                                                                                   |
| 4    | PDF as a format of `list-export`, on the same converter                                                                                            |
| 5    | The example app and the documentation, also for self-hosting                                                                                       |

## Open questions

1. [open] Does the module wait until documents work in the first real app? Recommendation: no for steps 1 and 2; step 3 after the job has worked there with a real template.
2. [open] Who may upload templates by default? Recommendation: owner and admin (`documents.manage`), as for exports.
3. [open] How long are documents kept? Recommendation: as long as the record; no automatic removal in the first version.
