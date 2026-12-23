# ADR-112: API key calls are limited and logged, and every key endpoint goes through one wrapper

**Status:** Accepted
**Date:** 2026-12-23
**Decided by:** the owner (spec D1 to D12 and the open questions of the plan, accepted on 2026-12-22), written up by an agent

Amends [ADR-43](43-api-keys-are-hmac-hashed-with-a-pepper-scoped-limited-to-10-active-and-carry-no-org-context.md), which rejected rate limiting, and [ADR-89](89-the-auth-rate-limit-is-shared-through-redis-when-redis-url-is-set.md), whose counter moved.

## Context

A leaked key or a broken integration could call the API without limit, and nobody could see what a key was used for. A route that forgot `authenticateApiKey` was public, and only convention stopped that. The planned MCP module needs the same limits and the same log.

This ADR describes the code. Where the spec or the plan differs, the code and this ADR are right.

Words used below:

- **Limiter:** counts calls in a window of one minute.
- **Policy:** a named limit, for example `default` with 300 calls a minute.
- **Refusal:** a call with a known key that stops before the handler: over the limit, `revoked`, `expired` or `scope`.

## Decision

### Limiter

- Core has one limiter, `src/shared/lib/rate-limit/`. `consume` adds one call and says whether it is allowed. `peek` only looks. The sign-in limit uses the same counter through a small adapter in `src/shared/lib/auth/rate-limit-config.ts`.
- With `REDIS_URL` the count is in Redis, under `gato:rate-limit:<project slug>:`, and all instances share it. One Lua script counts and sets the end of the window, so parallel calls are counted exactly. Without `REDIS_URL` each process counts in memory, so N instances allow up to N times the limit.
- **When Redis fails, calls pass and the process counts in memory.** An API call waits at most 100 ms for an answer of Redis, then the process leaves Redis alone for 5 seconds. Loading the Redis client after a start is not part of the 100 ms. It has its own limit of 2 seconds. The log gets `[RATE LIMIT] Redis failed, counting in this process` at most once a minute. The sign-in limit has neither the 100 ms nor the pause.
- The memory holds at most 10,000 counters for keys and 10,000 for addresses. When it is full, it drops expired counters, then the oldest one.
- **The limiters measure time with `performance.now()`, not with the clock of the server.** The clock can be set back, for example by a time sync. A block in memory would then last longer, by an hour if the clock went back an hour. `performance.now()` only goes forward. The log line about failed calls, the update of `lastUsedAt`, the minute of merged refusals and the hourly cleanup use it for the same reason. Dates stored in the database still come from the clock.

### Limits of a key

- A key has 300 calls a minute (`API_RATE_LIMIT_PER_MINUTE`, 1 to 100,000). Only the operator can change it. There is no "off".
- The window is a fixed minute that starts with the first call. Around its end a client can briefly make twice the limit.
- Every call with a known key counts, also when the key is revoked, expired or has no scope. The limit is checked first, so a revoked key over its limit gets `429`.
- A route can add stricter policies, such as 5 exports a minute. `default` is counted first. The first policy that refuses stops the rest. The name of such a policy is counted per key and module, so two routes of one module with the same name share it.

### Calls without a valid key

- After 60 failed calls (`missing` or `invalid`) in a minute, an address gets `429` before the database is asked. **A valid key behind the same address is blocked too**, for up to a minute.
- The address comes from better-auth, with the same proxy rules as sign-in. When the `X-Forwarded-For` header is empty or lists several addresses that no `trustedProxies` setting explains, there is no trusted address. This limit is then off and the log says so once per process, because with one shared counter a stranger could block every integration.
- **When the proxy does not set the header at all, all callers do share one counter.** Next.js fills in the address of the connection, which is the address of the proxy. The limit stays on, without a warning, and a stranger with 60 failed calls blocks every integration for up to a minute, again and again. The operator must make the proxy set the header and check the logged address after a deploy ([Client IP behind a proxy](../self-hosting.md#client-ip-behind-a-proxy)). The sign-in limit has the same weakness.
- We do not skip this limit for loopback addresses: an app in a container sees the address of the gateway instead, so it would help little.
- These calls have no organization, so they are not in the call log. The application log gets `[API] Calls without a valid key` with address, reason and count, at most once a minute per address. Calls without a trusted address share one such line, with the address `null`.

### The wrapper

`apiKeyRoute({ module, scope, operation, limits? }, handler)` in `src/features/api-keys/services/api-key-route.ts` is how an endpoint for a key is written. It does these steps in order:

1. `api-keys` or the named module is disabled: `404`, nothing is counted or logged.
2. The key check: failed calls of the address, lookup, limits, then revocation, expiry and scope.
3. The handler, inside `runInRequestOrganization` with the organization of the key ([ADR-110](110-a-request-runs-in-the-scope-of-its-organization-and-the-tenant-guard-refuses-queries-that-leave-it.md)).
4. The headers, which win over those of the handler, and one record for the call log.

| Answer                                    | Body                 | Quota headers | `Retry-After` | In the call log                                                                                       |
| ----------------------------------------- | -------------------- | ------------- | ------------- | ----------------------------------------------------------------------------------------------------- |
| The answer of the handler                 | from the handler     | yes           | no            | by status: `ok`, `invalid_input` (400, 422), `denied` (401, 403), `failed` (other 4xx), `error` (5xx) |
| The handler threw: `500`                  | `internal`           | yes           | no            | `error`                                                                                               |
| Over a limit: `429`                       | `rate_limited`       | yes           | yes           | `rate_limited`                                                                                        |
| No scope: `403`                           | `scope`              | yes           | no            | `denied`, reason `scope`                                                                              |
| Revoked or expired key: `401`             | `revoked`, `expired` | no            | no            | `denied`, with the reason                                                                             |
| No key or an unknown key: `401`           | `missing`, `invalid` | no            | no            | no                                                                                                    |
| Address with too many failed calls: `429` | `rate_limited`       | no            | yes           | no                                                                                                    |
| The key check threw: `500`                | `internal`           | no            | no            | no                                                                                                    |
| Module disabled: `404`                    | empty                | no            | no            | no                                                                                                    |

- The body of an error is `{ "error": "<code>" }`. The text of a thrown error goes only to the application log.
- `notFound()` and `redirect()` of Next.js throw, so they become `500` as well. A handler returns its own `404` response.
- Every answer has `Cache-Control: no-store`. Every answer except the `404` of a disabled module has `x-correlation-id`.
- The quota headers are `RateLimit-Policy` and `RateLimit` from revision 12 of an IETF draft. They are experimental. `Retry-After` is the only promise.
- **A caller may send its own `x-correlation-id` only as a UUID or as 32 hexadecimal characters.** Anything else is replaced by a new UUID. A looser pattern would accept an API key, and the key would end up in the log.
- `authenticateApiKey` applies the limits too, so an endpoint written by hand in an older project is limited after the update. It has no `Retry-After` and no call log.

### Call log

- One table in core, `api_call_logs` (`ApiCallLog`), written by `src/shared/lib/call-log/`. A row has the organization, the type and id of the credential, the user (empty for a key), operation, method, status, outcome, reason, duration of the handler, count, correlation id and time.
- **Never stored:** the key, a part of it or its hash, the `Authorization` header, the URL, path or query string, names or values of arguments, bodies, error texts, and the address of the caller. `operation` is a string literal in the code, so a caller cannot put text into it.
- The caller does not wait for the database. A write starts after a second or at 100 rows. Rows that arrive during a write go together in the next one. Each organization has its own `INSERT` of at most 1,000 rows, in its own scope. A failed write is repeated once, at once.
- At most 10,000 rows are held. Rows that do not fit, or fail twice, are lost, and the log says `[CALL LOG] Rows dropped` with the number of calls.
- The first refusal of a key, operation, outcome and reason gets its own row. Equal refusals in the next minute are added up in one more row, whose `count` says how many. So a flood of refused calls makes about two rows a minute per process. A `403` returned by a handler is not a refusal and always has its own row.
- `after()` of Next.js does not write. It waits for the write that is already planned, at most 2 seconds, so a platform that pauses a process after the answer still stores the row. A write in `after()` would mean one `INSERT` per call again.
- The writer deletes rows older than `CALL_LOG_RETENTION_DAYS` (30 by default, 1 to 365), after a write and at most once an hour per process: 5,000 rows at a time, for at most 30 seconds. It does not need the `jobs` module. An app without calls does not clean up, so the page also hides older rows.
- Before better-auth deletes an organization, its rows are deleted 5,000 at a time. One cascade over millions of rows could time out after the members are already gone.
- The table has four indexes from the start, because adding one to a large table is slow. Two are for the page, with and without the filter by outcome. One is for the cleanup and one for removing a user.
- `lastUsedAt` of a key is written at most once a minute per process.

### What the organization sees

Owners and admins (`requireModuleAccess("api-keys")`) see the calls of the last 24 hours per key, refused ones included, with a "Limited" badge, and an "Activity" page per key with a filter by outcome. If the counts fail or take more than 2 seconds, the list shows `-` instead: this is the page where a key is revoked, so it must work without the log. The rows stay after a key is deleted, but only a saved link leads to them.

## Rejected alternatives

- A limit per organization: one bad integration would stop the others.
- A limit that an organization admin can raise: the limit protects the server of the operator.
- `503` when Redis is down: every integration would stop with it.
- Rows in the audit log: reads would hide real changes, and one retention would serve both. An audit row must not be lost. A call row may be.
- One `INSERT` per call, or a job per call: about 50 times more work per row in the measurement of the spec, or a dependency on `jobs`.
- A check in `src/proxy.ts`: it does not see the outcome.
- `X-RateLimit-*` headers: no standard defines them.
- Row-level security for the log: a decision for all tables, not for one.

## Consequences

- **A key that makes more than 300 calls a minute gets `429` after the update.**
- GatoJS ships no migrations ([ADR-13](13-the-kit-commits-no-migrations-and-the-project-does.md)). Each project creates one for the new table. Without the table, API calls still work and the log reports dropped rows.
- **While Redis is down, a few calls every 5 seconds are slower.** Every call that is under way when the pause ends waits up to 100 ms, and the limits per address and per key wait separately. In the load check (40 calls a second) that was 8 to 15 calls of about 110 to 230 ms every 5 seconds, no error and no lost row.
- **A project that did not run the migration notices it late.** Calls still work, but the log says only `[CALL LOG] Rows dropped`, and deleting an organization fails.
- **A crash loses the rows that were not written yet:** usually about a second of them, up to 10,000 when the database is slow, and the sums of merged refusals of up to a minute.
- A normal stop writes the rest first, before the log sinks and telemetry, for at most 2 of the 5 seconds for all steps. If that is not enough, the log says how many calls were lost. With `NEXT_MANUAL_SIG_HANDLE` no step runs, so a normal stop loses the same as a crash.
- **A handler that streams its answer has two limits:**
  - The scope of the organization ends after the first chunk. The reads for later chunks run without it, so the guard asks only for some organization filter, not for the right one. An async generator has no scope at all, not even for the first chunk. Wrap each read: `runInRequestOrganization(context, () => …)`.
  - The record is written when the stream starts. A stream that breaks halfway is in the log as `ok`, with a short duration.
- A key over its limit still costs one lookup per call. A flood is the job of the reverse proxy.
- The call log is for requests. Do not call `recordCall` in a job.
- A key has no user, so a handler cannot use `getOrgContext()`, `can()` or `runCommand`. Service mode and impersonation do not apply.

## Enforcement

Tests without a directory are in `src/features/api-keys/services/__tests__/`.

| Rule                                                      | Held by                                                                                                                     |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Counting, wait, pause, memory cap, clock                  | `src/shared/lib/rate-limit/__tests__/`                                                                                      |
| Limits of a key and of an address                         | `api-key-call-limits.test.ts`, `api-limits.test.ts`, `failed-calls.test.ts`                                                 |
| Order, answers, headers and records of the wrapper        | `api-key-route.test.ts`, `api-key-route-creation.test.ts`, `rate-limit-headers.test.ts`                                     |
| Scope of the organization, nothing of the caller in a row | `src/features/api-keys/__tests__/api-key-route.integration.test.ts`                                                         |
| Correlation id                                            | `src/shared/lib/call-log/__tests__/correlation-id.test.ts`                                                                  |
| Buffer, merged refusals, cleanup, shutdown                | `src/shared/lib/call-log/__tests__/`, `src/__tests__/instrumentation-call-log-shutdown.test.ts`                             |
| Deleting an organization                                  | `src/shared/lib/auth/__tests__/delete-organization-call-log.integration.test.ts`                                            |
| The list of keys without the counts                       | `call-counts.test.ts`                                                                                                       |
| `module` in the wrapper is the module that owns the route | `src/__tests__/architecture/module-entry-points-check-enabled.test.ts`                                                      |
| Every method under `/api/v1` uses the wrapper             | `src/__tests__/architecture/api-routes-use-the-wrapper.test.ts`; a public route needs a reason in `api-routes.project.json` |
| No import of `authenticateApiKey` in an API route         | the same test, which also asks for a string literal as `operation`                                                          |
| Mutations                                                 | `src/shared/lib/rate-limit/`, `src/shared/lib/call-log/` and the services of `api-keys` on the list of `mutation-gate.json` |

The test reads the files and does not run Next.js, so some routes stay outside it: a dynamic folder that matches `api` or `v1` (`src/app/api/[...path]/route.ts`), `src/pages/api`, `.js` routes, rewrites, CommonJS exports, and a helper outside `api-keys` that passes the key check on. Folders of route groups and parallel slots are covered.

Convention only, asked for by the skills `gato-code-review` and `gato-security-review`: a streaming handler wraps each read, and a handler logs nothing from the request.

## Sources

- [Spec](../specs/2026-12-22-api-key-limits-and-call-log.md), D1 to D12, and [plan](../plans/2026-12-22-api-key-limits-and-call-log.md), "Where the spec and the code differ" (C2, C3, C6, C7), T1 to T8b.
- [draft-ietf-httpapi-ratelimit-headers-12](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-12.txt).
- Related: [MCP spec](../specs/2026-11-28-mcp-module.md), sections 7 and 8.
