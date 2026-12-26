# Apps with an existing backend and large files: plan

Spec: [`2026-12-24-apps-with-an-existing-backend.md`](../specs/2026-12-24-apps-with-an-existing-backend.md). Base: `origin/main` at `e5185fa8`. Task mode: strict.
Status: **accepted by the owner on 2026-12-24.** Part of the 1.0 milestone, after MCP and next to business records.

Integration branch: `feat/apps-with-a-backend`, created from `origin/main` before the first task. One pull request to `main` at the end of each wave.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist. Mutation testing runs once per wave on the changed files.
4. Gates: `npm run verify`, `npm run test:integration`, `gato-code-review`. T1, T2, T3 and T4 also get `gato-security-review`.

## Waves

| Wave | Tasks      | Result                                                            |
| ---- | ---------- | ----------------------------------------------------------------- |
| 0    | T0         | The two risky decisions are measured                              |
| 1    | T1, T2, T3 | Large files work: browser to storage, storage to service and back |
| 2    | T4, T5, T6 | Long work in a service, with progress on the page                 |
| 3    | T7, T8     | A service in any language; one command starts everything          |
| 4    | T9, T10    | Public guides and a proof in a created project                    |

T2 needs T1. T5 needs T2 and T4. T7 needs T4 and shares its folder with T5, so it follows T5. T3, T4, T6 and T8 are independent of each other. T9 and T10 need the rest.

## Messages

| Key                      | pl                                                                    | en                                                                    |
| ------------------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `uploads.progress`       | Wysłano {percent}%                                                    | {percent}% sent                                                       |
| `uploads.cancel`         | Przerwij wysyłanie                                                    | Cancel upload                                                         |
| `uploads.error-too-slow` | Połączenie jest zbyt wolne dla tego pliku. Spróbuj z szybszego łącza. | Your connection is too slow for this file. Try again on a faster one. |

## T0. Measure before we build

**Branch:** none, a throwaway spike · Depends on: none · Status: measured on 2026-12-25, numbers in the spec; Railway and R2 are still open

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
6. The stream ends after 5 bytes with `contentLength: 6` -> `StorageLengthError`, no object and no temporary file.
7. The key already holds `old`, and a new stream fails, is too long or is too short -> `openObject` still returns `old`.
8. The seventh byte comes in its own chunk, after the first six -> `StorageLengthError` and no object, also for `s3`. Measured in T0: S3 accepts the object as soon as `Content-Length` bytes have arrived, so the last bytes may leave only after the source has ended.
9. `contentLength: 0` and an empty stream -> an object of 0 bytes. `-1`, `1.5` and `NaN` -> `StorageLengthError` before the first read of the stream.
10. `openObject` returns `{ body: ReadableStream<Uint8Array>, contentType: string | undefined, contentLength: number | undefined }`. `s3` returns the content type that was stored; `local` returns `undefined`, as `getObject` does.
11. A reader cancels the stream of `openObject` in the middle -> the file handle (`local`) or the connection (`s3`) is closed.
12. `listObjects` never returns a temporary file of a write that is still running.
13. A write that is refused or fails for any reason (scope, invalid key, 403, disk) -> the source is cancelled and the caller gets the original error.

Second round, after the code review and the mutation run:

14. The storage answers 200 after the first 3 of 6 bytes, while the source is still open -> `StorageIncompleteWriteError` with the message `Storage confirmed a write before it received the whole object`, the source is cancelled once, and the connection of the upload is closed. "Received" means the source has ended with the declared length.
15. `contentLength: 0` with a source that stays open for 200 ms and then ends -> success, never `StorageIncompleteWriteError`; one that sends a byte after 200 ms -> `StorageLengthError`, and the storage gets no request. So an empty source is read to its end before the write starts.
16. `StreamWriteOptions` gets an optional `signal: AbortSignal`. Aborted before the call -> the write rejects with `signal.reason`, the source is never read and is cancelled once. Aborted after the first chunk, also while the source is silent -> rejects with `signal.reason` within 1 second, the source is cancelled with that reason, no object and no temporary file; an old object stays. A signal aborted after the write has finished changes nothing.
17. 60 streams from `openObject` on `s3` are open and nobody reads them -> `putObject`, `getObject`, `objectSize` and `deleteObject` still answer. Streams have their own client; its `maxSockets` is 500.
18. A chunk that is not a `Uint8Array` (`"abc"`) -> `TypeError` with the message `Stream chunks must be Uint8Array`, the source is cancelled, no object and no temporary file.
19. The first failure wins: the provider rejects with error A, and the source fails with error B while it is being cleaned up -> the caller gets A. The source fails with B first, and the provider then rejects with A -> the caller gets B.
20. `putObject` on `local` replaces the file by a rename: a failed write leaves `old` and no temporary file, and a reader that opened the old object still reads all of `old`.
21. `list` hides only whole temporary names: `d/.gato-write-<uuid>.txt` and `d/report.gato-write-<uuid>` are listed.
22. The temporary file cannot be removed -> the caller gets the original error, and the log gets one entry `[STORAGE] Failed to remove a temporary file` with the path and the error. No temporary file was created (a read-only directory) -> `EACCES` and no log entry.
23. `new StorageLengthError().message` is `Stream does not match its declared content length`.
24. The provider cannot be created (`STORAGE_PROVIDER=nope`) -> `InvalidStorageConfigError`, the source is not read and is cancelled once.
25. An object of 268,435,456 bytes on `s3`, one read and a pause of 1 second -> the storage has sent less than 33,554,432 bytes.
26. `stat` of the opened file fails with `EIO` on `local` -> `getStream` rejects with that error and the handle is closed once.
27. After a write has ended, well or badly, no `abort` listener of it is left on `signal` (`getEventListeners(signal, "abort")` is empty).

Memory, measured on 2026-12-25 with the T0 method (Next.js standalone in `node:22-alpine`, 50 MB files at 100 Mbit/s, three runs, RSS above idle): five writes at once 36–41 MB, five reads at once 45–47 MB. One write needs 24–26 MB, one read 25–30 MB.

### Mutations to kill

- Removing the scope check from one function -> 4.
- Writing straight to the final path instead of a temporary file and a rename -> 3.
- Accepting a longer stream -> 2.
- Sending the last bytes before the end of the source is known -> 8.
- Accepting a shorter stream -> 6.
- Deleting the key after a failed write -> 7.
- Trusting the answer of the storage without checking that the source has ended -> 14.
- Ignoring `signal` in one provider -> 16.
- Using one client for streams and for short calls -> 17.
- Choosing the later error -> 19.

## T2. Links for a service

**Branch:** `feat/storage-service-links` · Depends on: T1 · Status: todo

Seams:

- `src/features/storage/api.ts`: `createReadLink(scope, key, { expiresInSeconds? })`, `createWriteLink(scope, key, { contentType, maxBytes, expiresInSeconds? })`, both `Promise<{ method: "GET" | "PUT"; url: string; headers: Record<string, string>; expiresAt: string }>`.
- `src/app/api/storage/links/[token]/route.ts`: `GET` and `PUT`, only for the `local` provider.
- `src/features/storage/__tests__/public-surface.project.test.ts` now allows exactly this one route under `src/app/api/storage` and no other.
- `ObjectStorage` gets `readLink(key, options)` and `writeLink(key, options)`; the scope check stays in `scoped-storage.ts`, next to the others. The in-memory storage returns a link under `https://storage.invalid/`.
- `services/storage-errors.ts`: `StorageLinkError` (message `Invalid storage link options`) and `StorageObjectExistsError`, both exported from `api.ts`.
- Dependency: `@aws-sdk/s3-request-presigner`, in the version of `@aws-sdk/client-s3`.
- The logger's list of sensitive keys gets the query parameters of a signed link.
- `s3`: `signableHeaders` contains `host`, `content-type` and `if-none-match`; the client signs with `requestChecksumCalculation: "WHEN_REQUIRED"`. `headers` of a write link has `Content-Type` and `If-None-Match: *`.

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
11. `s3`: a second `PUT` with the same write link -> `412` from MinIO, and the first object stays.

Added on 2026-12-25, before the tests:

12. `StreamWriteOptions` gets `ifAbsent?: true`. The key is free -> stored. The key exists -> `StorageObjectExistsError` with the message `An object with this key already exists`, the first object stays, no temporary file, the source is cancelled. For `local`, `s3` and the in-memory storage. Without the option a write replaces the object, as before.
13. `local`: two `PUT`s to one new key at the same time -> exactly one `200` and one `409`, and the object has the whole body of the one with `200`. The same for two `putObjectStream` calls with `ifAbsent`.
14. `local`: `PUT` whose `Content-Type` is not the one of the link -> `403`, and no object. The body is not read.
15. `local`: a successful `PUT` -> `200` with an empty body. A `GET` answers with `Content-Length`, `Content-Type: application/octet-stream`, `Content-Disposition: attachment`, `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`. A `GET` of a missing object -> `404`.
16. Every `404` of the route has the same status, headers and body, whatever the reason: bad token, wrong direction, expired, other provider, missing object, module off.
17. `Content-Length` larger than `maxBytes` -> `413` before the first read of the body. `Content-Length: abc` or `-1` -> `400`.
18. The caller hangs up in the middle of a `PUT` -> no object and no temporary file: the route passes `request.signal` to the write.
19. `maxBytes` of `0`, `-1`, `1.5` or `NaN`, `expiresInSeconds` of `1.5` or `NaN`, and a `contentType` that is not `type/subtype` with optional parameters (`"text"`, `"text/plain\r\nx: y"`) -> `StorageLinkError`, and no link.
20. `expiresAt` is an ISO date in UTC. With the clock at `2026-12-25T12:00:00.000Z` and no option it is `2026-12-25T12:15:00.000Z`. The link works until then and not after.
21. The `local` link is `<APP_URL>/api/storage/links/<token>`. The token is signed with a key derived from `BETTER_AUTH_SECRET` for this purpose only: a signature made with the secret itself, or for an invitation link, is refused.
22. Redaction, in a log message, in an attribute, inside an error message and in a nested object: `X-Amz-Signature`, `X-Amz-Credential` and `X-Amz-Security-Token` in a URL lose their values, and so does the token after `/api/storage/links/`. The rest of the URL stays readable.

Second round, after the implementation:

23. `link` fails with another error than `EEXIST`, such as `EPERM` on a volume without hard links -> the write with `ifAbsent` rejects with that error, and neither an object nor a temporary file is left. Through the route the error is not turned into a `4xx`.
24. The disk fails during a `PUT` (`ENOSPC`) -> the route passes the error on, it does not answer `400`.
25. A token made outside our code, with the key `HMAC-SHA256(BETTER_AUTH_SECRET, "gato:storage-link:v1")` and a payload written by hand, works. The token in the test is a literal, so a later change of the format or of the purpose cannot go unnoticed: links that are already out would stop working.
26. The caller hangs up during a `PUT` -> the route answers `499` with an empty body instead of an error in the log. Case 18 still holds.
27. `next dev` does not print requests to `/api/storage/links/`: `logging.incomingRequests.ignore` of the Next.js configuration matches such a path and does not match `/api/uploads`.

Decided after the tests: the `404` has no headers of its own and an empty body, as in `uploads`. A body that does not match `Content-Length` gets any `4xx` and stores nothing. `s3` refuses a taken key only after the whole body, so there the source is not cancelled early. `409 ConditionalRequestConflict` of AWS is passed on as it is. The dev console and the traces redact links too. `requiresCore` of `storage` rises to the core version that has the redaction.

Rules for the tests of the provider: for a missing signed header a provider answers `403` or `400`, so a test accepts both. Railway and R2 were measured in T0.

### Mutations to kill

- Skipping the direction, the expiry, the size or the provider check -> 4, 3, 6, 8.
- Leaving `content-type` or `if-none-match` out of the signed headers -> 9, 11.
- Checking that the key is free first and writing later (`local`) -> 13.
- Signing with `BETTER_AUTH_SECRET` directly -> 21.
- Comparing signatures without a constant-time function -> an architecture test looks for `timingSafeEqual`.

## T3. Large files and text formats in uploads

**Branch:** `feat/uploads-large-files` · Depends on: T1 · Status: todo

Seams:

- `ModuleUploadPurpose` gets `textFormats?: readonly { mimeType: string; extension: string; startsWith?: string }[]`.
- `src/app/api/uploads/raw/route.ts`: `POST` with the file as the body. `purpose` is in the query. The name is in the header `x-file-name`, percent-encoded, because a query ends up in access logs. The service mode confirmation is JSON in the header `x-service-mode-confirmation`. The multipart route stays.
- `ObjectStorage` gets `deleteStaleWrites(olderThan: Date): Promise<number>`: `local` removes temporary files of writes that never ended, the others return `0`. The orphan job calls it.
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
8. A purpose with `resizeImage` on the raw route gives the same result as the multipart route. The image is read into memory, at most `maxBytes`, because resizing needs all of it. So the component can always use the raw route. (Changed on 2026-12-25; the first version answered `400`, and the component would have needed to know the purpose.)
9. The component shows `50% sent` after half of the bytes. "Cancel upload" stops the request, and the component is ready for another file.
10. The service mode confirmation is needed as on the multipart route.
11. The server answers `408` or closes the connection because the upload took longer than 5 minutes -> the component says that the connection is too slow for this file, and is ready for another one.

Added on 2026-12-25, before the tests:

12. The order of the answers of the raw route: module off `404` -> no or invalid `Content-Length` `411` -> no session `401`, no organization `403` -> no confirmation in service mode `403` -> `Content-Type` other than `application/octet-stream`, or no valid `x-file-name` (1 to 255 characters after decoding) `400 invalid_input` -> unknown purpose `400 unknown_purpose` -> `Content-Length: 0` `400 empty` -> larger than `maxBytes` `413` -> wrong type `415`. Nothing is read from the body before the type check. The `Content-Type` rule makes a browser ask first when another site tries to send a file.
13. The type is recognized from the first 1,048,576 bytes at most. A `.docx` and an `.xlsx` of several megabytes get the same answer on both routes. After the check the storage gets every byte, also the ones already read.
14. A text format matches when the name has its `extension` (`PLAN.ICS` too), the content starts with `startsWith` (after an optional UTF-8 byte order mark), and `file-type` finds nothing or the same type. A PDF named `plan.ics` -> `415`, unless the purpose accepts PDF; then it is stored as `application/pdf`. Without `startsWith` only the extension and the zero byte count. Text formats work on both routes.
15. `text/javascript`, `application/javascript`, `text/css` and the types that are forbidden today -> the app does not start, in `textFormats` and in `mimeTypes`. The message is the one from case 5.
16. The body ends early, or is longer than `Content-Length` -> `400 invalid_input`; no row and no object. The storage fails -> `500 storage_failed`; no row, and the object is deleted, because S3 may have kept it. A failed insert of the row deletes the object, as today.
17. The event, the audit entry, the row and the `201` body are the same as on the multipart route for the same file.
18. `GET /api/uploads/[id]` answers with `Content-Length` and the headers of today, and starts before the whole object is read. The caller hangs up -> the object stream is cancelled. A missing object -> `404`.
19. The component sends the file with `XMLHttpRequest`, shows a progress bar with the role `progressbar` and `aria-valuenow`, rounds down, and disables the file input while it sends. "Cancel upload" leaves no error message. Leaving the page aborts the request.
20. The connection breaks after 295 seconds or later, or the server answers `408` -> `error-too-slow`. It breaks earlier -> `error-generic`.
21. `deleteStaleWrites` with a file `.gato-write-<uuid>` of 25 hours and one of 23 hours, and the limit of 24 hours -> the first is removed, the second and every object stay, the answer is `1`. The orphan job removes the ones older than 24 hours, also when `purgeDeletedOrganizations` is off.
22. Five files of 50 MB at once need less than 60 MB above idle, measured in a container with the method of T0, not in a test.

Decided after the tests:

23. The sender goes away -> `499` with an empty body, as for a storage link.
24. The removal of unfinished writes runs before the purge of deleted organizations, so it also happens when the purge stops at its limit. The 24 hours do not depend on `graceHours`.
25. Forbidden in both lists, without looking at case or parameters: `text/css`, every type whose name contains `javascript`, `ecmascript`, `jscript` or `livescript`, and every type that ends in `+xml` or `/xml`. A browser runs scripts in an XML page too.
26. `x-file-name` with a control character, `%00` included -> `400 invalid_input`. The multipart route refuses such a name as well.
27. No `purpose` in the query -> `400 invalid_input`.
28. `HEAD /api/uploads/[id]` answers with the headers of `GET` and leaves no file and no connection open. Next.js does it: it calls `GET` and cancels the body, so there is no code and no unit test of ours.

Added after the review of the code:

29. The caller of `GET /api/uploads/[id]` leaves before the answer starts, also while the object is being opened -> the object stream is cancelled. A caller who leaves after the last byte changes nothing and causes no unhandled rejection.
30. The raw upload is answered with `502` or `504` after 295 seconds or later, as a proxy in front of the app does -> `error-too-slow`. The same status earlier -> `error-generic`. `408` -> `error-too-slow` at any time.
31. `text/xsl` is forbidden too, in both lists and without looking at case or parameters: a browser reads it as XML.
32. An empty file in the component -> the progress never shows `NaN`, and the answer `400` gives `error-generic`.
33. A temporary file that disappears while `deleteStaleWrites` runs -> no error, and the others are still removed.

### Round 3: after the reviews of the whole wave

Seams:

- `src/features/storage/services/answer-stream.ts`, exported from `@/features/storage/api`: `streamToCaller(stored: StoredObjectStream, signal: AbortSignal): Promise<ReadableStream<Uint8Array>>`. Both `GET /api/uploads/[id]` and the link route answer with it, and so can a route of a project. It replaces `close-when-caller-leaves.ts`.
- `src/features/storage/link-route.ts` exports `answerLinkedRead(token, signal)` and `answerLinkedWrite(token, request)`; `api.ts` no longer does. Only the link route imports it.
- `UploadContent` of the raw route gets a way to read and drop the rest of the body.

Behaviors:

34. `streamToCaller` with a `contentLength` of 1,048,576 bytes or less -> the source is read to its end before the promise resolves, and the result gives the same bytes. The connection to the storage is free although the caller reads slowly.
35. A longer or unknown length -> the result streams. The caller takes no byte for 60 seconds while one is ready -> the source is cancelled and the result ends with an error. A byte taken every 59 seconds for 5 minutes -> no error. A slow storage is not a slow caller: 60 seconds of waiting for the source changes nothing.
36. The signal is aborted before the call, while a small object is read, or later -> the source is cancelled, and nothing is an unhandled rejection. This holds for the link route too.
37. The source fails while a small object is read -> the promise rejects with that error.
38. `s3` uses one client for stream reads and another for stream writes, 500 connections each; the short calls keep their own.
39. After the body of a raw upload is stored, access is checked again. No session or a banned user -> `401`; another active organization, no membership, or a changed service mode -> `403`; in each case the object is deleted, and there is no row, event or audit entry.
40. The raw route refuses after it has read a part of the body (`415`, `invalid_image`, a storage failure) -> the answer does not wait, and the rest of the body is read and dropped, so the browser shows the reason and not a broken connection. A refusal before the first read leaves the body alone. The caller goes away -> reading stops. Checked in Chromium too, with a production build and a 30 MB file of a wrong type: the message about the type shows within 2 seconds after the file is sent.
41. A file name with half of a surrogate pair -> the file is sent, with `U+FFFD` in its place. When sending throws -> `error-generic`, and the component is ready for another file.
42. After "Cancel upload", after an error and after a finished upload the keyboard focus is on the file input. A region with `role="status"` says `File uploaded` or `Plik przesłany` after a finished upload, and is empty while a file is sent.
43. The removal of unfinished writes logs how many it removed, and nothing for `0`. When it fails, the purge of deleted organizations still runs, and then the job fails with the first error.
44. `src/gato.next.ts` returns its own `logging`, also with its own `incomingRequests.ignore` -> requests to `/api/storage/links/` are still ignored, next to the ones of the project. `logging: false` stays `false`, and `incomingRequests: false` stays too.

Decided after the tests: a refusal of the second check has the body of the same refusal of the first one. When the second check itself fails, the object is deleted and the answer is `500`. After an abort `streamToCaller` may resolve or reject. `incomingRequests: true` still ignores the links.

After the check in Chromium and the screenshots:

45. The file input is the shared `Input` (`data-slot="input"`), so it looks like the other fields. While a file is sent its name is visible, and a long name is cut, not wrapped. After a finished upload the region of case 42 is visible and says `File uploaded: plan.pdf` or `Plik przesłany: plan.pdf`.
46. The preview of an image keeps its proportions: 1200x800 shows at 240x160, and in a narrow column it is never wider than the column.
47. Changes case 42: the focus goes to the file input only when it was in the component or nowhere (`document.body`). A person who writes in another field during the upload keeps the focus there.

Documents of this wave: ADR 91 (streams, links and one route), `docs/self-hosting.md` (`BETTER_AUTH_SECRET` signs storage links too), the storage part of the `gato-extend` or `gato-new-module` skill (`s3` does not enforce `maxBytes`; a job checks the size with `objectSize`, and a deleted object can be written again until `expiresAt`), and a release note for existing projects: stricter `mimeTypes`, the new methods of `ObjectStorage`, and `<FileUpload>` posting to `/api/uploads/raw`.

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
14. `openOutbound` stays on `node:http`: an architecture test finds no `fetch` in `transport.ts`.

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

## T7. The protocol page and its test vectors

**Branch:** `feat/service-protocol-vectors`, and a pull request to the documentation repository · Depends on: T4 · Status: todo

Seams:

- `gato/examples/service/protocol-vectors.json`: `[{ name, secret, previousSecret?, now, request: { method, target, headers, body }, expected: "accepted" | "refused", signedText }]`.
- Documentation: `concepts/service-protocol.mdx`, linked from the FastAPI guide.

### Behaviors

1. The TypeScript client, with the clock and the request id of a vector, sends the headers of that vector byte for byte.
2. The Python example gives the `expected` answer for every vector.
3. Vectors exist for: an empty body, non-ASCII text in the body, an encoded slash in the path, a query with a repeated name, an idempotency key and none, a second secret, a system call, a changed body, a changed method, another service name, a timestamp 301 seconds old, an unknown context version.
4. The vectors contain only secrets that staging and production refuse.
5. The page has the signed text of the first vector, and a test compares it with the file.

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
- A short section "Bring your own application" in the same guide: keep the service, move the pages, give users and organizations new ids, keep a map from old ids to new ones, move files under the keys of the organization, and practise on a copy first. No script.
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

Bumped once per wave, in its pull request: `core` minor (T4, T6, T8), `storage` minor (T1, T2), `uploads` minor (T3), `jobs` patch (T6). `src/app/api/storage/links/[token]/route.ts` is proposed for the critical list in `mutation-gate.json`; a human adds it.
