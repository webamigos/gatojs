import { getRedisClient } from "@/shared/lib/redis/client";
import { RATE_LIMIT_KEY_PREFIX } from "./key-prefix";
import { createSharedLimiter } from "./shared-limiter";
import { createThrottledWarn } from "./throttled-warn";
import type { RateLimiter } from "./types";

const REDIS_WAIT_MS = 100;
const REDIS_PAUSE_MS = 5_000;

const CREDENTIAL_LIMITER_KEY = Symbol.for("gatojs.rate-limit.credential");
const ADDRESS_LIMITER_KEY = Symbol.for("gatojs.rate-limit.address");

// WHY: the production build can hold several copies of this module; globalThis makes them
// share one counter.
const holder = globalThis as {
  [CREDENTIAL_LIMITER_KEY]?: RateLimiter;
  [ADDRESS_LIMITER_KEY]?: RateLimiter;
};

function createApiLimiter(): RateLimiter {
  return createSharedLimiter({
    getClient: getRedisClient,
    prefix: RATE_LIMIT_KEY_PREFIX,
    onError: createThrottledWarn(
      "[RATE LIMIT] Redis failed, counting in this process",
    ),
    waitMs: REDIS_WAIT_MS,
    pauseMs: REDIS_PAUSE_MS,
  });
}

export function credentialLimiter(): RateLimiter {
  return (holder[CREDENTIAL_LIMITER_KEY] ??= createApiLimiter());
}

export function addressLimiter(): RateLimiter {
  return (holder[ADDRESS_LIMITER_KEY] ??= createApiLimiter());
}
