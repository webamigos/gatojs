# ADR-111: Modules call their own backend through one signed client with a required caller

**Status:** Accepted
**Date:** 2026-12-23
**Decided by:** the owner (spec D1 to D14 on 2026-12-22), written up by an agent

## Context

Some modules keep their logic in a separate backend, usually a Python FastAPI service. Without a shared client, each module writes its own: timeouts, retries, authentication, error handling and test fakes. The security details are the ones that get missed: which organization the call is for, who may call the service, and what ends up in the logs.

Sign-in, organizations, permissions, service mode and audit stay in GatoJS. The service trusts GatoJS and nobody else, and its secret never reaches the browser.

## Decision

Core has one client, `src/shared/lib/external-services/`. The path of a call is component, query or command, client, service. This ADR describes the code. Where the spec differs, the code and this ADR are right.

### Declaration and call

- A module declares a service once with `defineExternalService({ id, env, timeoutMs?, attemptTimeoutMs?, streamTimeoutMs?, maxResponseBytes? })`. The file imports `server-only`, so a client component cannot use it. The worker can.
- `service.call(caller, request)` needs a caller. `service.callAsSystem(reason, request)` is for a call that belongs to no organization, and needs a written reason. An organization job cannot use it.
- `path` is a template such as `/v1/reports/{reportId}`, with the values in `params`. The template is logged as written, so an id written into `path` ends up in the logs. The client encodes the values. It refuses an empty value, `.`, `..`, `/` and `\`.
- `response` is a Zod schema, or `null` when no body is expected.
- Every method except `GET` needs `idempotencyKey`: a string, or `null` for "never repeat this call".

### Caller and context

- The caller is an `OrgContext`, the `ctx` of an organization job, or a `JobOrigin` with an organization (for example in a route that uses an API key). It never comes from input.
- The `gato-context` header is base64url JSON: `v`, `service`, `organizationId`, `reason` (system calls only), `actor`, `serviceMode` and `impersonatedBy`. It has no name, email, role or permission: GatoJS has already decided that the action is allowed.
- During impersonation the actor is the impersonated user, and `impersonatedBy` is the real person. A job does not know about impersonation, so the field is absent there.
- Inside an organization job, a caller of another organization is refused. In a request with an organization, a caller of another organization than the one of the request is refused as well, whatever `security.requestTenantGuard` says. The way out is `withoutTenantScope` or `runForOrganization` ([ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md)). The scope of a job goes before the one of a request. Without either, nothing is compared.
- **The check in a request works only inside the scope of the request.** `runCommand` opens it, and `getOrgContext()` sets it for a page. A route handler or a hand-written server action opens it with `runInRequestOrganization(context, fn)` around all its work, after the service mode confirmation. Without that, a caller of any organization is sent. A script and a system job have no scope.
- With `security.requestTenantGuard: "warn"`, a command called inside `withoutTenantScope` does not open its own scope, so its calls are not compared. The guard logs `command-inside-exit`. With `"error"` the command opens its scope and the calls are compared.

### Signature

- Every attempt is signed in the Standard Webhooks format, with a new `webhook-id` and timestamp. In place of the body, the client signs six lines: `gato-service-v1`, the method, the path and query as sent, the `gato-context` value, the idempotency key (or an empty line) and the SHA-256 of the body.
- **The signature does not cover the host or the environment.** Every service and every environment needs its own secret. The receiver checks the signature first, then that `service` in the context is its own id.
- The receiver accepts a timestamp up to 5 minutes old or 5 minutes ahead. To stop a replay, it remembers each `webhook-id` for at least 10 minutes.
- The response is not signed. TLS or a trusted private network protects it.

### Configuration

- `externalServiceEnvSchema("REPORTS")` and `readExternalServiceEnv("REPORTS", source)` from `@gatojs/env` handle `REPORTS_SERVICE_URL`, `REPORTS_SERVICE_SECRET` and the optional `REPORTS_SERVICE_PREVIOUS_SECRET`. A wrong value stops the app at startup. Staging and production refuse the example secret.
- With a previous secret set, requests carry two signatures, so a secret can change without downtime.
- The URL and the secret may both be unset. A call then fails at once with `core.external-unavailable` and an error log.

### Network

- The URL comes from the operator, so it may be private or loopback, on any port. `http:` works only when every resolved address is private or loopback. Link-local, metadata, multicast and reserved addresses are always refused.
- `safeFetch` and this client share `src/shared/lib/outbound/transport.ts`: resolve, check every address, connect only to a checked one, follow no redirect. The policy is `operator-policy.ts`. Neither a call nor `gato.config.ts` can change it.

### Limits and retries

- By default a call has 10 seconds in total, with DNS and retries, and a response of at most 1 MiB. A call can lower its time, not raise it. `attemptTimeoutMs` limits one attempt; without it, a service that never answers uses all the time and leaves none for a retry.
- **The schema runs after the timeout has ended**, and an abort does not stop it. Do not use slow async schemas.
- The client repeats a `GET` or a write with a key, at most twice, after about 200 ms and 1 second. It does so after a failed connection, a timeout, `429`, `502`, `503` or `504`, but not after a DNS or TLS failure or a refused address. A longer `Retry-After` wins. A wait that does not fit in the time left ends the call.
- In an organization job, `ctx` as the caller also stops the request when the job times out or the worker shuts down. A system job has no such caller. It passes `signal: ctx.signal` in the request, for `callAsSystem` and for `call` with a `JobOrigin`. Otherwise the request goes on, and the next attempt can send a second one next to it.
- In a job the client sends once. The attempts of the job do the rest.
- **A write with `idempotencyKey: null` is never repeated after a failed call**, neither by the client nor by a job: its error is always `retryable: false`.
- **A job can still run again without a failed call.** After a job timeout, the next attempt starts from the beginning. After a worker crash, BullMQ runs the job once more. So a write from a job needs a key, from `ctx.jobId` or from the row. `attempts: 1` stops the repeat after a timeout, but not the one after a crash (`maxStalledCount: 1` in `src/features/jobs/runtime/consumer.ts`).

### Streams (added 2026-12-25)

For minutes of work in a service, with progress on the way.

- `service.stream(ctx, request, { event, onEvent, idleTimeoutMs? })` works only with the `ctx` of an organization job. The request is a write with `idempotencyKey: string`.
- The service answers `200` and one JSON object per line: `{"event": …}` any number of times, then exactly one `{"result": …}` or `{"error": {"code": "…"}}`. An object has only that one key. An empty line keeps the connection alive.
- The client never repeats a stream. The job does, with the same key.
- 60 seconds without a byte end the call with `core.external-timeout`; `idleTimeoutMs` changes that. The whole stream has 30 minutes; `streamTimeoutMs` changes that for the service, and `timeoutMs` of a request can only lower it. `timeoutMs` and `attemptTimeoutMs` of the service do not apply. The job needs a `timeoutMs` of its own that is longer.
- A line has at most 65,536 bytes. `maxResponseBytes` limits the whole answer, all events included.
- `event` is a Zod schema. An event that does not fit is skipped. The client waits for `onEvent` before it reads on, and that time does not count as silence. An error thrown by `onEvent` does not stop the stream. Each of the two is logged once per call, without the event. The error of `onEvent` is logged as it is, so it must not quote the event.
- An answer without a result is `core.external-unavailable`, and a job may try again. The same goes for the code `internal`, unless `errors` has it. Any other code is final: the one from `errors`, or `core.external-rejected`. A line that breaks the format is `core.external-bad-response`.
- Once the result or error line has arrived, it counts even when the connection then breaks, goes silent or reaches a time limit; another line after it is still `core.external-bad-response`, and an abort by the caller still wins.
- An answer that ends in the middle of a line that is not valid JSON is a lost connection, `core.external-unavailable`; the same line with a line end is `core.external-bad-response`.
- An abort closes the connection and does not wait for `onEvent`.
- In tests the fake answers with `{ status: 200, lines: [{ event: … }, { result: … }] }`. It does not check `maxResponseBytes`.
- The transport stays on `node:http`, because `fetch` ends an answer that is silent for 5 minutes.

### Errors and logs

- A failed call throws `ServiceCallError` with a `code`, `retryable` and `status`, and no `cause`. There are seven shared codes, `core.external-*`. A call can map an error code of the service to a code of the module with `errors`. Text from the service is never shown.
- `handleCommandError` returns the code to the user. A job stops when `retryable` is `false`.
- `ServiceRequestError` is a mistake in the calling code. Nothing is sent, and a job does not retry it.
- The client writes one log line for a failed call (none for an aborted one), with the path template and without the query, body, headers, response or resolved address. `401`, `403` and a missing configuration are errors; the rest are warnings. In a command, `handleCommandError` adds its own line at info level, also without text from the service.

### Writes on both sides

- There is no shared transaction. Never call a service inside `prisma.$transaction`: it holds a database connection, and a rollback does not undo the call.
- When both sides change, the command saves a pending row and enqueues a job with the same `tx`. The job calls the service and updates the row.
- After a timeout or a bad response to a write, the result is unknown. The service may have done the work.
- Deleting an organization does not reach the service. A subscriber of `organizations.deleted` enqueues a system job. That job uses `call` with a `JobOrigin` that names the deleted organization, and passes `signal: ctx.signal`.

### Tests

- A module tests with `fakeExternalService` from `testing.ts`, never by mocking the client. The fake replaces only the network: signing, validation and error mapping run for real. A call without a registered answer fails the test, also when a command caught the error, because `restore()` throws it again. So call `restore()` in `afterEach`.
- The example to copy is `src/shared/lib/external-services/__tests__/example-module.test.ts`.

## Rejected alternatives

- An optional module, or a recipe in the docs: the client must change together with signing, jobs and error codes, which are core.
- A client generated from OpenAPI: it puts a code generator between GatoJS and its security rules. Types from OpenAPI are fine.
- A shared key in a header: it travels with every request, and one leaked log gives full access.
- A short-lived token (JWT): it does not protect the path and body. It is the right tool for calls from the browser, which are not supported.
- Signing only the body: a `GET` has none, and the method and path would stay unprotected.
- A comma-separated list of secrets: the logger masks only the whole value of a variable.
- `security.outbound.allowPrivateNetworks` for service URLs: it would open the intranet to webhook addresses typed by users.
- Plain `fetch`: it follows redirects and would let a wrong DNS record reach the metadata service.
- Reading the session inside the client: the worker has no session.
- Throwing a `DomainError`: it would turn off job retries.
- Repeating `PUT` and `DELETE` without a key: that trusts every service to implement them correctly.
- An outbox for service calls: the jobs outbox already does this.
- Signed callbacks from the service, or its direct access to the database: the service calls GatoJS with an organization API key.

## Consequences

- The operator policy uses the system DNS lookup, because it must read `/etc/hosts` and search domains. That lookup runs on the shared thread pool of Node, so slow DNS can delay other work there. This is acceptable for a few host names chosen by the operator.
- The response is not signed, so `http:` on a network that is not trusted is not safe.
- A service cannot tell from a job's call that the user was impersonated.
- The app and the worker both need the variables of the service.
- The service has its own duties: verify every request, take the organization only from the context, and store idempotency keys per organization.

## Enforcement

Tests without a path are in `src/shared/lib/external-services/__tests__/`. The directory is on the critical list of `mutation-gate.json`.

| Rule                                                   | Held by                                                                                                                                                                                   |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Required caller, key decision and response             | `service-types.test.ts`                                                                                                                                                                   |
| Not in a client bundle                                 | `service-declaration.test.ts`                                                                                                                                                             |
| Path, parameters and query                             | `request-target.test.ts`                                                                                                                                                                  |
| Context, and its absence of personal data              | `caller-context.test.ts`                                                                                                                                                                  |
| Organization of a caller and system calls inside a job | `service-call-request.test.ts`                                                                                                                                                            |
| An entry point opens the scope of the request          | `src/__tests__/architecture/organization-entrypoints-set-the-scope.test.ts`                                                                                                               |
| Organization of a caller in a request                  | `service-call-request-organization.test.ts`                                                                                                                                               |
| Signature and key rotation                             | `signed-request.test.ts`, `service-call-request.test.ts`                                                                                                                                  |
| Env variables                                          | `packages/env/src/__tests__/external-service.test.ts`                                                                                                                                     |
| Allowed addresses                                      | `src/shared/lib/outbound/__tests__/operator-policy.test.ts`                                                                                                                               |
| Only this client uses the operator policy              | `src/__tests__/architecture/operator-policy-is-for-external-services.test.ts`                                                                                                             |
| Time, retries, and one request in a job                | `service-call-timeouts.test.ts`, `service-call-retries.test.ts`                                                                                                                           |
| A write without a key is final                         | `service-call-unrepeatable.test.ts`                                                                                                                                                       |
| Error codes, and an error that is final in a job       | `response-error.test.ts`, `service-call-answer.test.ts`, `src/features/jobs/runtime/__tests__/consumer-service-call-error.test.ts`                                                        |
| Codes returned by a command                            | `src/shared/utils/__tests__/error-handling-service-call.test.ts`                                                                                                                          |
| Format, limits, time and abort of a stream             | `service-stream-lines.test.ts`, `service-stream-ending.test.ts`, `service-stream-events.test.ts`, `service-stream-time.test.ts`, `service-stream-request.test.ts`                         |
| The transport stays on `node:http`                     | `src/__tests__/architecture/outbound-transport-uses-node-http.test.ts`                                                                                                                    |
| Content of the log                                     | `service-call-logs.test.ts`                                                                                                                                                               |
| Behavior of the fake, and no fake in production code   | `service-fake.test.ts`, `service-fake-signature.test.ts`, `service-fake-lifecycle.test.ts`, `service-fake-stream.test.ts`, `src/__tests__/architecture/service-fake-is-for-tests.test.ts` |

No test holds these rules. The skills `gato-code-review` and `gato-security-review` ask for them:

- a service is called through this client, not with `fetch`;
- the caller does not come from input;
- a system job passes `signal: ctx.signal`;
- `path` has no id written into it;
- a write from a job has a key, and a key does not use `ctx.attempt`;
- no call inside `prisma.$transaction`;
- a hand-written action confirms service mode before the call;
- the reason of a system call is a real one;
- schemas are not slow;
- modules use the fake instead of a mock;
- deleting an organization reaches the service;
- every environment has its own secret, and the receiver checks `service` and remembers `webhook-id`.

## Sources

- Spec [2026-12-22-external-services-client.md](../specs/2026-12-22-external-services-client.md), D1 to D14.
- Plan [2026-12-22-external-services-client.md](../plans/2026-12-22-external-services-client.md), tasks E1 to E8.
- Related: [ADR-66](66-the-app-calls-only-configured-endpoints-and-the-build-fetches-only-packages.md#amendment-external-services), [ADR-74](74-jobs-are-enqueued-through-a-transactional-outbox-relayed-by-the-worker.md), [ADR-88](88-command-errors-are-codes-translated-on-the-server.md), [ADR-92](92-impersonation-needs-a-reason-is-audited-on-the-server-and-blocks-credential-and-access-changes.md), [ADR-106](106-outbound-webhooks-deliver-opted-in-organization-events-signed-in-the-standard-webhooks-format-from-the-worker-through-an-outbound-guard.md).
