# ADR-89: The auth rate limit is shared through Redis when `REDIS_URL` is set

**Status:** Accepted
**Date:** 2026-12-08
**Decided by:** an agent with Patryk Omiotek (plan `docs/plans/2026-12-07-auth-rate-limit-redis.md`, confirmed by the owner on 2026-12-23)

## Context

better-auth rate limiting counts requests in process memory. With several replicas the effective limit is the configured limit times the number of replicas, so 3 sign-in attempts per 10 seconds become 3 per replica. ADR-82 keeps `secondaryStorage` unset, because it also stores sessions and would bring back the cookie-cache problem after a ban. ADR-86 records that the project does not set `rateLimit`.

## Decision

- **D1.** When `REDIS_URL` is set, `src/shared/lib/auth/index.ts` passes `rateLimit.customStorage`, never `secondaryStorage` and never `rateLimit.storage`. Unset or blank, nothing changes and the memory store stays.
- **D2.** The store consumes atomically: one Lua `EVAL` runs `INCR`, `PEXPIRE` on the first hit and `PTTL` (`src/shared/lib/rate-limit/redis-limiter.ts`). `get`/`set` is not used, because two replicas would race.
- **D3.** Keys are `gato:rate-limit:<key>` with the window as the TTL.
- **D4.** Redis failure fails open to one process-wide memory store, so a Redis outage never turns sign-in into `500` and the fallback still limits. The failure is logged at most once a minute.
- **D5.** `rateLimit.enabled` is untouched: the upstream default (on in production only) stays.
- **D6.** `REDIS_URL` is optional in the core env schema (blank is unset, scheme `redis://` or `rediss://`). The `jobs` module keeps it required with the same name.

## Amendment (one limiter in core, 2026-12-23)

Recorded in [ADR-112](112-api-key-calls-are-limited-and-logged-and-every-key-endpoint-goes-through-one-wrapper.md). The API key limits use the same counter, so it moved out of the auth directory:

| Before                                             | Now                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------- |
| `src/shared/lib/auth/rate-limit-storage.ts`        | `src/shared/lib/rate-limit/redis-limiter.ts` and `shared-limiter.ts`      |
| `src/shared/lib/auth/memory-rate-limit-storage.ts` | `src/shared/lib/rate-limit/memory-limiter.ts`                             |
| -                                                  | `src/shared/lib/auth/rate-limit-config.ts`: the adapter better-auth calls |

- Sign-in works as before: the same keys, the same fallback and the same warning. Keys are `gato:rate-limit:<project slug>:<key>`.
- The memory store now holds at most 10,000 counters and measures time with `performance.now()`, so a server clock that is set back cannot make a block longer.
- Only the API limiter gives up on Redis after 100 ms and then leaves it alone for 5 seconds. Sign-in still waits for the Redis client, up to 2 seconds per command (`src/shared/lib/redis/client.ts`), and asks Redis again on the next attempt.

## Rejected alternatives

- `secondaryStorage` on Redis: regresses ADR-82.
- A `get`/`set` custom storage: not atomic across replicas.
- Failing closed when Redis is down: a cache outage would lock everyone out.

## Consequences

- Core gains the dependency `ioredis` (already used by `jobs`) and an optional Redis connection.
- Several replicas without `REDIS_URL` still multiply the limit; the self-hosting guide says so.
- Amends the "Upstream defaults" note of ADR-86 by link: with `REDIS_URL` the project sets `rateLimit.customStorage`.

## Enforcement

`src/__tests__/architecture/auth-no-secondary-storage.test.ts`, `src/shared/lib/auth/__tests__/auth-rate-limit-config.test.ts`, and the integration test `auth-rate-limit-redis.integration.test.ts` with two auth instances on one Redis.

## Sources

- `docs/plans/2026-12-07-auth-rate-limit-redis.md`; ADR-82, ADR-86.
