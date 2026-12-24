# Apps with an existing backend and large files: plan

Spec: [`2026-12-24-apps-with-an-existing-backend.md`](../specs/2026-12-24-apps-with-an-existing-backend.md). Base: `origin/main` at `e5185fa8`. Task mode: strict.
Status: **draft, waits for the owner's answers to the spec's open questions.**

Integration branch: `feat/apps-with-a-backend`, created from `origin/main` before the first task. One pull request to `main` at the end of each wave.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist. Mutation testing runs once per wave on the changed files.
4. Gates: `npm run verify`, `npm run test:integration`, `gato-code-review`. T1, T2, T3, T4 and T7 also get `gato-security-review`.

## Waves

| Wave | Tasks      | Result                                                            |
| ---- | ---------- | ----------------------------------------------------------------- |
| 0    | T0         | The two risky decisions are measured                              |
| 1    | T1, T2, T3 | Large files work: browser to storage, storage to service and back |
| 2    | T4, T5, T6 | Long work in a service, with progress on the page                 |
| 3    | T7, T8     | Accounts move; one command starts everything                      |
| 4    | T9, T10    | Public guides and a proof in a created project                    |

T2 needs T1. T5 needs T2 and T4. T3, T4, T6, T7 and T8 are independent of each other. T9 and T10 need the rest.

## Messages

| Key                | pl                 | en              |
| ------------------ | ------------------ | --------------- |
| `uploads.progress` | Wysłano {percent}% | {percent}% sent |
| `uploads.cancel`   | Przerwij wysyłanie | Cancel upload   |

## T0. Measure before we build

**Branch:** none, a throwaway spike · Depends on: none · Status: todo

Questions, each answered with a number in the spec:

1. Does one streamed response of 15 minutes survive between two containers and on Railway's private network, with an empty line every 15 seconds?
2. How much memory does the app use while it streams a 50 MB upload to MinIO? Goal: less than 30 MB above idle.
3. Does a signed write link work on MinIO, Cloudflare R2 and Railway's storage with a fixed `Content-Type`?

If (1) fails, D5 changes to alternative (b) before T4 starts.

## T1. Streams in the storage module

**Branch:** `feat/storage-streams` · Depends on: none · Status: todo

Seams:

- `src/features/storage/contracts/storage.types.ts`: `ObjectStorage` gets `putStream(key, body: ReadableStream<Uint8Array>, options: { contentType: string; contentLength: number })` and `getStream(key): Promise<StoredObjectStream | null>`.
- `src/features/storage/api.ts`: `putObjectStream(scope, key, body, options)`, `openObject(scope, key)`, `objectSize(scope, key)`.
- `src/features/storage/testing`: the in-memory storage supports the same functions.

### Behaviors

1. `putObjectStream` of 3 chunks with 6 bytes in total and `contentLength: 6` -> `openObject` returns the same 6 bytes, for `local` and `s3`.
2. The stream delivers 7 bytes with `contentLength: 6` -> `StorageLengthError`, and `openObject` returns `null`.
3. The stream fails after the first chunk -> the same error is thrown, no object and no temporary file is left.
4. A key of another organization -> `StorageScopeError`, for each of the three functions.
5. A missing object -> `openObject` returns `null`, `objectSize` returns `null`.

### Mutations to kill

- Removing the scope check from one function -> 4.
- Writing straight to the final path instead of a temporary file and a rename -> 3.
- Accepting a longer stream -> 2.

## T2. Links for a service

**Branch:** `feat/storage-service-links` · Depends on: T1 · Status: todo

Seams:

- `src/features/storage/api.ts`: `createReadLink(scope, key, { expiresInSeconds? })`, `createWriteLink(scope, key, { contentType, maxBytes, expiresInSeconds? })`, both `Promise<{ method: "GET" | "PUT"; url: string; headers: Record<string, string>; expiresAt: string }>`.
- `src/app/api/storage/links/[token]/route.ts`: `GET` and `PUT`, only for the `local` provider.
- Dependency: `@aws-sdk/s3-request-presigner`, in the version of `@aws-sdk/client-s3`.
- The logger's list of sensitive keys gets the query parameters of a signed link.

### Behaviors

1. No `expiresInSeconds` -> the link expires after 900 seconds. `21600` is accepted. `21601` and `0` -> `StorageLinkError`.
2. A key of another organization -> `StorageScopeError`, and no link.
3. `local`: `GET` with a valid token -> `200` and the bytes. One second after the expiry -> `404`.
4. `local`: a read token used with `PUT`, and a write token used with `GET` -> `404`.
5. `local`: one changed character in the token -> `404`. The same answer for a token signed with another secret.
6. `local`: `PUT` with `maxBytes: 5` and 6 bytes -> `413`, and no object is left. Without `Content-Length` -> `411`.
7. `local`: a second `PUT` to the same key -> `409`, and the first object stays.
8. `STORAGE_PROVIDER=s3` -> the route answers `404` for every token.
9. `s3`: the link has the bucket and the key, and a `PUT` with another `Content-Type` -> `403` from MinIO.
10. A log line with a link as an attribute -> the signature is not in the output.

### Mutations to kill

- Skipping the direction, the expiry, the size or the provider check -> 4, 3, 6, 8.
- Comparing signatures without a constant-time function -> an architecture test looks for `timingSafeEqual`.

## T3. Large files and text formats in uploads

**Branch:** `feat/uploads-large-files` · Depends on: T1 · Status: todo

Seams:

- `ModuleUploadPurpose` gets `textFormats?: readonly { mimeType: string; extension: string; startsWith?: string }[]`.
- `src/app/api/uploads/raw/route.ts`: `POST` with the file as the body, `purpose` and `fileName` in the query. The multipart route stays.
- `src/features/uploads/components/file-upload.tsx`: progress and cancel.
- `GET /api/uploads/[id]` streams the file.

### Behaviors

1. A purpose with `{ mimeType: "text/calendar", extension: "ics", startsWith: "BEGIN:VCALENDAR" }` and a file that starts with these characters -> `201` and `mimeType: "text/calendar"`.
2. The same purpose and a file that starts with `<html>` -> `415 unsupported_type`, also when it is named `plan.ics`.
3. The right first characters and a zero byte within the first 4096 bytes -> `415 unsupported_type`.
4. `maxBytes: 10` and a body of 11 bytes -> `413 too_large`; no row, no object.
5. A purpose with `textFormats` for `text/html` or `image/svg+xml` -> the app does not start: `Upload purpose <key> declares forbidden type <type>`.
6. The user leaves the page in the middle -> no row and no object.
7. No session -> `401`. A user of another organization who reads the file -> `404`.
8. A purpose with `resizeImage` on the raw route -> `400 invalid_input`: resizing needs the whole image.
9. The component shows `50% sent` after half of the bytes. "Cancel upload" stops the request, and the component is ready for another file.
10. The service mode confirmation is needed as on the multipart route.

### Mutations to kill

- Checking only the extension -> 2.
- Writing the row before the object is complete -> 6.
- Removing the organization filter from the read -> 7.

## T4. Calls that stream progress

**Branch:** `feat/external-services-stream` · Depends on: T0 · Status: todo

Seams:

- `ExternalService.stream(ctx: OrganizationJobContext, request, { event: schema, onEvent, idleTimeoutMs? })`; the request type is the one of a write with an `idempotencyKey: string`.
- `src/shared/lib/outbound/transport.ts`: `openOutbound`, which gives the response as chunks. `sendOutbound` uses it and behaves as before.
- `src/shared/lib/external-services/testing.ts`: the fake can answer with a list of lines.

### Behaviors

1. Lines `{"event":{"step":1}}`, `{"event":{"step":2}}`, `{"result":{"ok":true}}` -> `onEvent` gets `{step:1}` and `{step:2}` in this order, and the call returns `{ok:true}`.
2. A line split into two chunks in the middle of a two-byte character -> the same result.
3. The connection closes without a result -> `core.external-unavailable`; a job may try again.
4. `{"error":{"code":"input-too-large"}}` with `errors: {"input-too-large": "reports.input-too-large"}` -> `reports.input-too-large`; a job does not try again.
5. No byte for 60 seconds -> `core.external-timeout`. An empty line every 15 seconds for 2 minutes -> no error.
6. A second result, or a line after the result -> `core.external-bad-response`.
7. An event that does not fit the schema -> it is skipped and logged once; the work goes on.
8. A line over 64 KB -> `core.external-bad-response`.
9. `ctx.signal` is aborted -> the connection closes within 1 second.
10. Status `409` before the first line -> `core.external-conflict`, as in a normal call.
11. A context of a request instead of a job -> a type error, and `ServiceRequestError` at run time.
12. `onEvent` throws -> the call goes on, and the error is logged once.
13. Every existing test of `sendOutbound` and `call` passes unchanged.

### Mutations to kill

- Repeating the request in the client -> 3, with one recorded request.
- Restarting the total time limit with every line -> a test with `timeoutMs: 1000` and a line every 300 ms ends with `core.external-timeout`.

## T5. The Python side, tested

**Branch:** `feat/service-example` · Depends on: T2, T4 · Status: todo

Seams:

- `gato/examples/service/`: `gato_auth.py` (moved from the public guide), `gato_stream.py` (`stream_work(call, work)`), `gato_files.py` (`download(link, max_bytes)`, `upload(link, body)`) and a small app.
- A CI job that starts the example and runs the TypeScript client against it.

### Behaviors

1. A signed call from the TypeScript client -> the example answers `200`; with one changed byte in the body -> `401`.
2. Work of 40 seconds without a report -> the client gets the result, because `stream_work` sends an empty line every 15 seconds.
3. An exception in the work -> the last line is `{"error":{"code":"internal"}}`, and the text of the exception is only in the log.
4. The client disconnects -> the work gets a cancel signal within 15 seconds.
5. `download` of a file larger than `max_bytes` -> an error, and no temporary file is left.
6. Logs of the example contain no link: the level of `httpx` is raised to `WARNING`, because it writes every URL at `INFO`.

## T6. State of long work on a page

**Branch:** `feat/polled-state` · Depends on: none · Status: todo

Seams:

- `src/shared/lib/polling/use-polled-state.ts`: `usePolledState<T>({ initial, load, isDone, intervalMs? }): { state: T; failed: boolean; refresh(): void }`.
- `src/features/jobs/components/use-overview-polling.ts` uses it.

### Behaviors

1. `isDone(initial)` is true -> `load` is never called.
2. `intervalMs: 2000`, done at the third answer -> 3 calls, then none.
3. The tab is hidden -> no call. Visible again -> one call at once.
4. One failed `load` -> the old state stays, and the next try comes after 4 seconds. After 5 failures in a row -> `failed: true` and no more calls.
5. `refresh()` while an older answer is on its way -> the older answer is ignored.
6. The component goes away -> no call and no state change.

## T7. Import of existing accounts

**Branch:** `feat/accounts-import` · Depends on: none · Status: todo

Seams:

- `scripts/accounts-import.ts`, `npm run accounts:import -- --file <path> [--apply] [--map <path>]`; it is shipped to projects.
- Input: `{ organizations: [{ id, name, slug, createdAt? }], users: [{ id, name, email, emailVerified, passwordHash?, createdAt? }], members: [{ userId, organizationId, role }] }`.

### Behaviors

1. One organization, two users and two members, with `--apply` -> `Created: 1 organization, 2 users, 2 members`. A user signs in with the old password.
2. Without `--apply` -> the same summary starting with `Would create`, and no row is written.
3. The same file again -> `Created: 0 organizations, 0 users, 0 members`, and the same map.
4. `Anna@Example.com` when `anna@example.com` already exists and did not come from this import -> exit code 1, and no row is written.
5. The role `editor` -> `Unknown role "editor" of member …; use owner, admin, member or a role from src/gato.config.ts`.
6. A user object with `role: "admin"` -> it is refused: `accounts:import creates regular users only`.
7. `passwordHash: "$2b$10$…"` -> `The password of user … cannot be moved; leave passwordHash out and ask the user for a reset`.
8. An organization without an owner -> it is refused by name.
9. A failure in the middle -> no row is left.
10. The output contains no hash. The map file has mode `0600`; a path inside the repository that git does not ignore is refused.
11. `emailVerified: false` stays `false`.

### Mutations to kill

- Accepting a global role -> 6. Writing outside one transaction -> 9. Comparing emails with their letter case -> 4.

## T8. `dev:local` starts the service

**Branch:** `feat/dev-processes` · Depends on: none · Status: todo

Seams:

- `src/gato.config.ts`: `dev: { processes: [{ name, command, args, cwd, portEnv, urlEnv }] }`.
- `scripts/lib/dev-local/run.ts`.

### Behaviors

1. One process with `portEnv: "PORT"` and `urlEnv: "REPORTS_SERVICE_URL"` -> it starts with a free port in `PORT`, and the app and the worker get `REPORTS_SERVICE_URL=http://localhost:<that port>`.
2. The process ends with code 3 -> everything stops, and the exit code is 3.
3. Ctrl+C -> no process is left, also children of the service.
4. The command does not exist -> `Cannot start "reports": uv not found`.
5. `name: "app"` -> it is refused, because the name is taken.
6. `next build` and the production image do not read `dev`.

## T9. Documentation

**Branch:** `docs/apps-with-a-backend`, and a pull request to the documentation repository · Depends on: T1–T8 · Status: todo

- ADR: files go to a service as short-lived links, and long work is one streamed call.
- Guide "Large files and long work in your own backend": upload, job, stream, write link, progress on the page, a newer request, deletion of files with the record, failure cases.
- Guide "Move an existing application to GatoJS": what to move first, accounts, ids, own data, files, running both versions, the day of the change, going back.
- The existing guide "External backend" takes its Python code from T5.
- `gato-code-review` and `gato-security-review` get the rules from D1 and D5.

## T10. Proof in a created project

**Branch:** none · Depends on: T1–T9 · Status: todo

A project made with `create-gato-app` and the example service, following only the public guides:

1. A user sends a 50 MB file and sees the progress.
2. The work takes 5 minutes. The user closes the tab, comes back and sees the current state.
3. The service is restarted in the middle -> the job runs again and ends well.
4. A second request replaces the first -> only the second result is shown.
5. A user of another organization opens the record and its files -> `404`.
6. The record is deleted -> no file of it is left.

Everything that was unclear or missing goes back to T9.

## Versions

Bumped once per wave, in its pull request: `core` minor (T4, T6, T7, T8), `storage` minor (T1, T2), `uploads` minor (T3), `jobs` patch (T6). `src/app/api/storage/links/[token]/route.ts` and `scripts/lib/accounts-import/` are proposed for the critical list in `mutation-gate.json`; a human adds them.
