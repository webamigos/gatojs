# Release note: large files, text formats and storage links

For existing projects that update `storage` and `uploads`. No migration and no new variable.

## Check before the update

- **`mimeTypes` of upload purposes are stricter.** `npm run verify` and every upload fail when a purpose lists `text/css`, `text/xsl`, a JavaScript type, or a type that ends in `/xml` or `+xml`. Upper case and parameters (`text/css; charset=utf-8`) do not help. HTML and SVG were refused before. The error is `Upload purpose <key> declares forbidden type <type>`. Remove the type from the purpose.
- **`ObjectStorage` has new methods:** `putStream`, `getStream`, `readLink`, `writeLink` and `deleteStaleWrites`. Your own implementation, also a fake in tests, must add them. A provider without temporary files returns `0` from `deleteStaleWrites`. Tests that use `useInMemoryStorage` from `@/features/storage/testing` need no change.
- **`<FileUpload>` sends to `POST /api/uploads/raw`**, with the file as the body. If your reverse proxy, firewall or tests name `/api/uploads`, add the new path with the same size limit. The old route with a form stays. The new one needs `Content-Length`.

## Added

- **Large uploads are streamed** to the storage and no longer held in memory. A file of a purpose with `resizeImage` is still read whole. `<FileUpload>` shows the progress and has a "Cancel upload" button.
- **`textFormats` of a purpose** accepts text files that have no binary signature, such as CSV or calendar files: `{ mimeType, extension, startsWith? }`.
- **Streams in `@/features/storage/api`:** `putObjectStream`, `openObject` and `streamToCaller`, which answers a request with a stored object.
- **Links for a service:** `createReadLink` and `createWriteLink`. With the `local` provider they open the route `/api/storage/links/<token>`, and `BETTER_AUTH_SECRET` signs them.

## Changed

- **Access is checked again after a raw upload.** When the session, the organization or service mode changed while the file was sent, the answer is `401` or `403` and the file is deleted. A banned user gets `401`.
- **A refused raw upload is answered at once**, and the rest of the file is read and dropped, so the browser shows the reason.
- **A download stops** when the caller takes no byte for 60 seconds. Files of 1 MiB or less are read whole before the answer.
- **The cleanup job of `uploads`** removes temporary files of unfinished writes after 24 hours and logs how many.
- **`logging` in `src/gato.next.ts`** keeps the rule that hides storage links from the log of `next dev`, unless the project turns that log off.
- **New messages** in the `uploads` namespace: `progress`, `uploaded` (its `{name}` is the name of the file), `cancel`, `error-too-slow`. A project with other languages than `en` and `pl` translates them.
