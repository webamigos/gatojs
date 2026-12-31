# Files that only the server gives out

Source request: features that keep documents of people and companies (issued documents, results, payslips) need a file that has its own rule of access. Today a file of a purpose with `visibility: "organization"` opens for every member of the organization who has its id, and the person saved as its author can delete it. Task mode: strict. Integration branch: none. One task.

## Decision

A third value of `ModuleUploadPurpose.visibility`: `"server"`. The ordinary entrances of `uploads` behave as if the file did not exist, and only code on the server reaches it with `saveUpload`, `openUpload` and `deleteUpload`. The feature gives the file out through its own route, after its own check.

The value is saved with the file (`UploadVisibility.SERVER`), so a file stays closed also when its purpose changes later or its module is off.

Not chosen: a function `canRead(context, upload)` in the purpose. Manifests are plain data without code, and the route would have to know every module.

## T1. The value `server`

**Branch:** `feat/uploads-server-only` · Depends on: none · Status: in progress

Seams:

- `src/shared/lib/modules/define-module.ts`: `visibility: "public" | "organization" | "server"`.
- `prisma/schema/uploads.prisma`: `enum UploadVisibility { PUBLIC ORGANIZATION SERVER }`. A project makes its migration with `npx prisma migrate dev`, as for every module.
- `src/features/uploads/services/`: `store-upload.ts` (the saved value), `read-upload.ts`, `queries/list-uploads-query.ts`, `commands/{create-upload,upload-commands}.ts`, `upload-purposes.ts` (`maxUploadBytes`).
- `UploadResponse.url` stays a text. For a file of the server the address answers 404; the documentation says so.

Versions: `uploads` 0.18.0, core next minor (the type in `define-module.ts`), `requiresCore` of `uploads` to that core.

### Behaviors

The purpose in the examples: `report-file`, `application/pdf`, 10 MB, `visibility: "server"`.

1. `saveUpload` with `report-file` → saved, `visibility` in the database is `SERVER`. `public` still gives `PUBLIC`, `organization` gives `ORGANIZATION`.
2. `GET /api/uploads/{id}` of that file → 404 for its author, an owner, a superadmin in service mode, another organization and a person without a session. The storage is not opened.
3. `openUpload` in the organization of the file → the file; in another organization → `uploads.not-found`.
4. `POST /api/uploads` and `POST /api/uploads/raw` with the purpose `report-file` → 400 `unknown_purpose`, the same answer as for a purpose that does not exist. No row, no object in the storage, and the raw route does not read the body.
5. `uploads.delete` by the author, and by a person with `uploads.delete-others` → `uploads.not-found`; the row and the object stay, no event, no entry in the change log.
6. `deleteUpload` on the server → deleted, as other files.
7. The list of files, also the MCP tool `uploads.list`, does not show it, for the author and for a person with `uploads.view-all`; paging counts only what it shows.
8. `maxUploadBytes()` with `report-file` at 200 MB and a public purpose at 2 MB → 2 MB: the limit of a request from a browser does not grow. With only purposes of the server → 0.
9. The clean-up of files without a row works for `report-file`: an object without a row is deleted, an object with a row stays.
10. The purpose is gone from the code → `GET` of an old `SERVER` file is still 404.

### Mutations to kill

- `SERVER` treated as `ORGANIZATION` in `read-upload.ts` → 2.
- The filter left out in the list or in the delete command → 5, 7.
- The check of the purpose left out in one of the two routes → 4.

Gates: `npm run verify`, `npm run test:integration` for `uploads`, mutation tests of the changed files, `gato-code-review`, `gato-security-review`.

## Later

`gatojs-docs`: a section "A file with its own rule of access" in the page of `uploads`, with a route that checks the record first.
