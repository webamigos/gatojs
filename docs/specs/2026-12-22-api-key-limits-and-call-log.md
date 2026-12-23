# API key limits and call log: spec

Date: 2026-12-22 · Status: accepted by the owner on 2026-12-22; every open question is answered as recommended

Base: `13420fa1` on `feat/user-events` (core 0.79.0), which is **not merged to main** (`8a9e059a`, GatoJS 0.127.1). Task mode: strict.

Related: [ADR-41](../adrs/41-audit-entries-are-redacted-before-writing-and-the-module-has-no-retention.md), [ADR-43](../adrs/43-api-keys-are-hmac-hashed-with-a-pepper-scoped-limited-to-10-active-and-carry-no-org-context.md), [ADR-89](../adrs/89-the-auth-rate-limit-is-shared-through-redis-when-redis-url-is-set.md), [MCP module spec](2026-11-28-mcp-module.md) (paused, no module on main), tenant guard in requests (`docs/specs/2026-12-22-tenant-guard-in-requests.md`, a draft on branch `docs/tenant-guard-requests-spec`, **not merged**; "the tenant guard spec" below).

## Brief

A leaked key or a badly written integration can call the organization API without limit, and nobody can see what a key was used for. MCP needs the same two things, so this spec builds them once, in core.

The proposal in short: 300 requests per minute per key, then `429`; one row per call in a new table, written in batches and kept for 30 days; an "Activity" page per key; and one wrapper, `apiKeyRoute`, for every endpoint that accepts a key.

## Goals

1. Every call with an API key counts against a limit, including calls to endpoints that projects have already written.
2. An organization owner or admin sees which key called what, when, with what outcome and how long it took.
3. The log never holds argument values, query strings, bodies, results, keys or tokens.
4. Several app instances share one limit when Redis is configured.
5. MCP uses the same code with its own limits and adds no limiter or log table.

## Non-goals

- Billing, monthly quotas, and a combined limit per organization.
- Protection from a network flood, which belongs to the reverse proxy or platform.
- Changes to the sign-in limits, or limits on session routes.

## Current state

| Claim                                                                                                                               | Status   | Evidence or correction                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `authenticateApiKey` checks the key, revocation, expiry and scope; only `lastUsedAt` is stored, with one `UPDATE` per accepted call | verified | `src/features/api-keys/services/authenticate-api-key.ts`                                                                                                                           |
| A refusal does not say which key was refused, even when the key exists                                                              | verified | `ApiKeyAuthResult` has no key or organization on `ok: false`                                                                                                                       |
| One endpoint ships; projects add their own by declaring a scope and calling `authenticateApiKey` by hand                            | verified | `src/app/api/v1/organization/route.ts`; [API keys page](https://docs.gatojs.com/modules/api-keys)                                                                                  |
| A test forces such a route to call `authenticateApiKey`                                                                             | wrong    | ADR-43 calls it "convention only"; the page warns that a route without the call is public                                                                                          |
| A shared limiter exists: an atomic Lua counter in Redis with a memory fallback                                                      | verified | `src/shared/lib/auth/rate-limit-storage.ts`, `rate-limit-config.ts`, `memory-rate-limit-storage.ts`; used only by better-auth                                                      |
| Its memory store scans all entries on every call, and its result has no remaining quota                                             | verified | `memory-rate-limit-storage.ts`                                                                                                                                                     |
| Core may not depend on Redis                                                                                                        | wrong    | It already does, optionally: `src/shared/lib/redis/client.ts`, `ioredis` in `gato/modules/core.json`, ADR-89 D6. The `jobs` module makes `REDIS_URL` required                      |
| GatoJS has no Redis (MCP spec, section 7)                                                                                           | wrong    | True on 2026-11-28, outdated since ADR-89 (2026-12-08)                                                                                                                             |
| `audit-logs` has no retention (MCP spec, section 8)                                                                                 | wrong    | The schedule `audit-logs.prune-daily` exists on main: 365 days, needs `jobs`, off by default. The account audit table (`AccountAuditLog`) and its cleanup are **not on main**      |
| There is a `withTenant` helper                                                                                                      | wrong    | There are `runInOrganizationScope` (organization jobs) and `withoutTenantScope` in `src/shared/lib/tenant-scope/`. `runInRequestOrganization` exists only in the tenant guard spec |
| The entry-point test accepts `export const GET = wrapper(…)`                                                                        | wrong    | `scripts/lib/architecture/module-entry-points.ts` recognizes four guards called in a function body, so it must learn the wrapper                                                   |

### Measured cost of a row

PostgreSQL 17 in a local container, one connection, a table shaped like D5 with a primary key and three indexes:

| Write                | Average per statement | Average per row |
| -------------------- | --------------------- | --------------- |
| One row per `INSERT` | 1.6 ms                | 1.6 ms          |
| 100 rows per insert  | 3.2 ms                | 0.03 ms         |

One row took 311 bytes, indexes included (one million rows). This compares options; it does not predict production.

| Traffic of one key                  | Rows per day | Size per day | Size at 30 days |
| ----------------------------------- | ------------ | ------------ | --------------- |
| 10,000 calls a day                  | 10,000       | 3 MB         | 93 MB           |
| At the 300 per minute limit all day | 432,000      | 134 MB       | 4 GB            |

## Decisions

Text shown to users goes to i18n keys in `en` and `pl` from the start, never literals. API error codes such as `rate_limited` are not translated.

### D1. Where does the shared code live?

Alternatives:

- (a) In core: `src/shared/lib/rate-limit/` and `src/shared/lib/call-log/`.
- (b) In `api-keys`, with `mcp` requiring that module.
- (c) A new module that both require.

Recommendation: (a). MCP does not accept API keys (its decision Q3), so (b) would force a feature on projects that do not want it. (c) adds a module nobody would choose by itself. The cost of (a) is one empty table in projects with neither.

The counter moves from `src/shared/lib/auth/` to the core directory and also returns the remaining quota. The sign-in limiter becomes a thin adapter over it, with the same keys and behaviour. The memory store gets a size cap.
Decided by:

### D2. What is counted, and what are the default limits?

Alternatives for the count: (a) per credential; (b) per organization; (c) per credential and endpoint.
Recommendation: (a). With (b) one bad integration would stop the organization's others. With (c) the total depends on the number of endpoints.

Alternatives for the default: (a) 120 per minute, as MCP plans; (b) 300 per minute; (c) no limit until configured.
Recommendation: (b). It allows five calls a second and still stops a loop. (c) leaves the problem open by default. MCP keeps its accepted 120 requests and 30 writes.

- The window is a fixed minute, as in the existing counter. Around its boundary a client can briefly make twice the limit, which is acceptable here.
- A caller passes a list of named policies. An API route uses `default`. An expensive endpoint can add its own stricter policy, for example 5 exports a minute. MCP writes are the same mechanism.
- Redis key: `gato:rate-limit:<project slug>:credential:<type>:<credential id>:<policy>`. It never holds the key or its hash.
- A key that exists but is revoked, expired or lacks the scope counts too.

Decided by:

### D3. Who may change the limit?

Alternatives:

- (a) The operator, for the whole app, with `API_RATE_LIMIT_PER_MINUTE`.
- (b) (a), and an organization admin may lower the limit of one key.
- (c) An organization admin may set any limit.

Recommendation: (a) for the first release. The limit protects the operator's server, so (c) would let a customer remove the protection. (b) is safe and can come later without breaking anything.

An environment variable suits self-hosted installations, which run a ready image, better than `src/gato.config.ts`. Zero is refused at startup, so there is no "off".
Decided by:

### D4. Redis is down: allow or refuse?

Alternatives: (a) allow, with each instance counting in its own memory; (b) refuse with `503`; (c) allow without counting.
Recommendation: (a), the same choice as ADR-89 D4. A Redis failure must not stop every integration.

One difference from sign-in: the client allows 2 seconds per Redis command (`COMMAND_TIMEOUT_MS`), which is too long to add to every API call. The limiter waits at most 100 ms. After a failure it uses memory for 5 seconds before it tries Redis again. The warning is logged at most once a minute.

**Several instances.** With Redis they share the count. Without it, N instances allow up to N times the limit, and a restart clears the count. `docs/self-hosting.md` says this for sign-in and will say it for the API.
Decided by:

### D5. Where does the log live?

| Option                                     | For                                                | Against                                                                                                              |
| ------------------------------------------ | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| (a) Audit rows                             | One list; the MCP spec chose it                    | Needs the `audit-logs` module. Reads would bury real changes. One retention for both. Rows are written one at a time |
| (b) Separate table `api_call_logs` in core | Own retention, columns and indexes; batched writes | A second place to look                                                                                               |
| (c) Application log only                   | No table                                           | An organization admin cannot see it                                                                                  |
| (d) Counters per key and hour              | Very small                                         | Cannot answer "what did this key do at 14:05"                                                                        |

Recommendation: (b). The audit log answers "who changed what" and is kept for long. The call log answers "what is this credential doing" and is useful for weeks.

| Column                           | Content                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| `id`, `createdAt`                | UUID v7, time of the call                                                            |
| `organizationId`                 | From the credential, never from the request. Deleted with the organization           |
| `credentialType`, `credentialId` | `api_key` and the key id; later `oauth_client` and the client id. No foreign key     |
| `userId`                         | Empty for an API key; the acting user for MCP. Set to empty when the user is removed |
| `operation`                      | A name fixed in code: `organization.read`, later a tool key                          |
| `method`, `status`               | HTTP method and status; empty for a tool                                             |
| `outcome`, `reason`              | Closed lists, below                                                                  |
| `durationMs`                     | Time in the handler                                                                  |
| `count`                          | 1, or the number of merged refusals (D6)                                             |
| `correlationId`                  | A validated request id, shared with the application log                              |

- `outcome` reuses the list of the MCP spec: `ok`, `failed`, `denied`, `invalid_input`, `mutation_denied`, `rate_limited`, `error`. For HTTP it follows the status: below 400 is `ok`, 400 and 422 are `invalid_input`, 401 and 403 are `denied`, other 4xx are `failed`, 5xx and thrown errors are `error`. Only the limiter writes `rate_limited`.
- `reason` is empty or one of `revoked`, `expired`, `scope`.
- The URL is not stored: a path can hold a record id, a query string anything.
- Rows stay after a key is deleted, and the page shows "Deleted key".

Decided by:

### D6. How are rows written?

Alternatives:

- (a) One insert per call, awaited.
- (b) One insert per call in the background.
- (c) A buffer in memory, written every second or every 100 rows.
- (d) A job for each call.
- (e) Sampling, for example one call in ten.

Recommendation: (c). It cost about fifty times less per row in the measurement, and the caller does not wait. (d) writes an outbox row for each log row and needs `jobs`. (e) cannot answer "did this key read that".

- The wrapper also registers the flush with Next.js `after()`, so a platform that pauses a process after the response still writes the rows. A shutdown step writes the rest on a normal stop. **A crash can lose about a second of rows.** That is acceptable here, not for audit rows.
- The first refusal of a credential, operation and reason in a minute gets a row. Further ones are added up, and one more row is written with their `count` when the minute ends. So a flood of refused calls creates about two rows a minute per instance.
- The buffer holds at most 10,000 rows. If a write and one retry fail, the rows are dropped and the application log says how many.
- Each organization's rows are one insert. The flush must run outside the scope of the request that started it, because under the tenant guard spec that scope refuses other organizations' rows.
- `lastUsedAt` is written at most once a minute per key and instance. This removes most of today's `UPDATE` statements.

Decided by:

### D7. How long are rows kept?

Alternatives for the period: 30, 90 or 365 days. Recommendation: 30 days, set by `CALL_LOG_RETENTION_DAYS` (1 to 365). This matches the period planned for webhook deliveries.

Alternatives for the cleanup: (a) a schedule in the `jobs` module; (b) the writer deletes old rows; (c) both.
Recommendation: (b). `jobs` is optional, and without it the table would grow without end. After a flush, at most once an hour per instance, the writer deletes expired rows in batches of 5,000 until none are left or 30 seconds pass. This covers all organizations, so it uses `withoutTenantScope` with a reason.

An app without calls does not clean up, so the page also hides rows older than the period.
Decided by:

### D8. What does an organization admin see?

Alternatives: (a) a page per key; (b) one list for the organization; (c) a tab in the audit log.
Recommendation: (a), in the `api-keys` module, for `owner` and `admin` as today (`requireModuleAccess("api-keys")`).

- The key list gets two columns: calls in the last 24 hours, and a "Limited" badge when the key met its limit in that time.
- "Activity" opens `/api-keys/<id>`: time in the organization's timezone, operation, method, outcome with its reason, status and duration. It has a filter by outcome, and it names the current limit and the retention period.
- Refused calls of a revoked or expired key are listed too: an old integration or a leaked key still in use.
- (c) would tie the page to an optional module. MCP shows its rows on its own connections page.

Decided by:

### D9. Calls without a valid key

There is no organization to show these calls to, so they never reach the table.

Alternatives:

- (a) No limit.
- (b) At most 60 failures a minute per IP. After that, `429` before the database is asked.
- (c) (b), but a valid key always passes, so every call still asks the database.

Recommendation: (b). A key has 32 random bytes, so the risk is load, not guessing. (c) saves almost nothing, because the lookup is the cost.

- Only `missing` and `invalid` count as failures.
- **Known cost:** one broken client can block the valid keys of others at the same address for up to a minute.
- The address is read with better-auth's `getIP` and the app's own settings, so the proxy rules in `docs/self-hosting.md` apply to both limiters.
- When no address can be trusted, this limit is skipped, with one warning. One shared counter, as better-auth uses, would let any stranger block every integration.
- The application log gets at most one line a minute per address: address, reason and count. It never holds the token, a part of it or its hash. The address can be personal data, so it is not stored in the database. Redis holds it for at most a minute.

Decided by:

### D10. How does a project endpoint get both without forgetting them?

Alternatives:

- (a) Documentation: call the limiter and the log in each handler.
- (b) A wrapper, `apiKeyRoute`, that does everything.
- (c) The check in `src/proxy.ts` for all of `/api/v1`.
- (d) (b), and `authenticateApiKey` applies the limits, so old endpoints get them too.

Recommendation: (d). (a) is today's situation. In (c) the proxy does not see the outcome, and its matcher excludes `/api`.

```ts
export const GET = apiKeyRoute(
  {
    module: "deliveries",
    scope: "deliveries:read",
    operation: "deliveries.list",
  },
  async ({ context }) => Response.json(await listDeliveries(context)),
);
```

The wrapper runs these steps in order:

1. Module disabled (`api-keys` or the named one): `404`, as today.
2. `authenticateApiKey`: failure limit per IP (D9), key lookup, limit per key, then revocation, expiry and scope.
3. The handler, inside the organization of the key.
4. A thrown error becomes `500` with `{ "error": "internal" }`. The message goes only to the application log.
5. Headers, including `Cache-Control: no-store`, and the call log row.

What stops a mistake:

- **Old endpoints are limited at once.** They call `authenticateApiKey`, which now applies both limits (per IP and per key) and can return `429`. A handler written as in our documentation passes that on, without `Retry-After`. Its calls are not logged until it uses the wrapper.
- **A test finds the rest.** An architecture test fails when a file under `src/app/api/` imports `authenticateApiKey` directly, or when a method of a route under `src/app/api/v1/` does not use the wrapper. A deliberate public route needs an entry with a reason. The existing entry-point test learns that `apiKeyRoute` checks the module.

**One wrapper, not two.** The tenant guard spec proposes `runInRequestOrganization(context, fn)` for handlers written by hand. `apiKeyRoute` calls it in step 3, so an API key endpoint needs only `apiKeyRoute`, and that spec's test must accept it. Either spec can be built first. `runInOrganizationScope` is not a substitute, because other code reads it as "inside an organization job".
Decided by:

### D11. Response headers, and events for a limited key

**Headers.** The current draft is [draft-ietf-httpapi-ratelimit-headers-12](https://www.ietf.org/archive/id/draft-ietf-httpapi-ratelimit-headers-12.txt), dated 20 November 2026. It is not an RFC. It defines `RateLimit-Policy` (`q` quota, `w` window) and `RateLimit` (`a` available, `w` effective window). Revision 11 still called the last two `r` and `t`, so clients written for it cannot read revision 12.

Alternatives: (a) `Retry-After` only; (b) `Retry-After` and the two draft fields; (c) the `X-RateLimit-*` names used by many APIs, which no standard defines.
Recommendation: (b), with `Retry-After` as the only promise. The documentation calls the draft fields experimental and names the revision.

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 27
RateLimit-Policy: "default";q=300;w=60
RateLimit: "default";a=0;w=27
Cache-Control: no-store

{ "error": "rate_limited" }
```

- `Retry-After` equals the effective window; the draft says it should not be earlier.
- Accepted calls carry the draft fields too, so a client can slow down in time.
- Refusals before a valid key (`401`, or `429` per IP) carry no quota fields.

**Events.** Alternatives: (a) none; (b) `api-keys.limited`, at most once an hour per key. Recommendation: (a). An event is a public contract, and nobody needs it yet. The badge and the call log are enough. The owner dropped the warning in the application log on 2026-12-23.
Decided by:

### D12. Tenant isolation of the log

Alternatives: (a) the existing tenant guard and tests; (b) row-level security in the database.
Recommendation: (a). The table has an `organizationId`, so the runtime guard covers it. (b) would be a decision for all tables.

- `organizationId` and `credentialId` come from the same key record.
- Every read filters by the organization from the session **and** by the key. A key id of another organization gives `404`.
- The integration tests use two organizations. They cover the page, the 24-hour count, one flush with rows of both, and the cleanup.

Decided by:

## What changes for existing projects

- A migration adds `api_call_logs`.
- **Keys that make more than 300 calls a minute start to get `429`.** The release note says so first.
- A project's own endpoints under `/api/v1` fail the new test until they use the wrapper.
- A new ADR records the limiter and the log, and amends ADR-43, which rejected rate limiting.

## Edits to the MCP spec

To make in `docs/specs/2026-11-28-mcp-module.md` after the owner accepts.

**Section 7**

1. First bullet (OAuth endpoints): replace "in production it is on with in-memory storage; with several app instances each counts alone" with "counted in Redis when `REDIS_URL` is set, in memory otherwise (ADR-89)".
2. Second bullet (`/api/mcp`): replace "in memory, a fixed one-minute window" with "through the core limiter (this spec, D1, D2 and D4), a fixed one-minute window". Keep the credential, 120 and 30, the two answers and both variables. Name the policies `default` and `write`. Add the headers of D11.
3. Third bullet (decision Q11): replace it with "Replaced on `<date>`: limits are shared through Redis when configured. Without it each instance counts alone." Delete "GatoJS has none" and "A shared store is a later step".
4. Fourth bullet (boot warning): log it only when `REDIS_URL` is not set. `GATO_EXPECTED_INSTANCES` is not in the code yet, so it stays a task of the MCP plan.

**Section 8**

1. "Writes", "Connections" and "Last use": no change.
2. "Every tool call, reads included": replace the audit row with one call log row (D5). `credentialType` is `oauth_client`, `credentialId` is the client id, `userId` is the acting user and `operation` is the tool key. Remove the action `mcp.tool_called`.
3. For an unknown tool, store the fixed operation `unknown` instead of the requested name. The caller chooses that name.
4. Remove `argKeys` from the stored row and the log line. The caller chooses argument names too.
5. The outcome list: keep it, and point to D5 as its one definition.
6. "A write call yields two rows": change to "one audit row from the command and one call log row, with the same `correlationId`".
7. "Refused calls are audited too": keep the wrapper around the exchange, but it writes to the call log.
8. "Not audited": keep, and add the failure limit per IP (D9).
9. "Volume and retention": replace it with D6 and D7. Remove `MCP_AUDIT_RETENTION_DAYS`, its daily schedule, the SQL for operators, the sentence "`audit-logs` has no retention today" and the audit page's `mcp.tool_called` filter.

These parts repeat the same facts and need matching edits: section 3 (rate limiting row), 5.2 (step 8), 5.3 (correlation id), 5.6 (last paragraph), 11 (audit tests), tasks 0.6, 2.1 and 2.3, phase 4 and the manifest in section 13, and in section 15 decisions Q11 and Q14 and approved additions 1, 2, 6 and 7.

## Not verified

- Cost and behaviour under production load.
- That 300 calls a minute is enough for existing integrations. Call rates are not recorded today.
- The wrapper, `after()` and the shutdown step working together. No prototype was built.
- The 100 ms wait and the 5-second pause for Redis. They are design values.

## Open questions

1. [accepted 2026-12-22] Is 300 calls a minute per key right as the default, also for existing projects after an upgrade (D2)? Recommendation: yes. The operator can raise it with one variable.
2. [accepted 2026-12-22] May only the operator change the limit in the first release (D3)? Recommendation: yes. A lower limit per key can be added later.
3. [accepted 2026-12-22] Should MCP tool calls go to the call log instead of the audit log, for 30 days instead of 90 and without argument names (D5, D7)? This replaces your decisions Q11 and Q14, and the part of the approved additions that writes an audit row per call. Recommendation: yes. The audit log stays readable.
4. [accepted 2026-12-22] May an address with more than 60 failed calls a minute be refused for up to a minute, even with a valid key (D9)? Recommendation: yes. The block is short and saves the lookup.
5. [accepted 2026-12-22] Should we send the draft `RateLimit` headers now, marked experimental (D11)? Recommendation: yes. `Retry-After` stays the only promise.
