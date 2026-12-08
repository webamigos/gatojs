# Auth rate limit shared through Redis: plan

Source request: the owner (2026-12-06, ClickUp 86bd8u4vq), following the open question in [ADR-86](../adrs/86-a-projects-security-review-is-a-read-only-gatojs-aware-skill-run-on-demand-and-conditionally-by-gato-ship.md) ("Upstream defaults"): better-auth's rate limiter is in-process memory, so the limit multiplies per replica. Decision (option 2): when `REDIS_URL` is set, keep the counters in Redis; without it nothing changes. Base: `main` at `1253453f` (0.96.0). Task mode: strict (`npm run task:mode`; auth is security code).

Status: accepted
Decided by: owner, 2026-12-07

Integration branch: none

## Findings that shape the plan

- better-auth `1.7.27` has `rateLimit.customStorage`, but its shape is **not** `{ get, set }`. `BetterAuthRateLimitStorage` (`@better-auth/core/dist/types/init-options.d.mts`, line ~148) requires one atomic `consume(key, { window, max }): Promise<{ allowed: boolean; retryAfter: number | null }>`; the types say separate `get`/`set` storage is no longer accepted. `window` is in seconds.
- `rateLimit.storage` does accept `"secondary-storage"`, but it would need `secondaryStorage` for the whole auth instance, which also moves sessions. ADR-82: ban and revoke refuse with `secondaryStorage`. So `customStorage` only; `secondaryStorage` stays unset. When `customStorage` is set, `storage` is ignored.
- Defaults stay as ADR-86 records them (enabled in production only, 100 requests per 10 s, `/sign-in*` and similar 3 per 10 s). This plan changes where counters live, not the rules.
- Redis today: `ioredis` `6.1.0` is pinned in the root `package.json` and in `gato/modules/jobs.json` (jobs dependency); clients are created only in `src/features/jobs/runtime/connection.ts` (and the CLI doctor probe). `REDIS_URL` is a jobs-module env field (`src/features/jobs/env.ts`, required there); `redisUrl()` already exists in `packages/env/src/fragments.ts`. Core must not import the optional jobs module, so core gets its own small client.

## Decision on the Redis client

A core helper `src/shared/lib/redis/` creates one lazy `ioredis` client from `REDIS_URL` (optional in the core env schema, `redisUrl()` fragment, blank means unset). `ioredis` becomes a core dependency, pinned to the same exact version as jobs (`6.1.0`); it is imported dynamically only when `REDIS_URL` is set, so a project without Redis neither loads nor connects. The jobs module keeps its own connection code (different options: BullMQ needs `maxRetriesPerRequest: null`); merging the two is out of scope.

## Decisions of the owner (2026-12-07)

- **Redis error: fail open (decided).** Fail open: fail open to the in-process memory limiter for that request, plus a `logger.warn` at most once a minute. A Redis outage then costs the shared limit (back to per-replica) but never blocks sign-in; failing closed would turn a Redis outage into a total login outage. Fail closed is stricter against brute force during an outage. Behaviors 7 and 8 assume the recommendation.
- **Key prefix (decided):** `gato:rate-limit:`; not `JOBS_PREFIX` (core must not read a jobs setting). Shared Redis with `noeviction` is fine: every key has a TTL.
- **Versions (decided):** core module minor, next free at merge (0.61.0 is taken by the command error codes, so currently `0.62.0`); new optional env, new core dependency.

## Process per task

1. `test-writer` writes the tests from the Behaviors and shows the red run for the right reason.
2. The implementer makes them green with the tests locked.
3. `test-reviewer` runs its checklist and `npm run test:mutation:task -- <files>`; `npm run test:mutation:gate`.
4. Gates, as listed in each task.

## Messages and locale

No user-visible messages: better-auth's own `429` response and `Retry-After` header are unchanged. Log text is not i18n.

## Waves

| Wave | Tasks | Notes                                                                 |
| ---- | ----- | --------------------------------------------------------------------- |
| 1    | T1    | Core Redis helper and the `consume` store, tested alone               |
| 2    | T2    | Wire into `betterAuth`, env, docs; edits `src/shared/lib/auth/index.ts` |

## T1. Redis client helper and rate-limit store

**Branch:** `feat/auth-rate-limit-redis-store` · Depends on: none · Status: done

Versions: none until T2 (the single bump is in T2's PR; a task that adds a dependency and runs alone still ships with T2).

Seams:

- `src/shared/lib/redis/client.ts`: `getRedisClient(): Promise<Redis | null>` (null when `REDIS_URL` is unset; one shared instance; `lazyConnect`, `maxRetriesPerRequest: 1`, short `commandTimeout`).
- `src/shared/lib/auth/rate-limit-storage.ts`: `createRedisRateLimitStorage(options: { client: Pick<Redis, "eval">; prefix?: string; fallback: BetterAuthRateLimitStorage; onError?: (error: unknown) => void }): BetterAuthRateLimitStorage`.
- `src/shared/lib/auth/memory-rate-limit-storage.ts`: `createMemoryRateLimitStorage(now?: () => number): BetterAuthRateLimitStorage` (the fixed-window fallback with the same `consume` contract).
- `src/shared/lib/redis/consume.lua.ts`: the script as a string constant: `INCR`, `PEXPIRE` on the first hit, returns count and `PTTL` in one `EVAL` (atomic).
- `package.json`: `ioredis` `6.1.0` stays; `kit/modules` and core manifest list it as a core dependency.

### Behaviors

Window 10, max 3, key `203.0.113.7/sign-in/email`, Redis on port 6390 (integration):

1. Calls 1, 2, 3 -> each `{ allowed: true, retryAfter: null }`.
2. Call 4 immediately after -> `{ allowed: false, retryAfter: 10 }` (`retryAfter` is an integer from 1 to 10, here 10).
3. Stored Redis key after call 1 -> `gato:rate-limit:203.0.113.7/sign-in/email`, value `1`, TTL between 9 and 10 seconds.
4. After 10 s (real wait of 11 s, or `PEXPIRE` to 1 ms in the test) call 5 -> `{ allowed: true, retryAfter: null }` and the stored value is `1` again.
5. 10 parallel calls on one key with max 3 -> exactly 3 `allowed: true` and 7 `allowed: false`.
6. Two different keys (`203.0.113.7/sign-in/email`, `203.0.113.8/sign-in/email`), 3 calls each -> all 6 allowed (keys are independent).
7. `eval` rejects with `Error("ECONNREFUSED")` -> result comes from the memory fallback (`{ allowed: true, retryAfter: null }` for the first call), `onError` called once with that error.
8. `eval` rejects on every call, max 3, 4 calls -> calls 1-3 allowed, call 4 `{ allowed: false, retryAfter: 10 }` from the fallback (the fallback still limits).
9. `eval` resolves a malformed reply (`"x"`) -> treated as an error: fallback used, `onError` called.
10. `getRedisClient()` with `REDIS_URL` unset or `""` -> `null`, and `ioredis` is not imported (assert with a module mock that throws on import).
11. `getRedisClient()` called twice with `REDIS_URL=redis://localhost:6390` -> the same instance.
12. Memory store, window 10, max 3, fake clock: 3 allowed, 4th `{ allowed: false, retryAfter: 10 }`, clock +10 s, next `{ allowed: true, retryAfter: null }`.

### Mutations to kill

- `INCR` and `PEXPIRE` split into two non-atomic commands -> Behavior 5 (or a crash between them leaves a key with no TTL: Behavior 3 checks the TTL).
- Setting the TTL on every hit instead of the first -> Behavior 2 (`retryAfter` stays 10 after a wait) and Behavior 4.
- `count > max` changed to `>=` or `max + 1` -> Behaviors 1 and 2.
- `retryAfter` in milliseconds instead of seconds, or `null` when blocked -> Behavior 2.
- Window passed as seconds to `PEXPIRE` (no `* 1000`) -> Behavior 3 TTL.
- Dropping the key prefix or sharing one key for all clients -> Behaviors 3 and 6.
- Swallowing the error without calling the fallback (always allowed, or always blocked) -> Behaviors 7 and 8.
- Fallback created per call (counter resets) -> Behavior 8.
- `getRedisClient` creating a client per call -> Behavior 11; importing `ioredis` eagerly -> Behavior 10.

Gates: `npm run verify`; `npm run test:integration` with a real Redis on port 6390 (see DX); `gato-code-review` skill; `gato-security-review` skill (auth).

## T2. Wire into better-auth, env, docs

**Branch:** `feat/auth-rate-limit-redis` · Depends on: T1 · Status: todo

Versions: core module minor next free at merge (currently `0.62.0`; 0.61.0 is taken by the command error codes), bumped in `gato/modules/core.json`, `kit/modules/core.json` and `.gato/state.json`. The kit release version is not bumped by hand.

Seams:

- `src/shared/lib/auth/index.ts`: `rateLimit: { customStorage }` set only when `getRedisClient()` returns a client; no `secondaryStorage`, no `storage` key. The client resolves lazily, so `customStorage` is a thin wrapper whose `consume` awaits `getRedisClient()` per call and delegates to the Redis store or to the memory fallback.
- `src/env.ts`: `REDIS_URL` optional in the core schema (`redisUrl()` fragment, blank as unset). It must not conflict with the jobs field of the same name (same name, same fragment; jobs makes it required).
- `.env.example`, `.env.selfhost.example`: a `REDIS_URL` comment line outside the `gato:modules` regions, with the explanation that it enables the shared auth rate limit.
- `src/__tests__/architecture/auth-no-secondary-storage.test.ts`: reads `src/shared/lib/auth/index.ts` and asserts there is no `secondaryStorage` (ADR-82).

### Behaviors

1. `REDIS_URL` unset, production, 4 `POST /api/auth/sign-in/email` from one IP -> 4th is `429` with a `Retry-After` header (memory store, as before).
2. Two `auth` instances (two replicas) on the same `REDIS_URL=redis://localhost:6390`, 2 sign-in requests to the first and 2 to the second from one IP -> the 4th is `429` (before this change it passes; the limit no longer multiplies).
3. `REDIS_URL` set but Redis down -> sign-in requests are served (not `500`), the 4th from one IP is still `429` through the memory fallback.
4. `rateLimit.customStorage` is defined when `REDIS_URL` is set, and `auth.options.secondaryStorage` is `undefined` in both cases.
5. Ban a user, then revoke their sessions with `REDIS_URL` set -> both succeed (ADR-82 is not regressed).
6. `REDIS_URL=""` -> treated as unset; `REDIS_URL=http://x` -> env validation error `must be a redis:// or rediss:// URL`.
7. Not production (`NODE_ENV=development`) with `REDIS_URL` set -> rate limiting stays disabled (`enabled` default untouched).

### Mutations to kill

- Passing `secondaryStorage` instead of `customStorage` -> Behaviors 4 and 5 and the architecture test.
- Always using the memory store -> Behavior 2.
- Using the Redis store when `REDIS_URL` is unset (crash at import) -> Behavior 1.
- Forcing `rateLimit.enabled: true` -> Behavior 7.
- Removing the fallback wrapper (Redis error becomes `500`) -> Behavior 3.

### Docs (separate PRs per the milestone rule, listed here so they are not forgotten)

- gatojs-docs, deployment / scaling page: the app rate limit is per replica unless `REDIS_URL` is set; with `REDIS_URL`, the shared counter; failure behavior (fail open to memory) and the key prefix; that Redis is optional for core. Warn: several replicas without `REDIS_URL` multiply the limit by the replica count (3 sign-in attempts per 10 s per replica).
- gatojs-docs, `configuration/environment-variables`: `REDIS_URL` is no longer jobs-only.
- `docs/self-hosting.md`: replica section gets the same warning; Helm `deploy/helm/gatojs/README.md`: a note for `replicaCount > 1` (only with S3 storage today).
- ADR-89 (next free at merge, currently 89; ADR-88 is taken by the command error codes work): "the better-auth rate limit shares its counters through Redis when `REDIS_URL` is set". Supersedes nothing; amends the ADR-86 "Upstream defaults" question by link (ADR-86 is not edited, except adding "see ADR-89" if the owner wants). Enforcement: the architecture test and the integration test. The skill `gato-security-review` text about rate limiting is updated in the same PR if it asserts the memory store.
- Lesson in `docs/lessons/`: "better-auth 1.7 rate-limit `customStorage` needs an atomic `consume`, not `get`/`set`".

Gates: `npm run verify`; `npm run test:integration`; `npm run test:mutation:task -- src/shared/lib/auth/rate-limit-storage.ts,src/shared/lib/auth/memory-rate-limit-storage.ts,src/shared/lib/auth/index.ts`; `npm run test:mutation:gate`; `gato-code-review` and `gato-security-review` skills.

## Versions

Core module minor (next free at merge, currently `0.62.0`) once, in T2's PR (three files above); kit release by the bot. `ioredis` stays `6.1.0` exact (now also a core dependency; `gato/modules/jobs.json` keeps its entry).

## Developer experience

- `npm run dev:local` starts Redis only when the project has the `jobs` module. To try this feature a developer runs `docker compose up -d redis`, sets `REDIS_URL=redis://localhost:6379` in `.env` and `NODE_ENV=production`-like rate limiting (`next build && next start`, because limiting is off in development), then fires 4 sign-in requests with `curl` and sees the `429`. A second `next start -p 3001` on the same Redis shows the shared limit.
- Tests never touch port 6379: integration tests use a throw-away Redis on **6390**: `docker run --rm -d --name gato-redis-test -p 6390:6379 redis:7-alpine` and `INTEGRATION_REDIS_URL=redis://localhost:6390/15` (database index 15; the helper `src/test/integration/redis-url.ts` already parses the index). Tests refuse a URL whose port is `6379` and flush only their own `gato:rate-limit:` keys.
- Follow-up (not in this plan): a `dev:local` flag to start Redis without jobs.
