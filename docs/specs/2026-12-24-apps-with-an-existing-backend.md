# Apps with an existing backend and large files: spec

Date: 2026-12-24 · Status: **accepted by the owner on 2026-12-24**

Plan: [`2026-12-24-apps-with-an-existing-backend.md`](../plans/2026-12-24-apps-with-an-existing-backend.md). Base: `origin/main` at `e5185fa8` (GatoJS 0.135.0).
Related: [ADR-111](../adrs/111-modules-call-their-own-backend-through-one-signed-client-with-a-required-caller.md), [storage spec](2026-12-04-storage-module.md), [external services spec](2026-12-22-external-services-client.md), issue #572.

## Brief

A real application is going to move to GatoJS. Its Python service stays. The part that users see, the accounts and the database move to GatoJS. The application is a good test of the promise "keep your backend, get the rest from GatoJS", because it needs more than small JSON calls:

- a user sends a file of up to 50 MB in a text-based format that GatoJS does not know;
- the Python service works on it for several minutes and uses a lot of memory;
- the user sees the progress and may close the tab;
- the result is many drawings and a few JSON files, some of them several MB;
- the application already has users, organizations and stored files.

This spec lists what GatoJS lacks for such an application and decides how to add it. Nothing here is specific to that application.

## Goals

1. A module can give a file to its service, and get files back, without sending the bytes through JSON.
2. A user can send a file of 50 MB, in a format GatoJS does not know, without the app holding the whole file in memory.
3. A job can wait for several minutes of work in a service and learn how far it is.
4. A page can show the state of that work, also after a reload.
5. `npm run dev:local` can start the service together with the app.
6. The public documentation shows the whole path, and we prove it in a project made with `create-gato-app`.
7. A developer can connect a service in any language, not only Python: the request format is described on its own page, with test vectors.

## Non-goals

- Calls from the browser to the service. ADR-111 stays as it is.
- Database access for the service.
- A job queue shared with Python (D6).
- Importing accounts and data of an existing application. The owner decided that this is work of the application that moves (D8).
- Resumable uploads, and files over 5 GB.
- Counting the use and cost of AI models. It stays in the project until a second project needs it.
- Traces and performance measurements from the browser.

## Current state

| Claim                                                                           | Status        | Evidence or correction                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A module can call its own backend with a signature, an organization and retries | verified      | `src/shared/lib/external-services/`, ADR-111                                                                                                                                                                                            |
| The client can send or receive a file                                           | wrong         | Requests and responses are JSON; files and streaming are non-goals of the external services spec. The guide in that spec says "the service gets a reference, not the bytes", but nothing creates a reference that the service can open. |
| A call can take several minutes                                                 | verified      | `timeoutMs` accepts up to 2,147,483,647 ms (`call-limits.ts`).                                                                                                                                                                          |
| The caller learns something before a long call ends                             | wrong         | `sendOutbound` collects the whole body before it returns (`outbound/transport.ts`).                                                                                                                                                     |
| The storage module can sign a link                                              | wrong         | Deferred in the storage spec, section 6.6: the `local` provider has no link to sign, and the S3 endpoint may be internal.                                                                                                               |
| Storage reads and writes hold the whole file in memory                          | verified      | `put` takes and `get` returns a `Uint8Array` (`storage.types.ts`).                                                                                                                                                                      |
| The uploads module accepts any file type that a purpose lists                   | wrong         | The type comes from `file-type`, which knows binary signatures only. A CSV file and a text-based CAD file both return `undefined`, so the answer is `415 unsupported_type`. Checked by running it.                                      |
| An upload shows progress                                                        | wrong         | `file-upload.tsx` uses `fetch`, which cannot report sent bytes.                                                                                                                                                                         |
| Next.js cuts large request bodies in the proxy                                  | not a problem | The matcher in `src/proxy.ts` leaves out `/api`.                                                                                                                                                                                        |
| A job can report progress                                                       | verified      | `ctx.progress(stage)` stores a stage name in Redis. A module has no function that reads it back.                                                                                                                                        |
| Files of a deleted organization are removed                                     | verified      | `dispatch-orphan-cleanup.ts` deletes everything under `orgs/<id>/`, so files of a project module too. The job belongs to `uploads`: a project with only `storage` has no such cleanup.                                                  |
| `dev:local` can start another process                                           | wrong         | `scripts/lib/dev-local/run.ts` starts a fixed list: the app and the jobs worker.                                                                                                                                                        |

## Decisions

### D1. How does a service get a file?

Alternatives: (a) a signed link to one object, valid for a short time; (b) the client sends the bytes; (c) the service gets its own storage credentials.

Recommendation: (a). The service then reads and writes only what this one call is about, and needs no credentials. (b) sends every file through the app twice. (c) gives the service the files of all organizations.

Rules:

- `storage` gets `createReadLink(scope, key, options)` and `createWriteLink(scope, key, options)`. Both check the scope as `getObject` does.
- A link is for a server, not for a browser. It is created in a job or a command and goes only into the signed body of a service call.
- It lives 15 minutes by default and 6 hours at most. It cannot be revoked, so the documentation says so.
- A write link names one new key. The job checks the size of the object before it uses it and deletes one that is too large.
- Links never appear in logs, in the dev console, in job payloads or in the audit log.

Decided by: the owner, 2026-12-24

### D2. What about the `local` storage provider?

Alternatives: (a) S3 only; (b) for `local`, a link to a route of the app with a signed token.

Recommendation: (b). `local` is the default, so with (a) the guide would fail on a new project. The token holds the key, the direction, the size limit and the expiry, and is signed with a key derived from `BETTER_AUTH_SECRET`. The route answers `404` when the provider is S3.

Decided by: the owner, 2026-12-24

### D3. How does a large file get from the browser to storage?

Alternatives: (a) a stream through the app; (b) straight to the bucket with a signed link; (c) both, with (a) as the default.

Recommendation: (c), in two steps. (a) works with every provider and host with its own server, needs no public bucket, no CORS and no change in the content security policy, and keeps memory constant. (b) is needed on Vercel, where a request body ends at 4.5 MB (#572), and needs `S3_PUBLIC_ENDPOINT`. We build (a) for 1.0; (b) stays in #572, which can be done by a contributor on top of D1.

Decided by: the owner, 2026-12-24

### D4. How does an upload purpose accept a format that `file-type` does not know?

Alternatives: (a) trust the extension; (b) the purpose describes the format; (c) a custom check function.

Recommendation: (b): `textFormats: [{ mimeType, extension, startsWith }]`. The first bytes must match and the first 4 KB must contain no zero byte. Only text formats need this. `startsWith` is optional, because CSV has no signature. The list of forbidden types (SVG, HTML, XML) stays and is checked first. (a) would let an HTML page in under another name.

Decided by: the owner, 2026-12-24

### D5. How does a job wait for minutes of work and learn the progress?

Alternatives:

|                                  | (a) One long call that streams progress    | (b) Start, then ask from a job           | (c) Start, then the service calls back            |
| -------------------------------- | ------------------------------------------ | ---------------------------------------- | ------------------------------------------------- |
| State in the service             | none                                       | a table or Redis, shared by all replicas | an own queue                                      |
| Service restarts during the work | the connection breaks, the job tries again | the task is lost, somebody must notice   | the same                                          |
| Work in GatoJS                   | read a response line by line               | a chain of delayed jobs                  | a public route, signatures in the other direction |
| Cost                             | the job waits, which uses almost no CPU    | a delay after the work ends              | the most code on both sides                       |

Recommendation: (a). Many Python services keep their progress in memory, which breaks with two replicas. With (a) there is nothing to share.

- `service.stream(ctx, request, { onEvent })` can be called only from an organization job.
- The response is one JSON object per line: `{"event": …}` any number of times, then exactly one `{"result": …}` or `{"error": {"code": …}}`. The status is `200` once the work has started, so a later error is the last line.
- An empty line keeps the connection alive. No line for 60 seconds counts as a lost connection.
- A response that ends without a result is `core.external-unavailable`, so the job may try again.
- The client never repeats the call. The job does, with the same idempotency key.
- `globalConcurrency` on the job protects a service that can do one thing at a time.
- Large results go to a write link (D1). The last line only says that they are ready.

The cost: a deploy of the worker or the service starts the work again. The guide says when this is not acceptable: work that costs money per run, or takes more than 30 minutes. Then (b) is right, and it needs nothing new.

Decided by: the owner, 2026-12-24

### D6. Can a Python worker read the jobs queue directly?

Alternatives: (a) no; (b) a job can name an external consumer, and a Python worker with the `bullmq` package takes it.

Recommendation: (a). (b) works in practice, but the service then reads Redis with every organization's jobs, has no signature, and depends on two implementations of one queue format. The envelope and the retry rules would become a public contract. D5 gives the same result: work that survives a closed tab, one at a time.

Decided by: the owner, 2026-12-24

### D7. Where does the page get the state of the work?

Alternatives: (a) from the module's own row; (b) a core table for long work; (c) from Redis.

Recommendation: (a), with one shared hook. The row belongs to the organization, so the usual guard protects it, and it is there after a reload. The job writes the state and the progress to the row, at most once a second. Core gets `usePolledState(query, { intervalMs, isDone })`: it stops when the work ends, when the tab is hidden and when the component goes away. The guide gives the row (`status`, `progress`, `errorCode`, `attemptKey`) and the rule for a newer request: a job writes its result only when `attemptKey` is still its own. (b) can follow when a second module copies the first.

Decided by: the owner, 2026-12-24

### D8. How do existing accounts move?

Alternatives: (a) an import script in GatoJS, with password hashes; (b) every application moves its own accounts.

Decision: (b). The first application has a few accounts, and a password reset is acceptable. An import that handles hashes and roles safely is a lot of code for that. We look at it again when an application with many users moves.

Decided by: the owner, 2026-12-24

### D9. Where does the Python code for the checks come from?

Alternatives: (a) copy from the guide, as today; (b) a package on PyPI; (c) `gato new service <name>` writes the files into the project.

Recommendation: (a) for now, with one change: the files live in the GatoJS repository and CI runs them against the TypeScript client. Today the guide's code is not tested together with the client. (b) is a second release process for one user. We look at (c) again when a second project needs it.

Decided by: the owner, 2026-12-24

### D10. Can `dev:local` start the service?

Alternatives: (a) no, use a second terminal; (b) `dev.processes` in `src/gato.config.ts`: a name, a command, a folder and the env variable that gets its URL.

Recommendation: (b). "One command starts everything" is a rule of this project, and ports are chosen at start, so a hand-started service would get the wrong one.

Decided by: the owner, 2026-12-24

### D11. What about services in other languages?

The FastAPI guide explains the signature inside its Python code. A developer who writes Go, Java, C# or PHP has to read Python to find the rules.

Alternatives: (a) one page with the protocol, plus test vectors; (b) a full guide for each language; (c) nothing.

Recommendation: (a). The page has the signed text, the headers, the content of `gato-context`, the replay rule, the error format and the stream format, and no code of a framework. The test vectors are a JSON file: a request, a secret, and the expected signature or refusal. Our own client and the Python example are tested with the same file, so the page cannot drift from the code. (b) would mean code that nobody here runs.

Decided by: the owner, 2026-12-24, who asked to extend the documentation where it has gaps

## Measurements (2026-12-25)

Containers on one machine; Next 16.5 standalone on Node 22, FastAPI on uvicorn, MinIO, AWS SDK 3.1194. Not measured: Railway, Cloudflare R2, the jobs worker as the caller.

| Question | Result |
| --- | --- |
| A streamed response of 15 minutes, an empty line every 15 s | Complete after 900 s, all 60 lines, longest gap 15.0 s. **D5 holds.** |
| The same with `fetch` and 5 silent minutes | Fails after 303 s. Our client uses `node:http`, which has no such limit, and has to stay on it. |
| The network is cut without a word | `node:http` notices nothing for at least 870 s. The 60 s idle limit of D5 is required. |
| The service ends the response without a result | Neither client reports an error, so our code has to check it. |
| Memory above idle, 50 MB, `PutObject` with a stream | 39 MB for one upload, 42–43 MB for five. In use: 1–6 MB; the rest waits for garbage collection. |
| The same with `lib-storage` multipart | 50–56 MB for one, 173–183 MB for five |
| The same with `formData()`, today's way | 104–204 MB for one, 557–606 MB for five |
| A write link with a fixed `Content-Type` on MinIO | `403` for another type, but only with `content-type` in `signableHeaders`. Without it the type is not checked. |
| A signed `Content-Length` | An exact size, not a maximum: the check after the upload stays. |
| A signed `If-None-Match: *` | The second write gets `412`, and the first object stays. |

Consequences: T1 writes with `PutObject` and a known length. A write link carries its headers. The service URL on Railway has to be the private one, because its public proxy ends a request after [15 minutes](https://docs.railway.com/networking/public-networking/specs-and-limits). An upload has 5 minutes, a limit of Node itself, so 50 MB needs about 1.4 Mbit/s.

## Open questions

The memory goal of 30 MB above idle is missed by about 10 MB. Proposal: "under 50 MB, and it does not grow with the number of uploads". The alternative is `--max-semi-space-size=1` in the image (11–15 MB), which affects the whole app and has a CPU cost that was not measured.

Answers of the owner, 2026-12-24: the work is part of the 1.0 milestone; work may start again after a deploy; a link may last up to 6 hours; the import of accounts and data belongs to the application that moves.
