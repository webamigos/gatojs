# API key limits and call log: plan

Spec: [`2026-12-22-api-key-limits-and-call-log.md`](../specs/2026-12-22-api-key-limits-and-call-log.md), accepted by the owner on 2026-12-22 with every recommended answer (D1 to D12, open questions 1 to 5). This plan does not reopen them. Where the code says something else than the spec, see "Where the spec and the code differ". Base when written: `main` at `c61cc6b5` (GatoJS 0.128.2, core 0.79.3, `api-keys` 0.9.1, `jobs` 0.14.2, `gatoFormat` 23, latest ADR 109). Webhooks code was read at `3b90d0a6` on `feat/webhooks-t8-ui`. Task mode: strict (`npm run task:mode`).

Integration branch: `feat/api-key-limits`, created from `origin/main` after webhooks **and** the [tenant guard](2026-12-22-tenant-guard-in-requests.md) (its T8) are on `main`. Every task is one branch and one PR into it. Versions are bumped once, in T10, which opens the PR to `main`.

If the tenant guard is late, T1, T2 and T5 can start after webhooks alone, and so can T3 except `write-rows.ts`. That file, T4, T6 and T8 need `runInRequestOrganization`.

## Who this plan is for

A developer who joined in January 2027 should be able to take any task. Read in this order: the spec's "Brief" and "Goals", `AGENTS.md` ("Data and organizations", "Tests that try to break the code"), "How it works" and "Rules for every task" below, then the task. Skills: `.agents/skills/gato-task/SKILL.md` (how a task runs), `.agents/skills/gato-ship/SKILL.md` (task to PR), `.agents/skills/gato-security-review/SKILL.md` (T1, T3 to T7).

Why this work exists: a leaked key or a broken integration can call the organization API without limit, and nobody can see what a key was used for. After this plan each key has a limit, and an organization owner or admin sees its calls. The paused MCP work will use the same code.

## How it works

One call to `GET /api/v1/organization` after T6:

1. `apiKeyRoute` checks that the modules are enabled. If not: `404`.
2. `checkApiKey` reads the failure counter of the caller's address. Over 60 a minute: `429`, no database query.
3. It looks the key up by hash. No key or an unknown key: `401`, and the address counter goes up. No row, because there is no organization to show it to.
4. It counts the call against the key, then checks revocation, expiry and scope.
5. The handler runs in `runInRequestOrganization(context, …)`.
6. The wrapper sets the headers and hands one record to the call log. The caller does not wait for the database.
7. The call log buffer writes rows within a second, one `INSERT` per organization.

Terms:

- **Limiter:** counts calls in Redis when `REDIS_URL` is set, in the memory of the process otherwise.
- **Policy:** a named limit, for example `default` with 300 calls in 60 seconds.
- **Refusal:** a call stopped before the handler: `revoked`, `expired`, `scope` or over the limit.
- **Merged row:** one row that stands for several equal refusals. Its `count` says how many.

## Rules for every task

- **Never stored and never logged:** the key, a part of it, its hash, the `Authorization` header, the URL, path, query string, argument names and values, request and response bodies, and error messages in a row. The caller's address goes only to the application log and to Redis. Every task that touches a row or a log line has a behavior for this.
- **State lives on `globalThis`.** The production build can hold several copies of a module: see the WHY comment above `sharedBypassStorage` in `src/shared/lib/tenant-scope/tenant-scope-extension.ts`. With a module-level variable each route could count alone, and the shutdown step in `src/instrumentation.ts` would see an empty buffer. Use `Symbol.for("gatojs.<name>")`, as that file does.
- **Creating a route handler reads nothing.** `next build` imports route files. Read `env`, Redis and Prisma inside the call.
- **Timers are `unref()`-ed**, so tests and scripts can exit.
- **`credentialType` is redacted in log lines** (`src/shared/lib/redaction/sensitive-keys.ts` matches `credential`; names that end in `Id` pass). Log `apiKeyId`.
- The limiter and the log are for requests. Never call `recordCall` in a job: `withoutTenantScope` throws there.

## Where the spec and the code differ

None of these changes a decision of the spec.

| #   | The spec says                                                                    | The code says                                                                                                                                                                                 | This plan does                                                                                                                                          |
| --- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | "A migration adds `api_call_logs`"                                               | GatoJS ships no migrations (ADR-13, empty `prisma/migrations/`). A project makes its own                                                                                                      | T3 adds only the schema file. The release note says to run `npx prisma migrate dev`                                                                     |
| C2  | D6: the wrapper registers the flush with `after()`                               | `after()` runs when each response ends. A flush there would write one row per call again and lose the batch                                                                                   | `after(() => callLogSettled())` only waits for the flush that is already scheduled, at most about a second                                              |
| C3  | D6: a shutdown step writes the rest                                              | The steps run one after another inside 5 seconds in total, log sinks first (`src/shared/lib/shutdown-flush.ts`, `src/instrumentation.ts`). With `NEXT_MANUAL_SIG_HANDLE` none runs            | T4 puts the call log first, with 2 seconds of its own, so its warning still reaches the sinks                                                           |
| C4  | D9: after 60 failures refuse before the database is asked                        | The counter has only `consume`, which adds one                                                                                                                                                | T1 adds `peek`. T5 peeks first and counts only a failure                                                                                                |
| C5  | D9: better-auth's `getIP`                                                        | It is exported from `better-auth/api`. In development and tests it returns `127.0.0.1` when no header is usable (`node_modules/@better-auth/core/dist/utils/ip.mjs`)                          | T5 uses that export with `auth.options`. The "no address" path is tested with a mock                                                                    |
| C6  | D5: `correlationId` is "a validated request id, shared with the application log" | The app has no request id. The MCP spec (5.3) accepts `x-correlation-id` matching `^[A-Za-z0-9._:-]{1,128}$`, and **an API key matches that pattern**, so a caller could put a key in the log | T3 accepts only a UUID or 32 hexadecimal characters, otherwise a new UUID. Open question 1                                                              |
| C7  | Three indexes                                                                    | The page filters by outcome (D8). With three indexes a rare outcome of a busy key means reading up to 30 days of its rows. `userId` needs an index too, or removing a user scans the table    | T3 creates four indexes from the start. Adding one later is a slow migration on a large table. The spec's 311 bytes per row become more; T3 measures it |
| C8  | D10: the entry-point test learns the wrapper                                     | Two tests must learn it: `scripts/lib/architecture/module-entry-points.ts`, where a method that is not a function counts as unguarded, and the tenant guard's `organization-entrypoints.ts`   | Both change in T6, together with the first route. Otherwise T6 is red                                                                                   |
| C9  | D10: a route under `src/app/api/v1/` must use the wrapper                        | The test ships with core, and a project may not have `api-keys`                                                                                                                               | T7 checks only projects with `api-keys` in `.gato/state.json`                                                                                           |
| C10 | D1: the counter moves out of `src/shared/lib/auth/`                              | That folder is on the `critical` list in `mutation-gate.json`. A new folder is not, so the move would drop the protection without a sign. ADR-89 and a lesson name the old paths              | T1 and T3 add the two new folders to the list, as webhooks did for its own. T9 updates the texts                                                        |
| C11 | "The account audit table and its cleanup are not on main"; base on user events   | Both are on `main` now (`AccountAuditLog`, `audit-logs.prune-accounts`)                                                                                                                       | Nothing to do                                                                                                                                           |
| C12 | D10: a thrown error becomes `500`                                                | `notFound()` and `redirect()` of Next.js also throw                                                                                                                                           | They become `500` too. A handler returns its own `404` response. The docs say so                                                                        |

## What comes from webhooks

| Part                                                  | Fits?                       | What happens                                                                                                                                                                                                                |
| ----------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getRowId` on `DataTable`                             | yes                         | already shared (`src/components/ui/data-table.tsx`); T8 passes it                                                                                                                                                           |
| `BusyButton`                                          | yes                         | T2 moves it to shared code                                                                                                                                                                                                  |
| `OrganizationTime`                                    | yes                         | T2 moves it to shared code                                                                                                                                                                                                  |
| `useDeliveryPages`, `mergeDeliveries` ("Load older")  | yes, made generic           | T2 moves them to shared code                                                                                                                                                                                                |
| `deleteInBatches` in `services/prune.ts`              | yes, with another stop rule | T2 moves it to shared code. `audit-logs` has its own version with a `findMany`; it stays                                                                                                                                    |
| Prune **job** and its schedule                        | no                          | D7: `jobs` is optional, so the writer cleans up                                                                                                                                                                             |
| Delivery drawer, `useDeliveryDetails`, `LabeledValue` | no                          | every field of D8 fits in the table row. See open question 3                                                                                                                                                                |
| `lockForOrganization`                                 | no                          | nothing here checks and then writes. The limiter is atomic and the log only appends. A database lock for each call would be the most expensive part of it. `createApiKey` keeps its raw lock, which the tenant guard covers |
| `dbConnections` on a job                              | no                          | there is no job. The writer uses one connection at a time by design (T3)                                                                                                                                                    |

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked (`.gato/phase` = `implement` in its worktree).
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <changed files>`. Every surviving mutant in a changed line is killed, justified as equivalent, or message text. A human adds `allowed` entries.
4. Gates, as listed in each task. Integration tests set `INTEGRATION_DATABASE_URL` and `INTEGRATION_REDIS_URL` to your own containers.

Existing tests change in T1, T2, T5 and T6, because files move and results grow. The test-writer changes them before the implementation, and the PR lists each changed expectation.

## Messages and locale

API error codes (`rate_limited`, `internal`) are not translated. The page texts go to `src/features/api-keys/i18n/{en,pl}.json`:

| Key                       | en                                                                                                | pl                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `column-calls`            | Calls (24 h)                                                                                      | Wywołania (24 h)                                                                                                                   |
| `limited`                 | Limited                                                                                           | Ograniczony                                                                                                                        |
| `activity`                | Activity                                                                                          | Aktywność                                                                                                                          |
| `activity-title`          | Activity: {name}                                                                                  | Aktywność: {name}                                                                                                                  |
| `deleted-key`             | Deleted key                                                                                       | Usunięty klucz                                                                                                                     |
| `activity-description`    | Limit: {limit} calls per minute. Entries are kept for {days, plural, one {# day} other {# days}}. | Limit wywołań na minutę: {limit}. Wpisy przechowujemy przez {days, plural, one {# dzień} few {# dni} many {# dni} other {# dnia}}. |
| `activity-empty`          | No calls in this period.                                                                          | Brak wywołań w tym okresie.                                                                                                        |
| `back-to-keys`            | Back to API keys                                                                                  | Wróć do kluczy API                                                                                                                 |
| `load-older`              | Load older                                                                                        | Wczytaj starsze                                                                                                                    |
| `column-time`             | Time                                                                                              | Czas                                                                                                                               |
| `column-operation`        | Operation                                                                                         | Operacja                                                                                                                           |
| `column-method`           | Method                                                                                            | Metoda                                                                                                                             |
| `column-outcome`          | Outcome                                                                                           | Wynik                                                                                                                              |
| `column-http-status`      | HTTP status                                                                                       | Status HTTP                                                                                                                        |
| `column-duration`         | Duration                                                                                          | Czas trwania                                                                                                                       |
| `filter-outcome`          | Filter by outcome                                                                                 | Filtruj według wyniku                                                                                                              |
| `filter-all`              | All outcomes                                                                                      | Wszystkie wyniki                                                                                                                   |
| `outcome-ok`              | OK                                                                                                | OK                                                                                                                                 |
| `outcome-failed`          | Failed                                                                                            | Niepowodzenie                                                                                                                      |
| `outcome-denied`          | Denied                                                                                            | Odmowa                                                                                                                             |
| `outcome-invalid_input`   | Invalid input                                                                                     | Błędne dane                                                                                                                        |
| `outcome-mutation_denied` | Change denied                                                                                     | Odmowa zmiany                                                                                                                      |
| `outcome-rate_limited`    | Over the limit                                                                                    | Przekroczony limit                                                                                                                 |
| `outcome-error`           | Error                                                                                             | Błąd                                                                                                                               |
| `reason-revoked`          | revoked key                                                                                       | klucz unieważniony                                                                                                                 |
| `reason-expired`          | expired key                                                                                       | klucz wygasły                                                                                                                      |
| `reason-scope`            | missing scope                                                                                     | brak zakresu                                                                                                                       |

Developer messages, in English and asserted as literals:

| Case                            | Text                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Redis fails for the API limiter | `[RATE LIMIT] Redis failed, counting in this process`                                                |
| No trusted address              | `[API] No trusted client address, the failure limit per address is off`                              |
| Failed calls of an address      | `[API] Calls without a valid key`                                                                    |
| Rows dropped                    | `[CALL LOG] Rows dropped`                                                                            |
| Cleanup failed                  | `[CALL LOG] Cleanup failed`                                                                          |
| A handler threw                 | `[API] Handler failed`                                                                               |
| The key check threw             | `[API] Key check failed`                                                                             |
| Wrong policy name               | `apiKeyRoute: policy "Export" must use lowercase letters, digits and "-", and "default" is reserved` |
| Two policies with one name      | `apiKeyRoute: policy "export" is listed twice`                                                       |
| Wrong operation                 | `apiKeyRoute: operation "Deliveries" must look like "deliveries.list"`                               |

## Waves

| Wave            | Tasks      | Notes                                                                                                                                  |
| --------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1               | T1, T2, T3 | separate folders. T1 and T3 both add a line to `mutation-gate.json`                                                                    |
| 2               | T4, T5, T8 | T4 after T2 and T3; T5 after T1; T8 after T2 and T3, with rows it creates itself. T5 and T8 are both in `api-keys`, in different files |
| 3               | T6         | needs T3 and T5                                                                                                                        |
| 4               | T7         | needs T6                                                                                                                               |
| 5               | T9         | ADR, instructions, MCP spec                                                                                                            |
| 6               | T10        | versions, load check, reviews, PR to `main`                                                                                            |
| after the merge | T11        | gatojs-docs                                                                                                                            |

## Task table

Estimates are working days of one person, review included.

| Task | Title                                        | Branch                            | Depends on            | Who                        | Estimate |
| ---- | -------------------------------------------- | --------------------------------- | --------------------- | -------------------------- | -------- |
| T1   | One limiter in core                          | `refactor/api-limits-t1-limiter`  | none                  | senior                     | 2.5 days |
| T2   | Shared parts from webhooks                   | `refactor/api-limits-t2-shared`   | none                  | junior with senior review  | 1 day    |
| T3   | Call log: table, buffer, writer              | `feat/api-limits-t3-call-log`     | tenant guard (writer) | senior                     | 2.5 days |
| T4   | Call log: merged refusals, cleanup, shutdown | `feat/api-limits-t4-upkeep`       | T2, T3, tenant guard  | senior                     | 2 days   |
| T5   | `authenticateApiKey` applies the limits      | `feat/api-limits-t5-authenticate` | T1                    | senior                     | 2 days   |
| T6   | `apiKeyRoute`                                | `feat/api-limits-t6-route`        | T3, T5, tenant guard  | senior                     | 2.5 days |
| T7   | A test for forgotten routes                  | `feat/api-limits-t7-guard`        | T6                    | senior with junior pairing | 1.5 days |
| T8   | Activity page and list columns               | `feat/api-limits-t8-activity`     | T2, T3, tenant guard  | junior with senior pairing | 3 days   |
| T9   | ADR, instructions, MCP spec                  | `docs/api-limits-t9-adr`          | T4, T7, T8            | junior with senior review  | 1.5 days |
| T10  | Versions, load check, reviews, PR to `main`  | `chore/api-limits-t10-release`    | T1 to T9              | senior                     | 1 day    |
| T11  | gatojs-docs                                  | (other repository)                | T10 merged            | junior                     | 1 day    |

Total: 20.5 days for one person. Critical path to the release: T1, T5, T6, T7, T9, T10 (11 days). Two people need about 11 days to the release: one takes T1, T5, T6, T7, the other T2, T3, T4, T8, with a senior for T3 and T4.

## T1. One limiter in core

**Branch:** `refactor/api-limits-t1-limiter` · Depends on: none · Status: done · Who: senior · Estimate: 2.5 days

Why: the sign-in limiter already counts correctly in Redis and in memory. The API needs the same counter plus the remaining quota, a short wait and a size cap. Two limiters would drift apart. Spec D1, D2, D4; C4, C10.

Versions: none (integration branch).

Seams, in `src/shared/lib/rate-limit/` (new):

- `types.ts`: `RateLimitRule { windowSeconds: number; max: number }`; `RateLimitState { allowed: boolean; remaining: number; resetSeconds: number }`; `RateLimiter { consume(key: string, rule: RateLimitRule): Promise<RateLimitState>; peek(key: string, rule: RateLimitRule): Promise<RateLimitState> }`. `consume` adds one. `peek` adds nothing, and its `allowed` means "one more call would pass".
- `memory-limiter.ts`: `createMemoryLimiter(options?: { now?: () => number; maxEntries?: number }): RateLimiter & { size(): number }`. Default 10,000 entries. It removes expired entries only when it is full, not on every call. When it is still full it drops the oldest entry.
- `redis-limiter.ts`: `createRedisLimiter(input: { client: EvalClient; prefix: string }): RateLimiter`. The Lua script of `src/shared/lib/auth/rate-limit-storage.ts` moves here; `peek` is a second script (`GET`, `PTTL`). It throws on failure.
- `shared-limiter.ts`: `createSharedLimiter(input: { getClient: () => Promise<EvalClient | null>; prefix: string; onError: (error: unknown) => void; waitMs?: number; pauseMs?: number; now?: () => number }): RateLimiter`. Redis first, memory after a failure. `waitMs` and `pauseMs` are off when missing. A Redis answer that comes after `waitMs` is ignored, and its rejection is caught.
- `api-limiters.ts`: `credentialLimiter(): RateLimiter` and `addressLimiter(): RateLimiter`. Each is one instance on `globalThis`, with `waitMs: 100`, `pauseMs: 5000` and its own memory, so a flood of addresses cannot push out the counters of keys. Prefix `gato:rate-limit:<project slug>:`.
- `throttled-warn.ts`: `createThrottledWarn(message: string, now?: () => number)`, moved, at most once a minute.
- `index.ts` exports the types and the two functions of `api-limiters.ts`.
- `src/shared/lib/auth/rate-limit-config.ts`: `createSharedRateLimitStorage()` keeps its signature and becomes an adapter: no `waitMs`, no `pauseMs`, the same prefix and the text `[AUTH] Redis rate limit store failed, using in-process limiter`. `rate-limit-storage.ts` and `memory-rate-limit-storage.ts` are deleted. The better-auth types they declared move to `rate-limit-config.ts`.
- `mutation-gate.json`: `src/shared/lib/rate-limit/` on the `critical` list. Any `allowed` entry for a moved file gets the new path, in the same PR, by a human.

### Behaviors

Rule `{ windowSeconds: 60, max: 3 }`, clock at `0`, unless stated.

1. Memory, four `consume("a", rule)` -> `{ allowed: true, remaining: 2, resetSeconds: 60 }`, then `remaining: 1`, `remaining: 0`, then `{ allowed: false, remaining: 0, resetSeconds: 60 }`.
2. The fifth at 33,000 ms -> `{ allowed: false, remaining: 0, resetSeconds: 27 }`. At 59,999 ms -> `resetSeconds: 1`. At 60,000 ms -> `{ allowed: true, remaining: 2, resetSeconds: 60 }`.
3. `peek("a")` with no calls -> `{ allowed: true, remaining: 3, resetSeconds: 60 }`, twice the same. After three `consume` -> `{ allowed: false, remaining: 0, resetSeconds: 60 }`.
4. `consume("b")` after "a" is used up -> `allowed: true`.
5. `maxEntries: 2`: `consume` for `a`, `b`, `c` -> `size()` is 2 and `a` starts again with `remaining: 2`. If `a` and `b` have expired, both go and `size()` is 1.
6. Redis (integration): the results of 1 and 3, from two limiter instances that share one Redis. The key has a TTL of at most 60,000 ms.
7. Redis (integration), 50 parallel `consume` with `max: 10` over two instances -> exactly 10 times `allowed: true`.
8. `getClient` gives `null` -> memory results, `onError` not called.
9. `waitMs: 100`, a client that never answers -> after 100 ms the memory result; `onError` called once with an error `Redis did not answer in 100 ms`. A rejection at 2,000 ms -> no unhandled rejection.
10. `pauseMs: 5000`: after that failure, calls in the next 4,999 ms do not touch the client. The call at 5,000 ms does.
11. A client that answers `"OK"` or `[1]` -> the memory result and one `onError`.
12. The sign-in adapter: the existing expectations of `auth-rate-limit-config.test.ts`, `rate-limit-config.test.ts` and `auth-rate-limit-redis.integration.test.ts` pass unchanged: `{ allowed: true, retryAfter: null }`, `{ allowed: false, retryAfter: 8 }`, the same Redis keys, the same warning text. After a Redis failure the next sign-in asks Redis again (no pause).
13. Two copies of the module (`vi.resetModules()` between imports): a call counted by `credentialLimiter()` of one is seen by the other.
14. `addressLimiter()` with 10,001 addresses -> a counter in `credentialLimiter()` is unchanged.

### Mutations to kill

- `<=` and `<` swapped in `consume` or `peek` -> 1, 3.
- `peek` adds one -> 3.
- `INCR` split from `PEXPIRE`, or read before write -> 7.
- The wait, the pause or the late `catch` removed -> 9, 10.
- `waitMs` or `pauseMs` given to sign-in -> 12.
- State on the module instead of `globalThis` -> 13. One shared memory for both -> 14.

Done when: behaviors pass, `src/shared/lib/auth/` has no counter code, and `auth-no-secondary-storage.test.ts` passes.

How to verify yourself: `npx vitest run src/shared/lib/rate-limit src/shared/lib/auth`; then `npm run test:integration -- rate-limit`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T2. Shared parts from webhooks

**Branch:** `refactor/api-limits-t2-shared` · Depends on: none · Status: done · Who: junior with senior review · Estimate: 1 day

Why: the activity page needs the same button, time cell and "Load older" as the webhook log. A module must not import from another module. This task moves code and changes no behavior.

Versions: none (integration branch).

Seams:

| From `src/features/webhooks/`            | To                                                                                                                                                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `components/busy-button.tsx`             | `src/shared/components/busy-button.tsx`, same props                                                                                                                                                                |
| `components/organization-time.tsx`       | `src/shared/components/timezone/organization-time.tsx`                                                                                                                                                             |
| `components/merge-deliveries.ts`         | `src/shared/components/log-pages/merge-log-pages.ts`: `LogPage<Row extends { id: string }> { items: Row[]; nextCursor: string \| null }`, `mergeLogPages<Row>(newest: LogPage<Row>, loaded: LogPage<Row> \| null)` |
| `components/use-delivery-pages.ts`       | `src/shared/components/log-pages/use-log-pages.ts`: `useLogPages<Row>(newest: LogPage<Row>, loadOlder: (cursor: string) => Promise<LogPage<Row>>)`, the same return value                                          |
| `deleteInBatches` in `services/prune.ts` | `src/shared/lib/delete-in-batches.ts`: `deleteInBatches(deleteBatch: (limit: number) => Promise<{ count: number }>, options: { batchSize: number; shouldContinue: () => boolean }): Promise<number>`               |

The webhooks files import from the new places, and the old files are deleted. The webhooks prune passes `() => { signal.throwIfAborted(); return true; }`, so an aborted job still throws. The WHY comments move with the code.

Changed since the plan was written:

- `deleteInBatches` lives in `src/features/webhooks/services/delete-in-batches.ts` and has a second caller, `deleteLog` in `endpoint-commands.ts`. That one passes `{ batchSize: 5000, shouldContinue: () => true }`.
- The types `LoadOlder` and `DeleteBatch` have more importers (`endpoint-detail.tsx`, `prune.ts`) and move with the code.
- The move takes the function out of the critical folder of webhooks, so `src/shared/lib/delete-in-batches.ts` goes on the `critical` list of `mutation-gate.json`.
- T10 raises the version of `webhooks` and its `requiresCore`.

### Behaviors

1. Every existing webhooks test passes. Only import paths may change.
2. `mergeLogPages({ items: [{ id: "3" }, { id: "2" }], nextCursor: "2" }, { items: [{ id: "2" }, { id: "1" }], nextCursor: null })` -> `{ items: [{ id: "3" }, { id: "2" }, { id: "1" }], nextCursor: null }`.
3. The same `newest` with loaded items `[{ id: "1" }]` (no shared row) -> `newest`. With `loaded` `null` -> `newest`.
4. `deleteInBatches`, `batchSize: 5000`, counts `5000`, `5000`, `12` -> `10012` after three calls, each with `5000`. Counts `0` -> `0` after one call.
5. `shouldContinue` false before the second batch -> the first count only. `shouldContinue` that throws -> the error is passed on.

### Mutations to kill

- The loop stops after one batch, or never checks `shouldContinue` -> 4, 5.
- Shared rows kept twice, or the gap check removed -> 2, 3.

Done when: `grep -rn "features/webhooks" src/shared src/features/api-keys` finds nothing and the webhook pages look the same.

How to verify yourself: `npx vitest run src/features/webhooks src/shared`; then `npm run dev:local`, open a webhook endpoint and use "Load older".

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T3. Call log: table, buffer, writer

**Branch:** `feat/api-limits-t3-call-log` · Depends on: the tenant guard on `main` (only `write-rows.ts`) · Status: done · Who: senior · Estimate: 2.5 days

Why: one `INSERT` per call costs about fifty times more per row than a batch (spec, "Measured cost of a row"). The table is in core, because MCP will use it and does not need `api-keys`. Spec D1, D5, D6, D12; C1, C6, C7.

Versions: none (integration branch).

Seams:

- `prisma/schema/call-log.prisma` (new; add it to `files` in `gato/modules/core.json`):

  ```prisma
  model ApiCallLog {
    id             String   @id @default(uuid(7)) @db.Uuid
    organizationId String   @map("organization_id") @db.Uuid
    credentialType String   @map("credential_type")
    credentialId   String   @map("credential_id")
    userId         String?  @map("user_id") @db.Uuid
    operation      String
    method         String?
    status         Int?
    outcome        String
    reason         String?
    durationMs     Int?     @map("duration_ms")
    count          Int      @default(1)
    correlationId  String   @map("correlation_id")
    createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz

    organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
    user         User?        @relation(fields: [userId], references: [id], onDelete: SetNull)

    @@index([organizationId, credentialId, createdAt])
    @@index([organizationId, credentialId, outcome, createdAt])
    @@index([createdAt])
    @@index([userId])
    @@map("api_call_logs")
  }
  ```

  The relation fields go to `Organization` and `User` **outside** the `gato:relations` regions, because this is core. `durationMs` is empty when no handler ran.

- `src/shared/lib/call-log/` (new):
  - `call-record.ts`: `CALL_OUTCOMES = ["ok", "failed", "denied", "invalid_input", "mutation_denied", "rate_limited", "error"] as const`; `CALL_REASONS = ["revoked", "expired", "scope"] as const`; `CallRecord` with the columns above without `id`, `createdAt` and `count`, plus `refusal: boolean` (used by T4).
  - `http-outcome.ts`: `outcomeOfStatus(status: number): CallOutcome`.
  - `correlation-id.ts`: `correlationIdOf(headers: Headers): string`, from `x-correlation-id`.
  - `buffer.ts`: `createCallLogBuffer(deps: { write(rows: readonly CallRow[]): Promise<readonly CallRow[]>; schedule(run: () => void, ms: number): void; onDropped(count: number): void })` with `add(row)`, `flush()` and `settled()`. `write` returns the rows it could not write. Limits: 100 rows or 1,000 ms, at most 10,000 rows, one flush at a time.
  - `write-rows.ts`: `writeCallRows(rows): Promise<readonly CallRow[]>`. One `createMany` per organization, in chunks of 1,000 rows, with `skipDuplicates: true`. `id` and `createdAt` are set when the call is recorded, so a retry cannot store a row twice. Each organization's insert runs in `withoutTenantScope("call log: rows of another request", () => runInRequestOrganization({ organizationId }, …))`, because a timer keeps the scope of the request that started it.
  - `index.ts`: `recordCall(record: CallRecord): void` never throws and never waits; `callLogSettled(): Promise<void>`; `flushCallLog(): Promise<void>` for tests and T4. The buffer is on `globalThis`.
- `CALL_LOG_RETENTION_DAYS`: `boundedInteger({ min: 1, max: 365, fallback: 30 })` in `packages/env/src/core-env-schema.ts`, `CORE_ENV_NAMES`, and with a comment in `.env.example` and `.env.selfhost.example` outside the `gato:modules` region. T4 and T8 read it.
- `mutation-gate.json`: `src/shared/lib/call-log/` on the `critical` list.

Changed since the plan was written: `runForOrganization(organizationId, reason, fn)` does exactly the exit and the inner scope that `write-rows.ts` needs, so use it.

Known limit: a `userId` that is deleted before the flush makes the foreign key refuse the whole insert of that organization. API keys have no `userId`, so the MCP work decides what to do (for example repeat with `userId: null`).

### Behaviors

1. `outcomeOfStatus`: `200`, `204`, `304`, `399` -> `ok`; `400`, `422` -> `invalid_input`; `401`, `403` -> `denied`; `404`, `409`, `429` -> `failed`; `500`, `503` -> `error`. A handler's own `429` is `failed`: only the limiter writes `rate_limited`.
2. `correlationIdOf` for `0190a000-0000-7000-8000-000000000001` -> the same; for `4bf92f3577b34da6a3ce929d0e0e4736` -> the same; for a missing header, `a b`, `order-123`, 33 hexadecimal characters and `gato_project_live_abc123` -> a new UUID, and the result does not contain the header's value.
3. 99 `add` -> no write. The 100th -> one `write` with 100 rows. One `add` and 1,000 ms -> one `write` with 1 row.
4. 250 `add` while the first write hangs -> one `write` is open. When it ends, the other 150 rows are written.
5. `write` returns 3 of 5 rows -> it is called again with those 3. If they fail again -> `onDropped(3)`, and the next `add` works.
6. 10,001 `add` while the write hangs -> `onDropped(1)`, once per flush with the sum. The log line is `[CALL LOG] Rows dropped` with `{ count: 1 }` and nothing from a row.
7. `settled()` with nothing waiting -> resolves at once. With a row waiting -> resolves after its write. It starts no write itself. It also resolves when the write fails.
8. Integration: 3 rows of A and 2 of B in one flush -> 3 rows with `organizationId` A and 2 with B, from two `INSERT` statements. If B was deleted before the flush -> A's 3 rows are there, and `[CALL LOG] Rows dropped` has `{ count: 2 }`.
9. Integration, guard mode `"error"`: `recordCall` for B inside `runInRequestOrganization({ organizationId: A }, …)`, then the timer -> B's row is written, no `TenantScopeError`. Later queries in A's scope for B are still refused.
10. Integration: writing the same rows twice -> no error and no second copy. 1,001 rows of one organization -> all 1,001 stored.
11. Integration: deleting the organization removes its rows and no row of B. Deleting a user sets `userId` to `null` and keeps the row. Deleting the API key keeps the row.
12. Integration, 100,000 rows of one key and 100,000 of another: `EXPLAIN` of the page query, of the page query with `outcome: "rate_limited"`, and of the cleanup query (T4) -> each uses an index, no `Seq Scan`. Follow `delivery-indexes.integration.test.ts` of webhooks. Write the measured bytes per row in the PR.
13. Two copies of the module -> one buffer.
14. `CALL_LOG_RETENTION_DAYS` missing or blank -> `30`; `365` -> `365`; `0`, `366` and `abc` -> the startup report names the variable.
15. `recordCall` when `write` throws synchronously -> does not throw.

### Mutations to kill

- `flush` started by `settled()` -> 7.
- The retry repeats all rows, or never happens -> 5.
- The exit or the inner scope removed -> 9. Rows grouped under the first organization -> 8.
- `skipDuplicates` or the fixed `id` removed -> 10.
- `401` or `422` moved to another group -> 1.
- The pattern of the correlation id widened or not anchored -> 2.
- The buffer cap removed -> 6.

Done when: behaviors pass, `npm run gato -- doctor --files` is clean, and no production code calls `recordCall` yet.

How to verify yourself: `npx vitest run src/shared/lib/call-log packages/env`; then `npm run test:integration -- call-log`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T4. Call log: merged refusals, cleanup, shutdown

**Branch:** `feat/api-limits-t4-upkeep` · Depends on: T2, T3, the tenant guard on `main` · Status: done · Who: senior · Estimate: 2 days

Why: a broken client can send thousands of refused calls a minute, and the table must not grow with them or without end. Spec D6, D7; C3.

Versions: none (integration branch).

Seams, in `src/shared/lib/call-log/`:

- `merge-refusals.ts`: `createRefusalMerger(now?: () => number)` with `accept(row: CallRow): CallRow | null` (the row to write now, or `null` when it was added up), `due(): CallRow[]` and `drain(): CallRow[]`. The key is credential type, credential id, operation, outcome and reason. A minute starts with the first refusal. The merged row has a new `id`, the sum as `count`, and the `createdAt` and `correlationId` of the last refusal. Only records with `refusal: true` go through it: a `403` from a handler is always its own row.
- `cleanup.ts`: `cleanUpCallLog(input: { now: Date; retentionDays: number }): Promise<number>`: `prisma.apiCallLog.deleteMany({ where: { createdAt: { lt } }, limit })` through `deleteInBatches` (T2), 5,000 rows a batch, at most 30 seconds, in `withoutTenantScope("call log: rows past the retention period", …)`. It starts after a flush, at most once an hour per process, one at a time. `settled()` does not wait for it.
- `shutdown.ts`: `flushCallLogOnShutdown(timeoutMs: number): Promise<void>`: drains the merger and writes. It must not import Prisma: it reads the buffer from `globalThis`, and does nothing when there is none.
- `src/instrumentation.ts`: a step `flushCallLog` **before** `flushLogSinks`, with `CALL_LOG_FLUSH_TIMEOUT_MS = 2000`.

Measured on 1,000,000 rows: a cleanup with nothing to delete takes 0.02 ms, an hour of expired rows 1.8 ms, and a full batch of 5,000 up to 36 ms. The `Seq Scan` that T3's tester saw appears only when many rows are expired in a small table, so the `deleteMany` above stays. Do not check first with `findFirst`: it reads the whole table.

The merge key also has the organization. The merger is on `globalThis` next to the buffer, because `shutdown.ts` can reach only that. `gato/modules/core.json` lists the `src/__tests__/instrumentation*` files one by one, so the new one goes there.

### Behaviors

1. 1,000 refusals with the same key in one minute -> one row at once with `count: 1`, and one row when the minute ends with `count: 999`. The sum is 1,000.
2. One refusal in a minute -> one row, no merged row. A refusal at 60,000 ms -> a new first row.
3. Another credential, operation, outcome or reason -> its own first row each.
4. Two calls with `refusal: false` and outcome `denied` -> two rows.
5. The merged row of refusals at 0, 10,000 and 20,000 ms -> `count: 2`, `createdAt` at 20,000 ms, `durationMs: null`.
6. Integration, retention 30 days, now `2027-02-15T12:00:00.000Z`: a row of `2027-01-16T11:59:59.999Z` -> deleted; of `2027-01-16T12:00:00.000Z` -> kept. The same for A and B.
7. 12,000 old rows -> three batches, all gone. A batch that takes 30 seconds -> no second batch.
8. Two flushes within an hour -> one cleanup; a flush 3,600,000 ms later -> a second one. A cleanup still running -> no second one.
9. A failing cleanup -> `[CALL LOG] Cleanup failed` with the error name only, the flush still counts as written, and the next try is an hour later.
10. Shutdown with 5 waiting rows and a merged count of 7 -> 6 rows written before `flushLogSinks` runs. With a database that hangs -> the step ends after 2,000 ms and `flushLogSinks` still runs. With no calls -> no Prisma client is created.
11. The step names in order -> `["flushCallLog", "flushLogSinks", "flushTelemetry"]`.

### Mutations to kill

- `reason` or `operation` dropped from the key -> 3.
- The merged count includes the first row, or misses the last -> 1.
- `lt` changed to `lte` -> 6. The hourly check or the time limit removed -> 7, 8.
- Handler refusals merged -> 4.
- The step placed after the log sinks, or without its own limit -> 10, 11.

Done when: behaviors pass and the existing `instrumentation*.test.ts` files pass.

How to verify yourself: `npm run build`, start `node .next/standalone/server.js` with your own database, call `recordCall` from a scratch route, press Ctrl+C within a second and count the rows. Remove the route.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T5. `authenticateApiKey` applies the limits

**Branch:** `feat/api-limits-t5-authenticate` · Depends on: T1 · Status: done · Who: senior · Estimate: 2 days

Why: projects have endpoints that call `authenticateApiKey` by hand. When the function itself applies the limits, they are protected on the day of the upgrade. Spec D2, D3, D9, D10; C4, C5.

Versions: none (integration branch).

Seams:

- `src/features/api-keys/services/authenticate-api-key.ts`:
  - `ApiKeyAuthResult`: the failure gets `status: 401 | 403 | 429` and `error: … | "rate_limited"`. Nothing else changes, so existing handlers compile and pass the `429` on.
  - `export async function checkApiKey(request: Request, requiredScope: string, limits?: readonly RateLimitPolicy[]): Promise<ApiKeyCheck>`; `ApiKeyCheck { result: ApiKeyAuthResult; credential: { apiKeyId: string; organizationId: string } | null; quotas: readonly PolicyState[]; retryAfterSeconds: number | null }`. `authenticateApiKey` returns `(await checkApiKey(request, scope)).result`.
- `src/features/api-keys/services/api-limits.ts` (new): `RateLimitPolicy { name: string; max: number }` (always 60 seconds), `PolicyState extends RateLimitPolicy { remaining: number; resetSeconds: number }`, `defaultPolicy(): RateLimitPolicy` from the environment, `consumePolicies(apiKeyId, policies)`. `default` first; the first policy that refuses stops the rest. Counter key: `credential:api_key:<key id>:<policy>`.
- `src/features/api-keys/services/failed-calls.ts` (new): `isAddressBlocked(address)`, `countFailedCall(address, reason)`. Rule: 60 failures in 60 seconds, counter key `address:<address>:api-key-failures`. The application log line has `{ address, reason, count }`, at most one a minute per address; `count` covers the failures since the last line. The map holds at most 10,000 addresses.
- `src/shared/lib/auth/client-address.ts` (new): `clientAddress(request: Request): string | null`, `getIP` from `better-auth/api` with `auth.options`, so sign-in and API trust the same proxies.
- `src/features/api-keys/services/last-used.ts` (new): one `UPDATE` a minute per key and process, on `globalThis`, at most 10,000 keys.
- `src/features/api-keys/env.ts`: `API_RATE_LIMIT_PER_MINUTE`, `boundedInteger({ min: 1, max: 100_000, fallback: 300 })`; the `transform` must return it too. In `gato/modules/api-keys.json` an optional variable with the example `300`, then `npm run gato -- generate`.

Changed since the plan was written:

- `isAddressBlocked(address)` also gives the seconds until the address is free, because T6 sends them in `Retry-After`: `Promise<number | null>` as `blockedAddressSeconds(address)`.
- `last-used.ts` only decides: `claimLastUsedUpdate(apiKeyId): boolean`. The `UPDATE` and its warning stay in `authenticate-api-key.ts`, so the `allowed` entry in `mutation-gate.json` keeps its file.
- Since T9b a limit of a route counts under `credential:api_key:<key id>:<module>:<name>`, and `checkApiKey` takes it as `{ module, limits }`. The default limit keeps its key.
- `boundedInteger` must be exported from `packages/env/src/index.ts`.

### Behaviors

Limit 3 a minute unless stated, key `key-1` of `org-a`, address `203.0.113.7`.

1. Four calls with a valid key -> three times `ok: true`, then `{ ok: false, status: 429, error: "rate_limited" }`; `checkApiKey` gives `retryAfterSeconds` between 1 and 60 and the credential `{ apiKeyId: "key-1", organizationId: "org-a" }`. Without the variable the 300th call passes and the 301st does not.
2. A revoked key, four calls -> `401 revoked` three times, then `429`. The same for `expired` and `403 scope`: they count.
3. `key-2` of the same organization after `key-1` is used up -> `ok: true`.
4. 60 calls with an unknown key -> `401 invalid` each. The 61st -> `429`, and `findUnique` was called 60 times. A **valid** key from that address -> `429`, no query. From `203.0.113.8` -> `ok: true`. After 60 seconds -> normal again.
5. 60 calls without a header -> `401 missing`, then `429`. 100 calls with a revoked key and a high limit -> the address is not blocked.
6. Extra policy `{ name: "export", max: 1 }`: the second call -> `429`, `quotas` are `default` with `remaining: 1` and `export` with `remaining: 0`. When `default` refuses, `export` is not counted.
7. `clientAddress` gives `null` -> 100 unknown keys get `401 invalid` each, and `[API] No trusted client address, the failure limit per address is off` is logged once.
8. `X-Forwarded-For: 203.0.113.7` -> that address. `1.1.1.1, 203.0.113.7` without trusted proxies, `NODE_ENV=production` -> `null`.
9. 25 failures in one minute -> one log line, `{ address: "203.0.113.7", reason: "invalid", count: 1 }`. The next failure after the minute -> one line with `count: 25`.
10. No log line and no Redis key of behaviors 1 to 9 contains the token, its first 24 characters or its hash.
11. Two accepted calls in a minute -> one `UPDATE` of `lastUsedAt`; the next one at 60,000 ms -> a second. A failing `UPDATE` -> the call still passes.
12. `API_RATE_LIMIT_PER_MINUTE=0`, `-1`, `1.5` or `abc` -> startup stops and names the variable. Blank -> `300`.
13. Integration, `REDIS_URL` set: two copies of the module, limit 10, 40 parallel calls -> exactly 10 accepted. Redis stopped -> calls are still answered, and each copy counts alone.
14. Integration: a key of A used up -> a key of B passes.
15. A blocked address -> `checkApiKey` gives `retryAfterSeconds` between 1 and 60; with the clock 33 seconds after the first failure -> `27`.

### Mutations to kill

- The limit checked after revocation -> 2. The address checked after the query -> 4.
- `revoked` or `scope` counted for the address -> 5.
- `isAddressBlocked(null)` using one shared counter -> 7.
- The key or its hash in a counter key or log line -> 10.
- `default` skipped when extra policies exist -> 6.
- The minute of `lastUsedAt` removed -> 11.

Done when: behaviors pass and `src/app/api/v1/organization/route.ts` is unchanged and answers `429`.

How to verify yourself: `npm run dev:local`, set `API_RATE_LIMIT_PER_MINUTE=3` in `.env`, create a key, call `curl -i -H "Authorization: Bearer <key>" localhost:3000/api/v1/organization` four times.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T5b. Fixes from the review of T1 to T5

**Branch:** `feat/api-limits-review-fixes` · Depends on: T4, T5 · Status: done · Who: senior · Estimate: 1 day

Why: the review found three medium and seven low problems. This task fixes all but one: the retry of a failed write still follows at once (after launch).

Versions: none (integration branch).

Seams:

- `src/shared/lib/call-log/buffer.ts`, `shutdown.ts`, `index.ts`; `src/shared/lib/rate-limit/shared-limiter.ts`, `memory-limiter.ts`; `src/features/api-keys/services/failed-calls.ts`, `last-used.ts`.
- `src/shared/lib/call-log/delete-organization-calls.ts` (new): `deleteOrganizationCalls(organizationId: string): Promise<void>`, 5,000 rows a statement with `deleteInBatches`, no time limit. Called from `beforeDeleteOrganization` in `organizationHooks` of `src/shared/lib/auth/index.ts`, before a hook of the project or a module if there is one.
- `CallLogBuffer` gets `held(): number`: the calls that are waiting, being written, or dropped and not reported yet.
- `docs/self-hosting.md`: the nginx example sets `X-Forwarded-For` to `$remote_addr`, with one sentence that says why. `.env.example`: Redis is also for the API limits.

### Behaviors

1. 250 `add` while the first write (100 rows) hangs, then it ends -> the second `write` gets all 150 rows in one call. 10,000 rows held -> two writes in total: 100 and 9,900. (Replaces the batches of 100 behind T3 behavior 4.) Rows that wait when a write ends are written at once, also fewer than 100. With nothing being written, the 100th row or 1,000 ms still starts a write.
2. `flush()` while a write hangs resolves only when the rows that waited at that moment are written too. `settled()` of a row that waits behind a hanging write resolves after its own write.
3. `callLogSettled()` when the write never ends -> resolves after 2,000 ms, not earlier; the row stays held and is written when the database answers. When the write ends after 5 ms, it resolves then.
4. Shutdown with 3 rows and a write that never ends -> after `timeoutMs` one line `[CALL LOG] Rows dropped` with `{ count: 3 }`. When all rows are written in time -> no line.
5. A merged row with `count: 999` and a normal row, both lost -> `onDropped(1000)`. The same sum in `held()` and for rows refused by a full buffer. The cap still counts rows: 10,000.
6. `onDropped` throws -> the next `add` is written, `flush()` resolves, no unhandled rejection.
7. `getClient()` takes 300 ms and Redis answers at once, `waitMs: 100` -> the state from Redis, `onError` is not called. `getClient()` never resolves -> the memory answers after 2,000 ms and `onError` is called once. A client that does not answer within 100 ms -> memory, as before. Without `waitMs` nothing changes for sign-in.
8. `memory-limiter`, the failure log and `lastUsedAt`: the system clock goes back one hour after a block -> the block still ends after at most 60 seconds, and the log line and the write come after their minute.
9. Failed calls without an address: `countFailedCall(null, "invalid")` 3 times in a minute, then once after it -> two lines `[API] Calls without a valid key`, `{ address: null, reason: "invalid", count: 1 }` and `{ address: null, reason: "invalid", count: 3 }`. No counter is touched and the call is not blocked.
10. Integration, `MULTI_ORG=true`: an owner deletes an organization with 12,001 rows through better-auth -> the rows go in 3 statements of at most 5,000 before the first member is deleted, no row of another organization goes, and the organization is gone. The batch delete fails -> the organization, its members and invitations are all still there.

### Mutations to kill

- Waiting rows written in pieces of 100 -> 1. The limit in `callLogSettled` removed -> 3.
- `held` without the dropped rows, or rows counted instead of `count` -> 4, 5.
- The `organizationId` filter or the batch limit removed, the hook called after the delete -> 10.
- A shared counter for a missing address -> 9.

Done when: behaviors pass. Tests of T1 to T5 change only where behaviors 1, 7, 8 and 9 replace the old rule.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T6. `apiKeyRoute`

**Branch:** `feat/api-limits-t6-route` · Depends on: T3, T5, the tenant guard on `main` · Status: done · Who: senior · Estimate: 2.5 days

Why: a handler should not have to remember five steps. One wrapper checks the module and the key, sets the organization scope and the headers, and records the call. Spec D10, D11; C2, C8, C12.

Versions: none (integration branch).

Seams:

- `src/features/api-keys/services/api-key-route.ts` (new):
  - `ApiKeyRouteOptions { module: string; scope: string; operation: string; limits?: readonly RateLimitPolicy[] }`.
  - `ApiKeyRouteInput<P> { request: Request; context: ApiKeyContext; params: P; correlationId: string }`.
  - `apiKeyRoute<P = Record<string, never>>(options: ApiKeyRouteOptions, handler: (input: ApiKeyRouteInput<P>) => Response | Promise<Response>): (request: Request, route?: { params: Promise<P> }) => Promise<Response>`.
  - It checks the policy names and the operation when it is created, and reads nothing else then.
- `src/features/api-keys/services/rate-limit-headers.ts` (new): `rateLimitHeaders(quotas: readonly PolicyState[]): Record<string, string>`.
- `CONTEXT_SOURCES` in `scripts/lib/architecture/organization-entrypoints.ts` also gets `checkApiKey`.
- `src/app/api/v1/organization/route.ts`: `export const GET = apiKeyRoute({ module: "api-keys", scope: "organization:read", operation: "organization.read" }, …)`. The tenant guard's own wrapper in this file goes away.
- `scripts/lib/architecture/module-entry-points.ts`: a method exported as `apiKeyRoute({ module: "<owner>", … }, …)`, imported from `@/features/api-keys/services/api-key-route`, is guarded. `module` must be a literal or a local constant equal to the owner, as for the other guards.
- `scripts/lib/architecture/organization-entrypoints.ts` (tenant guard): the same call counts as running in the scope.

Quota headers go on every answer after the key was accepted or was over its limit, and on `403 scope`. A `401` and a `429` per address have none; the latter has `Retry-After`.

### Behaviors

Limit 300. The record is what `recordCall` receives.

1. A valid call -> `200`, the handler's body, `Cache-Control: no-store`, `RateLimit-Policy: "default";q=300;w=60`, `RateLimit: "default";a=299;w=60`, no `Retry-After`. One record: `{ organizationId: "org-a", credentialType: "api_key", credentialId: "key-1", userId: null, operation: "organization.read", method: "GET", status: 200, outcome: "ok", reason: null, durationMs: 12, correlationId: "0190a000-0000-7000-8000-000000000001", refusal: false }` with a clock that moves 12 ms in the handler.
2. Over the limit, 27 seconds left -> `429`, body `{"error":"rate_limited"}`, `Retry-After: 27`, `RateLimit: "default";a=0;w=27`, `Cache-Control: no-store`. The handler is not called. The record has `status: 429`, `outcome: "rate_limited"`, `durationMs: null`, `refusal: true`.
3. A revoked key -> `401`, `{"error":"revoked"}`, no quota headers; record `denied`, `reason: "revoked"`, `refusal: true`. `expired` the same. A missing scope -> `403`, `{"error":"scope"}`, with quota headers and `reason: "scope"`.
4. No key, an unknown key, a blocked address -> `401`, `401`, `429` with `Retry-After`; no quota headers; **no record**.
5. The handler throws `new Error("password=abc")` -> `500`, `{"error":"internal"}`; record `error` with `status: 500`; one log line `[API] Handler failed` with `operation`, `apiKeyId`, `organizationId`, `correlationId` and the error. The response and the record do not contain `password`.
6. The handler returns `404` -> passed on, record `failed`; `422` -> `invalid_input`; `403` -> `denied` with `refusal: false` and `reason: null`; `204` -> `204` with an empty body, record `ok`.
7. The handler sets `Cache-Control: public` -> the answer has `no-store`. It returns `Response.redirect("https://example.com/")`, whose headers are read-only -> `302` with the quota headers, no error.
8. Two policies -> `RateLimit-Policy: "default";q=300;w=60, "export";q=5;w=60` and `RateLimit: "default";a=299;w=60, "export";a=4;w=60`.
9. `api-keys` disabled, or the named module disabled -> `404`, empty body, `no-store`; no key check, no count, no record.
10. In the handler `currentRequestOrganization()` is `"org-a"`; a query for `org-b` in mode `"error"` -> `500 internal`, and nothing of B in the answer.
11. `params` of `/api/v1/deliveries/[id]` -> the handler gets `{ id: "7" }`. Called with one argument -> `{}`.
12. Policy name `Export` or `default` -> throws the text from "Messages" when the route is created. Operation `Deliveries` -> the same.
13. Creating a route with `DATABASE_URL`, `REDIS_URL` and `API_KEY_PEPPER` unset -> no error.
14. `after` is called once per call that made a record, and its callback starts no write (T3 behavior 7). `after` throws -> the answer is still sent.
15. Integration, property test: a random query string, header `x-test`, JSON body and key -> no column of the stored row contains any of them.
16. Integration: keys of A and B call at the same time, 20 calls each -> 20 rows with A's organization and key, 20 with B's.
17. Finder: `export const GET = apiKeyRoute({ module: "billing", … }, …)` in billing's route -> `[]`. With `module: "reports"`, with `apiKeyRoute` from another path, or with a computed `module` -> `["src/app/api/billing/route.ts#GET"]`. The tenant guard's finder -> `[]` for the first.
18. The database fails during the key check -> `500`, `{"error":"internal"}`, `no-store`, no quota headers. The handler is not called and there is no record. One log line `[API] Key check failed` with `operation`, `correlationId` and the error. The answer does not contain the error's text.
19. Two policies named `export` -> throws the text from "Messages" when the route is created.
20. Every answer except the `404` of a disabled module has the header `x-correlation-id` with the id from the record: the caller's id when it is accepted, a new UUID when it is missing or refused (an API key sent as the id does not come back). A handler that sets `x-correlation-id` itself does not win.
21. Finder: an entry point that calls `checkApiKey` and queries outside the organization scope is reported, as one that calls `authenticateApiKey` is.

### Mutations to kill

- `runInRequestOrganization` removed -> 10. The module check removed or after the key check -> 9.
- A record for `invalid` -> 4. `refusal` always true or false -> 3, 6.
- The error message in the answer -> 5. `no-store` only when missing -> 7.
- `Retry-After` missing for a blocked address -> 4.
- The URL or a header value in the record -> 15.
- The finder ignores the import path or the module name -> 17.
- The key check outside the `try` -> 18. The header set before the handler's headers -> 20.

Done when: behaviors pass, `npm run build` accepts the route types, and `e2e/production-bypass.spec.ts` is green.

How to verify yourself: `npm run dev:local`, call the endpoint with `curl -i`, then look at `SELECT operation, outcome, count FROM api_call_logs`.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:e2e`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-security-review` skills.

## T6b. Fixes from the review of `apiKeyRoute`

**Branch:** `feat/api-limits-t6-route` · Depends on: T6 · Status: done · Who: senior · Estimate: 0.5 day

Why: Prisma prints every argument in the message of a validation error, so a body or a key hash can reach the log. The logger must stop that for the whole app, not one route.

Seams: the error redaction in `src/shared/lib/logger.ts` and `src/shared/lib/redaction/redact.ts` (errors inside objects and lists); `assertPolicyNames` in `api-key-route.ts`; `scripts/lib/architecture/module-entry-points.ts` and `organization-entrypoints.ts`.

### Behaviors

1. A `PrismaClientValidationError` (recognised by its `name`, so the logger does not import Prisma) with the message "Invalid `prisma.apiKey.findUnique()` invocation:\n\n{\n where: {\n keyHash: \"abc123\"\n }\n}\n\nUnknown argument `keyHash`." -> the logged message is "Invalid `prisma.apiKey.findUnique()` invocation: Unknown argument `keyHash`."; `abc123` is in neither the message nor the stack. The stack keeps its `at` lines. The same for an error in `cause`.
2. Such an error whose message has another shape (a reason that is not a known sentence, or whose quoted name is not an identifier, because Prisma can print a value or a key of the body there) -> the message `Prisma validation error, details removed`.
3. Every other error, also other Prisma errors -> unchanged.
4. A policy with `max` of `0`, `-1`, `1.5`, `NaN` or `Infinity` -> `apiKeyRoute: policy "export" needs a whole number above 0 as max` when the route is created. `1` is accepted.
5. Module finder: `apiKeyRoute({ module: "billing", ...shared }, …)` and `defineCommand({ module: "billing", ...shared })` -> reported, because the spread can replace `module`. With the spread before `module` -> `[]`.

### Mutations to kill

- The stack or `cause` left out -> 1. The shape check removed -> 2.
- Only `NaN` or only `0` refused -> 4. The order of the spread ignored -> 5.

Done when: behaviors pass.

## T7. A test for forgotten routes

**Branch:** `feat/api-limits-t7-guard` · Depends on: T6 · Status: done · Who: senior with junior pairing · Estimate: 1.5 days

Why: today a route without `authenticateApiKey` is public, and only convention stops it (ADR-43). A test names the file. Spec D10; C9.

Versions: none (integration branch).

Seams:

- `scripts/lib/architecture/api-key-routes.ts` (new): `findUnwrappedApiRoutes(input: { files: ReadonlyMap<string, string>; exceptions: ReadonlyMap<string, string>; apiKeysInstalled: boolean }): string[]`. It reads the syntax tree and gets no test files. Two rules: a file under `src/app/api/` must not import `authenticateApiKey` or `checkApiKey` from the `api-keys` module; every method exported by a route under `src/app/api/v1/` must be an `apiKeyRoute` call. `operation` must be a string literal, so no caller's value can become an operation.
- `src/__tests__/architecture/api-routes-use-the-wrapper.test.ts` (new; `gato/modules/core.json` already ships the folder and `scripts/**`).
- `api-routes.project.json` in a project's root, optional: `{ "withoutApiKeyRoute": { "<path>#<METHOD>": "<reason>" } }`, like `command-events.project.json` of webhooks. Add the name to `OPTIONAL_COMPANION_FILES` in `scripts/lib/architecture/cited-paths.ts`.

### Behaviors

1. `src/app/api/v1/x/route.ts` with `export async function GET()` -> `["src/app/api/v1/x/route.ts#GET does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to api-routes.project.json."]`.
2. `GET` wrapped and `POST` not -> only `#POST`. `export { GET } from "./x"` -> `#GET`.
3. `src/app/api/report/route.ts` that imports `authenticateApiKey`, also under an alias -> `["src/app/api/report/route.ts imports authenticateApiKey. Use apiKeyRoute, which also records the call."]`. A type import of `ApiKeyContext` -> `[]`.
4. `operation: name` -> `["src/app/api/v1/x/route.ts#GET needs a string literal as operation"]`.
5. An exception with a reason -> `[]`. Empty reason -> `api-routes.project.json: withoutApiKeyRoute["src/app/api/v1/x/route.ts#GET"] needs a reason`. No longer needed -> `api-routes.project.json: withoutApiKeyRoute["src/app/api/v1/x/route.ts#GET"] is stale. Remove the entry.`
6. `apiKeysInstalled: false` -> `[]` for all of the above.
7. `src/app/api/uploads/route.ts` (a session route outside `v1`) -> `[]`. The repository -> `[]`.
8. A route group is not part of the address: `src/app/api/(public)/v1/x/route.ts` and `src/app/(site)/api/v1/x/route.ts` serve `/api/v1/x`, so both rules check them. The message and the exception key keep the real path of the file.
9. An exception is for one method. It allows neither the import of the key check nor an `operation` that is not a literal.
10. The import rule looks at where the name comes from: it counts only from a module path inside `src/features/api-keys/` (`@/` or relative). `import { checkApiKey } from "@/features/partners/keys"`, from `./keys` next to the route, or from an npm package -> `[]`.
11. A parallel slot is not part of the address either. Next.js 16.5 serves `src/app/@s/api/v1/x/route.ts` and `src/app/api/@s/v1/x/route.ts` as `/api/v1/x`, so both rules check them, by their real path. Only a whole `@name` segment is a slot: `src/app/api/a@s/v1/x/route.ts` -> `[]`.
12. A file in a `_private` folder is checked like any other, although Next.js does not serve it. No test.

Known limits, not checked: dynamic segments that match `api` or `v1` (`src/app/api/[...path]/route.ts`), `src/pages/api`, `.js` and `.jsx` routes, rewrites, CommonJS exports, and a helper outside `api-keys` that re-exports the key check. The test catches a forgotten wrapper, not a deliberate way around it.

### Mutations to kill

- Only the first method checked -> 2. Aliases ignored -> 3.
- An exception accepted without a reason, or a stale one kept -> 5.
- `apiKeysInstalled` ignored -> 6.
- Route groups or slots kept in the address, or dropped from inside a segment -> 8, 11.
- An exception that also silences the `operation` finding -> 9. The source of the import ignored -> 10.

Done when: behaviors pass here and in the assembled project of the "Assemble" CI job.

How to verify yourself: put `export async function POST() { return new Response(); }` in the organization route, run the test, see the message, remove it.

Gates: `npm run verify`; `npm run test:mutation:task -- <files>`; the `gato-code-review` skill.

## T8. Activity page and list columns

**Branch:** `feat/api-limits-t8-activity` · Depends on: T2, T3, the tenant guard on `main` · Status: done · Who: junior with senior pairing · Estimate: 3 days

Why: this is what the customer sees: which key called what, when, and whether it hit its limit. Spec D7, D8, D12. The task creates its own rows, so it does not wait for T6.

Versions: none (integration branch).

Seams:

- `src/features/api-keys/services/queries/call-log-queries.ts` (new, `server-only`). Each function calls `requireModuleAccess("api-keys")` and queries inside `runInRequestOrganization(context, …)`, with `organizationId`, `credentialType: "api_key"` and `createdAt` not older than the retention period in the filter:
  - `listApiKeyUsageQuery(): Promise<Record<string, { calls: number; limited: boolean }>>`: the last 24 hours, `groupBy` credential and outcome, **sum of `count`**, not the number of rows.
  - `getApiKeyActivityQuery(id: unknown): Promise<{ name: string | null } | null>`: `name: null` for a deleted key that still has rows, `null` for "not found".
  - `listApiKeyCallsQuery(input: { apiKeyId: unknown; outcome?: unknown; cursor?: unknown }): Promise<LogPage<ApiKeyCallRow>>`: 50 rows, newest first by `createdAt`, then `id`. Check that the cursor row is in this list before using it, as `isInList` in the webhooks `delivery-queries.ts`: Prisma finds a cursor by id alone.
- `src/features/api-keys/contracts/call-log.schemas.ts` and `call-log.types.ts` (new). `ApiKeyCallRow` has no `organizationId`, `userId` or `correlationId`.
- `src/app/[locale]/(app)/api-keys/[id]/page.tsx` (new): `requireModuleAccess("api-keys")`, `notFound()`, an inline server action for "Load older" that calls the query again. The query checks access itself, because an action is a public endpoint.
- `src/features/api-keys/components/`: `api-key-activity.tsx`, `api-key-call-columns.tsx` (cell functions outside the builder, for the reason in the webhooks `delivery-columns.tsx`), `outcome-filter.tsx` (writes `?outcome=`). `api-key-columns.tsx` gets the calls column, the badge and the "Activity" link; `api-keys-manager.tsx` gets `usage`.
- The two i18n files, with the texts above.

Reading needs no service-mode confirmation, because nothing is changed. The page works in service mode for the entered organization and during impersonation, and the link stays active when "Revoke" is not.

### Behaviors

Integration with organizations A and B, now `2027-02-15T12:00:00.000Z`.

1. Key `a1`: rows with `count` 1 and `ok`, 1 and `rate_limited`, 40 and `rate_limited`, all an hour old -> `{ calls: 42, limited: true }`. A row of 25 hours ago is not counted. A key without rows is not in the result.
2. Rows of B -> never in A's result, not in the sums either.
3. `getApiKeyActivityQuery`: own key -> its name; own deleted key with rows -> `{ name: null }`; deleted without rows, B's key, an unknown id, `"abc"` -> `null`, and the page answers `404`.
4. 51 rows -> 50 and a cursor; the second page -> 1 row and `null`. Two rows with the same `createdAt` -> each appears once.
5. A cursor from B, or from another key of A -> `{ items: [], nextCursor: null }`.
6. `outcome: "denied"` -> only those rows, also on the second page. `outcome: "x"` -> no filter.
7. Retention 30 days: a row of 31 days ago that was not cleaned up yet -> not shown.
8. A `member` -> `requireModuleAccess` refuses the page, all three queries and the action. A signed-out caller -> the sign-in page. `api-keys` disabled -> refused.
9. A superadmin in service mode in B -> sees B's calls, no dialog. During impersonation of an owner of A -> A's calls; "Revoke" is off, "Activity" works.
10. UI, en, timezone `Europe/Warsaw`: a row of `2027-02-15T11:00:00.000Z` -> 12:00; outcome `Denied (revoked key)`; a merged row -> `Over the limit × 40`; `durationMs: null` -> `-`; `12` -> `12 ms`.
11. The heading is `Activity: CRM`; for a deleted key `Activity: Deleted key`. The text is `Limit: 300 calls per minute. Entries are kept for 30 days.`; in Polish `Limit wywołań na minutę: 300. Wpisy przechowujemy przez 30 dni.`
12. No rows -> `No calls in this period.` and no "Load older". A failed "Load older" -> the existing connection message, and the rows stay.
13. The key list: `42` with the badge `Limited`; a key without calls -> `0` and no badge.

### Mutations to kill

- `organizationId` or `credentialId` dropped from any filter -> 2, 3, 5.
- `_sum` replaced by `_count` -> 1. The cursor check removed -> 5.
- `requireModuleAccess` removed from a query -> 8. The retention filter removed -> 7.
- `id` dropped from the sort -> 4.

Done when: behaviors pass, screenshots (light and dark, desktop and mobile, English) are in the PR, and the list query over 1,000,000 rows in 10 keys is measured and written in the PR (open question 2).

How to verify yourself: `npm run dev:local`, insert a few rows with `npx prisma studio`, open `/api-keys`, then "Activity", filter and load older. Sign in as a member and open the same address.

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- <files>`; the `gato-code-review` and `gato-ui-screenshots` skills.

## T8b. Fixes from the review of the activity page

**Branch:** `feat/api-limits-t8-activity` · Depends on: T8 · Status: done · Who: mid · Estimate: 0.5 day

Why: the page where keys are revoked must work when the call log does not.

Seams: `src/app/[locale]/(app)/api-keys/page.tsx`, `api-keys-manager.tsx`, `api-key-columns.tsx`, `api-key-activity.tsx`, `api-key-calls.tsx`, `outcome-filter.tsx`, `i18n/{en,pl}.json`, and `src/components/ui/data-table.tsx` (an optional accessible name). `usage: ApiKeyUsageById | null`.

### Behaviors

1. The sum of calls fails -> the key list is shown, every "Calls (24 h)" cell is `-` without a badge, and one line `[API] Call counts failed` is logged with the error's name only. A failure of the key list itself is still an error. An error of access (redirect, `notFound`) is never swallowed.
2. The sum takes longer than 2,000 ms -> the list is shown with `-`, and the line of behavior 1 is logged with the name `TimeoutError`. A sum that fails later causes no second line and no unhandled rejection. A sum after 1,999 ms is shown.
3. Sorting by calls with `usage: null` changes nothing and does not fail.
4. No rows with a filter -> "No calls with this outcome." / "Brak wywołań z tym wynikiem."; without a filter the text stays.
5. While a new filter loads, the list has `aria-busy="true"` and the filter stays usable; afterwards it has not.
6. The table has the accessible name "Calls" / "Wywołania". The link of a key has the accessible name "Activity: CRM integration" / "Aktywność: CRM integration".

7. Mutation gaps of T8: "Load older" pressed with the keyboard, and the last page arrives -> the time of the first new call has the focus; when the focus moved elsewhere before the answer, it stays there. No calls -> no Columns button. The Columns panel lists every column of the activity table by its name.

### Mutations to kill

- `catch` around the key list too, or around the access check -> 1. The time limit removed -> 2. The filter ignored in the empty text -> 4.

Known gap, also in webhooks: focus is lost after the last "Load older" when the Time column is hidden (after launch).

Done when: behaviors pass, with new screenshots of the changed states.

## T9. ADR, instructions, MCP spec

**Branch:** `docs/api-limits-t9-adr` · Depends on: T4, T7, T8 · Status: done · Who: junior with senior review · Estimate: 1.5 days

Why: people and agents follow these files. ADR-43 still says that rate limiting was rejected.

Versions: none (integration branch).

Seams:

- `docs/adrs/<next free number>-…md` and `docs/adrs/README.md`: the limiter, the log, the wrapper, what is never stored, the cost of a crash, and C2, C3, C6, C7.
- Amendments: ADR-43 (limits, the wrapper, the test instead of "convention only"), ADR-89 (new file paths, the wait and pause of the API limiter). `docs/lessons/better-auth-rate-limit-custom-storage-needs-an-atomic-consume.md`: the new path.
- `AGENTS.md`: the router row "API keys" and one rule: an endpoint for a key is `apiKeyRoute`. The file has a limit of 31,744 bytes (30,089 used on `c61cc6b5`, before webhooks and the tenant guard), so replace text. Do not run prettier on it.
- `.agents/skills/gato-new-module/SKILL.md` (an endpoint example), `gato-code-review/SKILL.md` and `gato-security-review/SKILL.md` (the "never stored" list; an operation is a literal).
- `docs/self-hosting.md`, "Replicas and the auth rate limit" and "Client IP behind a proxy": the API uses the same rules; without Redis N instances allow N times the limit; without a trusted address the limit per address is off; the two new variables.
- `docs/specs/2026-11-28-mcp-module.md`: the list "Edits to the MCP spec" in our spec, and the answer to open question 1.

### Behaviors

1. `npx vitest run src/__tests__/architecture` -> green, including the size limit and cited paths.
2. `grep -rn "auth/rate-limit-storage\|auth/memory-rate-limit-storage" docs/adrs docs/lessons .agents AGENTS.md` -> only the ADR amendment that names the move.
3. `grep -n "MCP_AUDIT_RETENTION_DAYS\|argKeys\|mcp.tool_called" docs/specs/2026-11-28-mcp-module.md` -> nothing, or only lines that say it was replaced.

### Mutations to kill

- None: no code changes.

Done when: behaviors pass, and a reader who did not take part can write an endpoint from `AGENTS.md` and the skill alone.

How to verify yourself: `npm run verify`.

Gates: `npm run verify`; the `gato-code-review` skill.

## T9b. A limit counts per module, and no filter that finds nothing

**Branch:** `feat/api-key-limits` · Depends on: T6, T8 · Status: done

Why: found while the public docs were written. The counter of a route's own limit is `<key>:<name>`, so two modules that both call their limit `export` use up each other's calls, with different numbers. And the activity page of a key offers "Change denied", which no call with an API key ever gets.

Seams: `consumePolicies` in `src/features/api-keys/services/api-limits.ts` and its callers; `src/features/api-keys/components/outcome-filter.tsx`; ADR-112 and the endpoint section of the `gato-new-module` skill.

### Behaviors

1. Routes of modules `invoices` (`limits: [{ name: "export", max: 5 }]`) and `reports` (`limits: [{ name: "export", max: 2 }]`), one key: 2 calls to `reports` use up its limit, the third gets `429`; `invoices` still has 5 calls. The other way round too.
2. Two routes of `invoices` with the same limit name share one count: 3 calls to the first and 2 to the second use up 5.
3. The default limit stays one count for the whole key, over all modules.
4. The headers do not change: the policy is still called `"export"`, without the module.
5. The outcome filter of the activity page has every outcome except `mutation_denied`. `?outcome=mutation_denied` in the address is handled as before. The label stays, because a row can still show it.

### Mutations to kill

- The module is missing from the counter key -> 1. The module is part of the default counter -> 3. The module appears in a header -> 4.

## T10. Versions, load check, reviews, PR to `main`

**Branch:** `chore/api-limits-t10-release` · Depends on: T1 to T9 · Status: todo · Who: senior · Estimate: 1 day

Why: an integration branch bumps versions once (ADR-87), and the spec has numbers that nobody has checked in the real app.

Versions: see "Versions".

Seams: the manifests in "Versions". The PR description is the release note. In this order: **keys that make more than 300 calls a minute now get `429`**, and `API_RATE_LIMIT_PER_MINUTE` raises it; run `npx prisma migrate dev --name api_call_log`; `npm test` fails for own routes under `/api/v1` until they use `apiKeyRoute` or have a reason in `api-routes.project.json`; the two variables; the call log and its page.

### Behaviors

1. `npm run gato -- generate` -> no diff; `npm run gato -- doctor --files` -> clean.
2. A project of the previous release updated to the branch (`scripts/gato/ci/update-previous-release.sh`) -> `npm run verify` green. Then add a hand-written route that calls `authenticateApiKey` -> it answers `429` over the limit, and the T7 test names it.
3. Load check on the production build with Redis, `DATABASE_POOL_MAX=10`: 10 keys of two organizations, 40 calls a second in total for 60 seconds (240 a minute per key, under the limit) -> no lost row, no `5xx`; median and 95th percentile are written in the PR next to the same run on `main`.
4. The same with Redis stopped after 30 seconds -> no `5xx`; at most one slow call (about 100 ms) per 5 seconds and process. (Measured on 2026-12-23: 8 to 15 slow calls of 110 to 230 ms per 5 seconds at 40 calls a second. Accepted and written in ADR-112.)
5. 1,000 calls in a few seconds with one key and the limit 300 -> 300 rows `ok`, at most 2 rows `rate_limited` a minute per process, and the sum of `count` is 1,000 (all calls in one window).
6. The `gato-security-review` skill on the whole branch -> no open finding of severity high or critical.

### Mutations to kill

- None (release task); `npm run test:mutation:gate` passes on the merged reports.

Done when: the PR `feat/api-key-limits` -> `main` is open, checks are green and a human approves.

How to verify yourself: `npm run verify`; `npm run test:integration`; `npm run test:e2e`; `npm run test:mutation:gate`.

Gates: the four commands above; the `gato-code-review` and `gato-security-review` skills.

## T11. gatojs-docs

**Branch:** in `webamigos/gatojs-docs` · Depends on: T10 merged · Status: todo · Who: junior · Estimate: 1 day

Why: the API keys page still tells authors to call `authenticateApiKey` by hand.

Versions: none.

Content: the page `modules/api-keys` (`apiKeyRoute` with an example, extra policies, headers with `Retry-After` as the only promise and the draft named as revision 12, answers and codes, the activity page, what is never stored); the environment variables page; the upgrade note. Also: a handler returns its own `404` instead of calling `notFound()`.

### Behaviors

1. The docs build and its link check -> green.
2. The example pasted into a new project -> `npm run typecheck` and `npm test` pass.

### Mutations to kill

- None: documentation.

Done when: the pages are merged. How to verify yourself: follow the page in a new project and call the endpoint with `curl`. Gates: the checks of that repository.

## Risks

| Risk                                                | What happens                                                                                                                                                                                                                                                                                   | Where                            |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Redis fails or is slow                              | Calls pass. Each process counts in memory for 5 seconds, then tries Redis again. A caller waits at most 100 ms per command. The count starts from zero, so a key can get up to N times its limit for a short time                                                                              | T1 (9, 10), T5 (13)              |
| Redis connects slowly after a start                 | The first call can miss the 100 ms, so the first 5 seconds are counted in memory                                                                                                                                                                                                               | accepted, T10 (4)                |
| Parallel calls                                      | The limit per key is exact: one atomic script in Redis, one step in memory. The limit per address is not: it is read first and counted after the lookup, so calls already on their way pass. The excess is at most the number of parallel calls                                                | T1 (7), T5 (13)                  |
| The window edge                                     | Up to twice the limit around the edge of a minute. Accepted in D2                                                                                                                                                                                                                              | -                                |
| A key in the log                                    | The record is built from fixed fields, never from the request. The operation is a literal. The correlation id has a strict format                                                                                                                                                              | T3 (2), T5 (10), T6 (15), T7 (4) |
| Table size                                          | 30 days. About 93 MB for a key with 10,000 calls a day, about 4 GB for one at its limit all day (spec, three indexes; four take more). The operator can lower the days. After that the first cleanups delete for at most 30 seconds an hour, so a large table takes hours to shrink            | T3 (12), T4 (6 to 9)             |
| Load on the database                                | One lookup per call, as today. Fewer `lastUsedAt` updates. The log uses at most one connection of the pool for writing and one for the cleanup. A key over its limit still costs one lookup per call, because the key must be known first; a flood is the job of the proxy (spec, "Non-goals") | T3 (4), T10 (3)                  |
| Lost rows                                           | A crash loses about a second of rows, and the merged counts of up to a minute. A platform that pauses a process keeps the rows (C2) but can lose merged counts. With `NEXT_MANUAL_SIG_HANDLE` a normal stop loses them too                                                                     | T4 (10), ADR                     |
| Rows shown to the wrong organization                | The organization comes from the key record. Every read filters by organization and key, the guard checks it, and the tests use two organizations                                                                                                                                               | T3 (8, 9), T6 (16), T8 (2, 3, 5) |
| Service mode and impersonation                      | An API key has no session, so neither applies to a call. The page only reads: no confirmation. An impersonating administrator sees what the user sees                                                                                                                                          | T8 (9)                           |
| One broken client blocks others at the same address | For up to a minute, also valid keys. Accepted by the owner (spec question 4)                                                                                                                                                                                                                   | T5 (4)                           |
| Existing integrations get `429`                     | First line of the release note, one variable                                                                                                                                                                                                                                                   | T10                              |

## Versions

One bump, in T10, on top of `feat/external-services`.

| Package or module             | From           | To        | `requiresCore` | Why                                                                      |
| ----------------------------- | -------------- | --------- | -------------- | ------------------------------------------------------------------------ |
| core                          | 0.82.0         | 0.83.0    | -              | limiter, call log and its table, shared components, an architecture test |
| `api-keys`                    | 0.9.3          | 0.10.0    | `>=0.83.0`     | limits, `apiKeyRoute`, the activity page                                 |
| `webhooks`                    | 0.1.1          | 0.1.2     | `>=0.83.0`     | imports from shared code (T2)                                            |
| `@gatojs/env`                 | 0.9.0          | 0.10.0    | -              | `CALL_LOG_RETENTION_DAYS`, the export `boundedInteger`                   |
| other modules                 | -              | unchanged | unchanged      | no shipped file changed                                                  |
| `gatoFormat`                  | 24             | unchanged | -              | no generated file, region or state field changes shape                   |
| `gato-cli`, `create-gato-app` | 0.40.0, 0.6.13 | unchanged | -              | no change in these packages                                              |

## Not verified

- No code was run for this plan. Seams were read in the code; nothing was measured.
- `after()`, the buffer and the shutdown step together in a production build. T4 and T10 do it.
- Whether the production build really has several copies of these modules. State on `globalThis` is safe either way.
- `src/shared/lib/redis/client.ts` keeps its client in a module variable, so several copies would open several connections. This plan does not change that; T10 counts the connections in the load check.
- The tenant guard is only a plan today. If the name or signature of `runInRequestOrganization` changes, T3, T4, T6 and T8 follow it.
- The line numbers and paths of webhooks, which can still change before its merge.

## Open questions

The owner accepted every recommendation on 2026-12-22, including the `x-correlation-id` response header (T6).

1. [decided] Which correlation ids may a caller send (C6)? The MCP spec allows up to 128 letters, digits and `._:-`, which also fits an API key. Recommendation: only a UUID or 32 hexadecimal characters, for both. The cost: a client cannot send its own number such as `order-123`. Also return the id in the `x-correlation-id` response header, as MCP does, so a customer can quote it to support. T3 and T6 follow the first part; the header is one more line in T6 after a yes.
2. [decided] Should "Calls (24 h)" be exact for very busy keys? At the limit all day, 10 keys mean 4.3 million rows to add up each time the list opens. Recommendation: exact, and measure it in T8. If the list needs more than 300 ms, show "10,000+" above that number.
3. [decided] Should a call open a drawer with details, as in the webhook log? Recommendation: not in the first release. The table shows everything D8 lists. The drawer would only add the correlation id.
4. [decided] Does "Calls (24 h)" include refused calls? Recommendation: yes. A leaked, revoked key that is still in use should be visible in the list.
5. [decided] How does an administrator find the activity of a deleted key? The spec keeps its rows, but the list does not show the key, so only a saved link works. Recommendation: accept this for the first release, and advise in the docs to revoke a key instead of deleting it when its activity still matters.
