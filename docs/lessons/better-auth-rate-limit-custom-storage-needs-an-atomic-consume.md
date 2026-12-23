---
title: "better-auth 1.7 rate-limit `customStorage` needs an atomic `consume`, not `get`/`set`"
areas: ["auth"]
topics: ["better-auth", "rate-limit", "redis"]
---

# better-auth 1.7 rate-limit `customStorage` needs an atomic `consume`, not `get`/`set`

**In short**: a `get` then `set` rate limit store loses increments when two replicas read the same count, so the limit leaks. `customStorage.consume` must increment and read the remaining window in one atomic step.

**Context**: Sharing the sign-in rate limit through Redis on 2026-12-08.

**Problem**:

- With `get`/`set`, parallel requests each see the old count and all pass.
- `INCR` and `PEXPIRE` as two commands can leave a key without a TTL after a crash.

**Rule**: implement `consume` as one Lua `EVAL` (`INCR`, `PEXPIRE` on the first hit, `PTTL`). Keep `secondaryStorage` unset (ADR-82) and pass the store as `rateLimit.customStorage`.

**Applies to**: `src/shared/lib/rate-limit/redis-limiter.ts` (the Lua scripts), `src/shared/lib/auth/rate-limit-config.ts` (the store for better-auth), `src/shared/lib/auth/index.ts`.
