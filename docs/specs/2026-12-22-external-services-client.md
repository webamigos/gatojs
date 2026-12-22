# External services client: spec

Date: 2026-12-22 · Status: accepted by the owner on 2026-12-22; every open question is answered as recommended

Base: `origin/main` at `8a9e059a` (GatoJS 0.127.1). Claims marked **[unmerged]** come from a branch that is not on `main`:

- `feat/webhooks-t3-signing` (`96c2afbb`, the base of this document's branch): `src/shared/lib/signing/`, `src/shared/lib/outbound/retry.ts`.
- `feat/webhooks-t2-outbound` (`3841caa2` plus uncommitted edits): the outbound guard. Only its tests, spec and plan existed when this was written; there was no implementation file.
- `feat/user-events` (`13420fa1`): user-scoped events and the transactional `emit`. It merges before this work.

Related: [ADR-66](../adrs/66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md), [ADR-73](../adrs/73-background-jobs-run-in-a-separate-worker-image-that-loads-modules-through-a-next-free-registry.md), [ADR-74](../adrs/74-jobs-are-enqueued-through-a-transactional-outbox-relayed-by-the-worker.md), [ADR-88](../adrs/88-command-errors-are-codes-translated-on-the-server.md), [ADR-92](../adrs/92-impersonation-needs-a-reason-is-audited-on-the-server-and-blocks-credential-and-access-changes.md), [webhooks spec](2026-12-19-webhooks-module.md).

## Brief

Some modules keep their logic in a separate backend, typically a Python FastAPI service. Each one hand-writes an HTTP client: timeouts, retries, authentication, error handling, test fakes. The security details are the ones that get missed.

GatoJS gets one small core client and a public guide. The recommended path does not change:

```
component -> query or command -> client -> service
```

Sign-in, organizations, permissions, service mode and audit stay in GatoJS. The service trusts GatoJS and nobody else. Its key never reaches the browser.

## Goals

1. A module declares a service once and calls it with a timeout, safe retries, a signature, a validated response and mapped errors.
2. A call cannot be made without saying which organization and which actor it is for, in a request and in a job.
3. The same code runs in the app and in the worker.
4. Tests replace the service without a network and still exercise signing, validation and error mapping.
5. A developer can build the FastAPI side from the public guide, including request verification and the organization filter.

## Non-goals (version 1)

- Direct calls from the browser to the service, and tokens for them (D11).
- Streaming, file upload and download, multipart, gRPC, WebSocket. Requests and responses are JSON.
- Signed callbacks from the service to GatoJS. The service calls back with an API key (D12).
- Clients for third-party APIs with their own authentication (OAuth, vendor SDKs).
- Calls for a user without an organization (`self` commands).
- A circuit breaker, response cache, connection-pool settings, HTTP proxy support, mutual TLS.
- A Python package, a `gato new service` scaffold, a Compose template for the service.
- Service URLs entered by users or stored in the database. Those go through the webhooks guard.

## Current state

| Claim                                                                                             | Status                     | Evidence or correction                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Core has no HTTP client for module backends                                                       | verified                   | No server-side `fetch(` call in `src/`; the hits are browser code in `uploads` and `devtools`.                                                                                                                                             |
| `signWebhook` and `verifyWebhook` implement Standard Webhooks with several secrets **[unmerged]** | verified                   | `src/shared/lib/signing/webhook-signature.ts`: one `v1,<base64>` signature per secret, 300 s default tolerance, constant-time compare.                                                                                                     |
| That signature protects the whole request                                                         | wrong                      | It covers `id.timestamp.body` only. Method, path, query and other headers are unsigned, so an organization id in a header could be changed. See D3.                                                                                        |
| `retryDelayMs` can be reused **[unmerged]**                                                       | verified, with a limit     | `src/shared/lib/outbound/retry.ts`. Its default schedule runs from 5 s to 24 h, for webhooks. It accepts a custom `schedule`, which a call inside a request needs.                                                                         |
| `safeFetch` can be reused as it is **[unmerged]**                                                 | wrong                      | Webhooks plan T2: `POST` only, fixed 5 s and 15 s timeouts, and it returns only the first 1 024 characters of the body. See D5.                                                                                                            |
| `allowPrivateNetworks` is enough for an internal service **[unmerged]**                           | wrong                      | `checkOutboundUrl` still refuses `localhost`, single-label hosts (`http://reports:8000` in Compose), `.internal`, and `http:` outside `local` and `test`.                                                                                  |
| The guard always blocks metadata addresses **[unmerged]**                                         | verified in tests and plan | `169.254.0.0/16`, `fd00:ec2::254`, `100.100.100.200` and `168.63.129.16` stay blocked with `allowPrivateNetworks`.                                                                                                                         |
| `OrgContext` carries user, organization, service mode and impersonator                            | verified                   | `src/shared/lib/auth/org-context.ts`: `userId`, `organizationId`, `serviceMode`, `impersonatedBy`.                                                                                                                                         |
| A job carries its origin                                                                          | verified                   | `src/shared/lib/jobs/envelope.ts`: `organizationId`, `actorUserId`, `serviceMode`. The handler gets them in `ctx`.                                                                                                                         |
| A job knows who impersonated the user                                                             | wrong                      | `JobOrigin` and the envelope have no `impersonatedBy`; ADR-92 lists this as a known limit. Also true on `feat/user-events`.                                                                                                                |
| `ctx.jobId` is the same on every attempt                                                          | verified                   | The BullMQ job id is `keyHash ?? outbox id` (ADR-74). `docs/19b-jobs-module-usage.md` suggests `ctx.jobId` **and** `ctx.attempt` as idempotency keys; a key that includes the attempt does not deduplicate retries. That line needs a fix. |
| A coded error thrown in a job is retried                                                          | wrong                      | `codedError` returns a `DomainError`, and `toProcessorError` in `src/features/jobs/runtime/consumer.ts` turns every `DomainError` into `UnrecoverableError`. See D7.                                                                       |
| An enqueue can join the caller's transaction                                                      | verified                   | `enqueueJob(origin, name, payload, { tx })`, ADR-74. `emit(name, payload, { tx })` does the same for queued subscribers **[unmerged]**.                                                                                                    |
| The tenant guard protects calls to a service                                                      | wrong                      | `src/shared/lib/tenant-scope/` extends Prisma only.                                                                                                                                                                                        |
| A test checks that service mode is confirmed before a call leaves                                 | wrong                      | `src/__tests__/server-entrypoints-guard.test.ts` checks order only against Prisma. `runCommand` confirms before `run`, so `defineCommand` commands are correct by construction.                                                            |
| The logger masks secrets that come from env                                                       | verified, with a limit     | `secretValuesFromEnv` in `src/shared/lib/redaction/redact.ts` masks the **whole** value of a secret-named variable. One secret out of a comma-separated list would not be masked. See D4.                                                  |
| The dev console accepts a new kind of entry from core                                             | verified                   | `src/features/devtools/services/sink.ts` accepts a core kind or a kind prefixed with a module key. Mail records `devtools.mail` and has its own tab (`src/features/devtools/devtools.ts`).                                                 |
| An API key identifies an organization, not a user                                                 | verified                   | `src/features/api-keys/services/authenticate-api-key.ts` returns `{ organizationId, apiKeyId, scopes }`; example route `src/app/api/v1/organization/route.ts`.                                                                             |
| ADR-66 allows a service declared by a module                                                      | verified, wording to amend | The rule is "only endpoints the operator configured", but the list ends with "Nothing else". The jobs amendment already allows "a configured, documented variable".                                                                        |
| A queued subscriber can tell a service that an organization was deleted                           | wrong                      | `src/shared/lib/jobs/registry.ts` refuses a queued subscriber on `organizations.deleted`. `src/features/jobs/subscribers.ts` shows the working pattern: a plain subscriber that enqueues a system job.                                     |

Library facts, read from the publishers on 2026-12-22:

| Fact                                                                                                                                                                                                                                              | Source                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Python `standardwebhooks` 1.4.2 needs Python 3.10 or later. `Webhook.verify(data, headers, json_parse=False)` accepts any text or bytes, tolerates 5 minutes, accepts several signatures in the header and takes one secret per `Webhook` object. | PyPI wheel 1.4.2                   |
| `json_parse` is missing in 1.0.1 and present in 1.1.0.                                                                                                                                                                                            | PyPI wheels                        |
| Standard Webhooks sends several signatures in one header to allow secret rotation without downtime.                                                                                                                                               | Specification, `webhook-signature` |
| `openapi-typescript` 7.13.0 (MIT) generates types with no runtime code from OpenAPI 3.0 and 3.1; its peer dependency is `typescript ^5.x`, which matches this repository.                                                                         | npm registry, project docs         |
| `@hey-api/openapi-ts` 0.99.0 (MIT) has a Zod 4 plugin that generates schemas; it is still below 1.0.                                                                                                                                              | npm registry, project docs         |
| FastAPI serves the schema at `/openapi.json` by default; `openapi_url=None` turns it off.                                                                                                                                                         | FastAPI reference                  |
| ASGI `raw_path` is the path as received, without the query string, and is optional for a server to provide.                                                                                                                                       | ASGI HTTP specification            |

## Decisions

User-visible messages are i18n keys with `en` and `pl` text, never literals.

### D1. Where does the client live?

Alternatives: (a) core, `src/shared/lib/external-services/`; (b) an optional GatoJS module; (c) a recipe in the docs only.

Recommendation: (a). It has no table, page or dependency, and it must change with signing, jobs and error codes, which are core. (b) adds an install step for a library. (c) is the current situation.

Decided by:

### D2. What does a module write?

Alternatives: (a) one declaration per service and one generic `call`; (b) a declaration for every operation; (c) a client generated from OpenAPI.

Recommendation: (a). (b) can be built on top of it by a module that wants it. (c) puts a code generator between GatoJS and its security rules.

A module declares the service in a server-only file: an id, its env values (read on the first call, so loading the worker registry stays free of side effects), and optional limits. A call takes:

| Part                                                     | Rule                                                                                                                                                                                                       |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| caller                                                   | Required first argument (D6).                                                                                                                                                                              |
| method, path template, path parameters, query, JSON body | The path is relative and fixed in code: `/v1/reports/{reportId}`. Parameters are encoded. An empty value, `.` and `..` are refused, because URL parsing would change the path. An absolute URL is refused. |
| response schema                                          | Required Zod schema. A call without a response body says so explicitly.                                                                                                                                    |
| idempotency key                                          | Required for every method except `GET`: a string, or `null` for "never repeat this call". The author has to decide.                                                                                        |
| known errors                                             | Optional map from the service's error code to a module error code (D7).                                                                                                                                    |

The declaration imports `server-only`, so a client component that imports it fails the build. The worker build already stubs that package.

Decided by:

### D3. How does the service know that GatoJS sent the request?

|                                                  | (a) Shared key in a header        | (b) Signed request                   | (c) Short-lived token (JWT)               |
| ------------------------------------------------ | --------------------------------- | ------------------------------------ | ----------------------------------------- |
| Work in FastAPI                                  | A few lines                       | About 30 lines, given in the guide   | A JWT library, issuer and audience checks |
| Secret sent over the network                     | On every request                  | Never                                | The token is, until it expires            |
| Leak through a service log or proxy              | Full access until the key changes | One request, valid for 5 minutes     | Any request until expiry                  |
| Protects organization, path and body from change | No, relies on TLS                 | Yes                                  | Only what is in the claims                |
| Safe on a private network without TLS            | No                                | Against forgery, not against reading | Partly                                    |

Recommendation: (b), as the only method in version 1. The signing code exists, and Python has a maintained library for the format. (c) is the right tool for browsers, which version 1 does not support.

The Standard Webhooks signature covers only the id, timestamp and body, so the client signs a **canonical text** in place of the body. It uses `signWebhook` unchanged:

```
gato-service-v1
<METHOD>
<path and query exactly as sent>
<value of the gato-context header>
<idempotency key, or an empty line>
<SHA-256 of the body bytes, lowercase hex>
```

- Lines are joined with `\n`, with no newline at the end. The idempotency key is 1 to 255 visible ASCII characters, so a value cannot add a line.
- Headers sent: `webhook-id` (new for every attempt), `webhook-timestamp`, `webhook-signature`, `gato-context` (D6) and `idempotency-key`.
- `webhook-id` is not the idempotency key. A service that rejects a repeated `webhook-id` as a replay must still accept a legitimate retry.
- The context names the service, so a request signed for one service is not valid at another, even if somebody reuses a key.
- The service reads `raw_path`. A proxy that strips a path prefix breaks the signature; the guide explains how to configure the prefix.
- The response is not signed. TLS, or trust in the private network, protects it.
- One fixed test vector is checked by the TypeScript tests and printed in the guide, so both languages can prove they agree.

Alternative format considered: signing the body only and moving the context into it. Rejected: a `GET` has no body, and method and path stay unprotected.

Decided by:

### D4. Configuration and key rotation

Alternatives for rotation: (a) a current and a previous secret in two variables; (b) a comma-separated list; (c) replace the key in both places at the same moment.

Recommendation: (a). (b) defeats log masking (see "Current state"). (c) needs downtime.

Each service has three variables, declared by the module through a helper in `@gatojs/env` built from `httpUrl()`, `blankAsUndefined()` and `allOrNone`:

| Variable                         | Meaning                                                               |
| -------------------------------- | --------------------------------------------------------------------- |
| `<NAME>_SERVICE_URL`             | Base URL. No user info, query or fragment.                            |
| `<NAME>_SERVICE_SECRET`          | `whsec_` and base64 of 32 bytes, the format of `createWebhookSecret`. |
| `<NAME>_SERVICE_PREVIOUS_SECRET` | Optional, only during a rotation.                                     |

A wrong value stops the app at startup. The example secret is refused outside development, as for `API_KEY_PEPPER`. Every service and every environment has its own secret.

Rotation without downtime: set the new secret and move the old one to `PREVIOUS` in the app **and** the worker, so requests carry both signatures. Then give the service the new secret. Then remove `PREVIOUS`. After a leak, skip `PREVIOUS` and accept a short outage.

Decided by:

### D5. Network policy: which addresses may the client reach?

`safeFetch` blocks private addresses because organization admins type webhook URLs. A service URL comes from the operator and usually **is** private.

Alternatives: (a) a separate operator policy that applies only to URLs from env; (b) reuse `security.outbound.allowPrivateNetworks`; (c) plain `fetch` with no address check.

Recommendation: (a). (b) would open the intranet to user-entered webhook URLs as a side effect, and it still refuses Compose host names. (c) is close to acceptable, because the operator is trusted, but it follows redirects by default and lets a wrong DNS record reach the metadata service.

|                                                              | Webhook URL (user)                                  | Service URL (operator)                                  |
| ------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------- |
| Source                                                       | Database                                            | Env only                                                |
| Private and loopback addresses, single-label hosts, any port | Refused                                             | Allowed                                                 |
| Metadata, link-local, multicast and reserved addresses       | Refused                                             | Refused                                                 |
| `http:`                                                      | Only `local` and `test`                             | Only when every resolved address is private or loopback |
| Redirects                                                    | Not followed                                        | Not followed                                            |
| Address check                                                | After DNS, connection pinned to the checked address | The same                                                |

- The policy is not an option of `call` and not a key in `gato.config.ts`. The client accepts a base URL only from the declaration.
- An architecture test checks that only the external services client uses the operator policy.
- The code is shared, not copied. The resolve, check, pin and connect steps of `safeFetch` move into an internal transport that takes the method, limits and policy. `safeFetch` keeps its signature and behavior, and its existing tests must pass unchanged. `isBlockedAddress` gains an option for loopback that `security.outbound` cannot set.
- This refactor starts after webhooks T2 is merged. T2's scope does not change.

Limits: 10 s total by default, including retries and DNS; at most 1 MiB of response by default. A service declaration can raise both, and a call can lower the timeout.

**ADR-66** fits in principle: a service URL is an endpoint the operator configured. Its list needs an amendment: "and services declared by an installed module, only at the URL in that module's documented env variable". The default install declares none, so the sealed-run check and its claim stay the same.

Decided by:

### D6. Who is the caller, and what is the service told?

Alternatives: (a) the caller context is a required argument; (b) the client reads the session itself; (c) the module adds headers by hand.

Recommendation: (a), like `enqueueJob(origin, …)`. (b) needs Next.js, so it fails in the worker, where there is no session. (c) is what gets forgotten.

The first argument is an `OrgContext`, an organization job's `ctx`, or a `JobOrigin` with an organization (for example in an API route authenticated with a key). There is no overload without it. Inside an organization job the client also checks that the organization equals `currentOrganizationScope()`, and it uses `ctx.signal`, so a job timeout stops the request.

A call that belongs to no organization uses a separate method that requires a written reason, like `withoutTenantScope`.

The `gato-context` header is base64url JSON:

| Field            | Value                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| `v`, `service`   | `1` and the service id                                                                                       |
| `organizationId` | The organization, or `null` with `reason` for a system call                                                  |
| `actor`          | `{ "type": "user", "userId" }` or `{ "type": "system" }`                                                     |
| `serviceMode`    | `true` when a superadmin acts in an organization they are not a member of                                    |
| `impersonatedBy` | The id of the real person, or `null`. **Absent** when GatoJS does not know, which is every job in version 1. |

- During impersonation the actor is the impersonated user and `impersonatedBy` is the real person, as in `AuditLog`.
- In service mode the actor is the superadmin. The service must not look for them among the organization's members.
- No email, name, role or permission is sent. GatoJS has already decided that the action is allowed; a second decision in the service would drift.
- The audit entry is written in GatoJS by the command. The service may log the context for its own diagnostics.

`impersonatedBy` in jobs: (a) leave the field out and document it; (b) extend `JobOrigin` and the job envelope now. Recommendation: (a). The envelope is a strict schema, so an old worker would reject a new field during a rolling deploy. The change deserves its own task, and audit rows need it as well.

Decided by:

### D7. Errors

Alternatives for the form: (a) throw a `ServiceCallError` with `code` and `retryable`; (b) return a result object; (c) throw a `DomainError`.

Recommendation: (a). (b) repeats the same check at every call. (c) would silently turn off job retries (see "Current state"). Two small core changes make (a) work: `handleCommandError` returns its code to the user, and `toProcessorError` stops a job early when `retryable` is `false`.

The codes use the `core` prefix, which ADR-88 allows any module to use. The names start with `external-`, because `core.service-…` already means service mode.

| Code                         | When                                                                         | Job retries | `en`                                                           | `pl`                                                       |
| ---------------------------- | ---------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------- | ---------------------------------------------------------- |
| `core.external-unavailable`  | DNS, connection or TLS failure; blocked address; `5xx` other than `504`      | yes         | The service is not available right now. Try again in a moment. | Usługa jest teraz niedostępna. Spróbuj ponownie za chwilę. |
| `core.external-timeout`      | Our timeout or `504`                                                         | yes         | The service did not respond in time. Try again.                | Usługa nie odpowiedziała na czas. Spróbuj ponownie.        |
| `core.external-busy`         | `429`                                                                        | yes         | The service is busy. Try again in a moment.                    | Usługa jest przeciążona. Spróbuj ponownie za chwilę.       |
| `core.external-not-found`    | `404`                                                                        | no          | The item was not found.                                        | Nie znaleziono elementu.                                   |
| `core.external-conflict`     | `409`                                                                        | no          | The data has changed. Refresh the page and try again.          | Dane się zmieniły. Odśwież stronę i spróbuj ponownie.      |
| `core.external-rejected`     | Other `4xx`                                                                  | no          | The service rejected the request.                              | Usługa odrzuciła żądanie.                                  |
| `core.external-bad-response` | Redirect, response that is not JSON, too large, or does not match the schema | no          | The service returned an unexpected response.                   | Usługa zwróciła nieoczekiwaną odpowiedź.                   |

- `401` and `403` give the user `core.external-rejected` and are logged at error level: they mean a wrong key or clock, not a user mistake.
- Text from the service is never shown to the user. If the service returns `{ "error": { "code": "quota-exceeded" } }` and the call maps that code, the user sees the module's own message.
- After a timeout or a bad response to a write, the result is unknown: the service may have done the work. The guide says so.

Decided by:

### D8. Retries

Alternatives: (a) retry `GET` and calls with an idempotency key; (b) also `PUT` and `DELETE`, which HTTP defines as idempotent; (c) never retry.

Recommendation: (a). (b) trusts every service to implement those methods correctly; an author who is sure can pass a key.

- Retried: connection failure, timeout of an attempt, `429`, `502`, `503`, `504`.
- At most two retries, after about 200 ms and 1 s, through `retryDelayMs` with its own schedule. A longer `Retry-After` wins. If the wait does not fit in the remaining time, the call fails at once.
- **In a job the client does not retry** (`isInJobScope()`). The job's own attempts do that; two layers would multiply the load on a service that is already failing.

Decided by:

### D9. Writes that touch both sides

There is no shared transaction. The guide and the code-review skill get these rules:

| Case                               | Pattern                                                                                                                                                                                                    |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Only the service changes           | A command calls the service with an idempotency key.                                                                                                                                                       |
| GatoJS and the service both change | The command saves its row as "pending" and enqueues a job with the same `tx`. The job calls the service with `ctx.jobId` as the key (plus a step name if it makes several calls) and then updates the row. |
| Work longer than a few seconds     | A job starts the work in the service and a later job (`delayMs`) asks for the result.                                                                                                                      |

- Never call a service inside `prisma.$transaction`: it holds a database connection while waiting, and a rollback does not undo the call.
- A random key created inside a command covers only the client's own retries. To stop a double click, the key must come from the form or from the row.
- The service stores the key per organization together with the result. The same key with a different body is an error.
- **Deleting an organization:** the service holds data that no cascade reaches. A plain subscriber of `organizations.deleted` enqueues a system job that calls the service, as `src/features/jobs/subscribers.ts` does. The subscriber runs after the delete, so a crash in between can lose the job; a periodic comparison closes that gap.
- **Service mode:** writes go through `defineCommand` and `runCommand`, which confirm before `run`. In a hand-written action, `assertServiceModeConfirmed` must come before the service call, and no test catches a wrong order.

Alternative: a "service outbox" of our own. Rejected: the jobs outbox already does this.

Decided by:

### D10. Tests, logs and the dev console

**Tests.** Alternatives: (a) a fake at the transport level; (b) mock the client in every module. Recommendation: (a), shaped like `captureMail` in `src/shared/lib/mail/testing.ts`. A test registers answers per method and path template and reads the recorded calls (caller, body, idempotency key). Signing, response validation and error mapping run for real, and the fake verifies the signature. An unregistered call fails the test. Every new call gets an isolation test with two organizations.

**Logs.** One line per failed call: service id, method, path **template**, status, attempts, duration, request id. Never the filled path, query, body, headers or response text. The client sends `traceparent` from `activeTraceContext()`, so the service can join the trace.

**Dev console.** Alternatives: (a) logs only; (b) a small "Services" tab modelled on the Mail tab. Recommendation: (b), as a separate last step that can be dropped. It shows the fields of the log line plus the organization and actor, for successful calls too. Calls made in the worker do not appear, as with other worker activity.

Decided by:

### D11. Direct calls from the browser

Alternatives: (a) describe the costs, no support; (b) support with short-lived tokens; (c) forbid.

Recommendation: (a). The honest use cases are large files and streaming. The guide lists what a project takes on:

- The service becomes public: rate limits, abuse protection and its own monitoring.
- CORS in the service, limited to the app's origin.
- The service's origin in `security.csp` `connect-src` in `src/gato.config.ts`.
- A server action that issues a token for one organization, one operation and a few minutes. It must do the permission check and the service mode confirmation, because nothing later will.
- No central audit entry, and a removed user keeps access until the token expires.

For files, the guide points to the `storage` module first: the service gets a reference, not the bytes.

Decided by:

### D12. Calls from the service back to GatoJS

Alternatives: (a) an organization API key with a scope; (b) signed callbacks with the service's key; (c) direct access to the GatoJS database.

Recommendation: (a) for version 1, with polling from a job (D9) preferred where possible. The route follows `src/app/api/v1/organization/route.ts`: check that the module is enabled, call `authenticateApiKey(request, scope)`, and take the organization only from the returned context.

Costs to state in the guide: a key belongs to one organization, so a service for many organizations stores many keys; there is no user, so the audit actor is the key; there is no built-in rate limit (ADR-43). (b) is the likely version 2 for services that finish long work. (c) bypasses every rule in GatoJS.

Decided by:

### D13. Types from OpenAPI

Alternatives: (a) `openapi-typescript` for types plus a small hand-written Zod schema; (b) `@hey-api/openapi-ts` with its Zod plugin; (c) types by hand.

Recommendation: (a), in the guide only; core gets no dependency. The hand-written schema checks only the fields the module uses, and the generated type makes TypeScript reject a schema that disagrees with the contract. (b) saves writing the schemas and is a fair choice for a large API, at the price of a pre-1.0 generator and strict checks on fields nobody reads.

The service exports its OpenAPI file in CI and the module commits it. Generation does not call a running service. CI regenerates the types and fails on a difference.

Decided by:

### D14. Release

- Core minor: the client, the error codes, the shared transport, the `handleCommandError` change. The test that pins the list of core codes changes too.
- `@gatojs/env` minor: the env helper. `jobs` patch: the `toProcessorError` change and the `docs/19b-jobs-module-usage.md` fix.
- One new ADR (the next free number at merge) and the ADR-66 amendment. Webhooks T9 also amends ADR-66, so the second one to merge rebases.
- `src/shared/lib/external-services/` joins the critical list in `mutation-gate.json`.
- `gato-code-review` and `gato-security-review` get the rules from D5, D6 and D9. `AGENTS.md` gets one Task Router row.
- Order: user events, webhooks T2 and T3, then this.

Decided by:

## Guide outline: "A module with an external backend"

In `gatojs-docs`, `guides/external-backend.mdx`, next to "Build a feature". Published when the client is released, not before.

1. **When to use a separate backend.** Good reasons: Python libraries, heavy computation, an existing service. Not a reason: a module that could be a query and a command. What you take on: a second deployment, no shared transaction, your own organization filter.
2. **Who does what.** The call path, and a table of responsibilities: GatoJS decides who may do it, the service does it.
3. **Declare the service.** Env variables, the secret, the declaration.
4. **Call it.** A query, then a command with an idempotency key. Error codes and your own messages.
5. **The FastAPI side.**
   - Verify every request with `standardwebhooks` 1.1 or later: rebuild the canonical text from `raw_path`, the query string, the headers and the raw body. Install the check for the whole app, so a new route cannot miss it.
   - Read the context only after the signature passes. Check `v` and `service`.
   - Take the organization **only** from the context, never from the path or body. Give handlers a repository that already holds the organization id. PostgreSQL row-level security as a second barrier.
   - Test with two organizations: a request for one never returns the other's data, also when it asks for the other's id.
   - Store idempotency keys per organization.
   - Prove the setup with the published test vector.
6. **Accept only GatoJS.** No public port, network rules, `openapi_url=None` in production, synchronized clocks.
7. **Writes on both sides and long work.** The table from D9, with one full job example.
8. **Service mode and impersonation.** Who the actor is, and what the service must not check.
9. **Types from OpenAPI.** Generate, commit, check in CI.
10. **Calling GatoJS from the service.** API key, scope, a module route.
11. **Test the module.** The fake, the isolation test, error cases.
12. **Run it.** Local Compose, the worker's env, key rotation, organization deletion.
13. **Direct browser calls.** The costs from D11.

A checklist closes the page: signature on every route, organization from the context, idempotency on writes, no call inside a transaction, deletion handled, secret in the app and the worker.

## Open questions

1. [accepted 2026-12-22] Is a signed request the only authentication in version 1, with no plain shared key? Recommendation: **yes**. The guide provides the verification code, so the simpler option saves little and leaks more.
2. [accepted 2026-12-22] May a service URL from env reach private and loopback addresses, and use `http:` on them, without an extra switch? Recommendation: **yes**. It is the normal deployment; metadata addresses stay blocked, and user-entered URLs keep the strict guard.
3. [accepted 2026-12-22] Should this work wait for webhooks T2 and refactor `safeFetch` into a shared transport? Recommendation: **yes**. Otherwise the address check exists twice.
4. [accepted 2026-12-22] In jobs, is it acceptable that the service is not told about impersonation in version 1? Recommendation: **yes**, with a separate task that adds `impersonatedBy` to the job envelope for audit rows too.
5. [accepted 2026-12-22] Are direct browser calls only described, not supported? Recommendation: **yes**, until a real module needs them.
6. [accepted 2026-12-22] Is the dev console tab part of version 1? Recommendation: **yes**, as the last step and the first to drop.
