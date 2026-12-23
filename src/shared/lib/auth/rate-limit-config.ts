import { RATE_LIMIT_KEY_PREFIX } from "@/shared/lib/rate-limit/key-prefix";
import { createSharedLimiter } from "@/shared/lib/rate-limit/shared-limiter";
import { createThrottledWarn } from "@/shared/lib/rate-limit/throttled-warn";
import { getRedisClient } from "@/shared/lib/redis/client";
import { MAGIC_LINK_VERIFY_PATH } from "./magic-link-paths";

type RateLimitOptions = { window: number; max: number };

type RateLimitResult =
  { allowed: true; retryAfter: null } | { allowed: false; retryAfter: number };

export type RateLimitStorage = {
  consume(key: string, options: RateLimitOptions): Promise<RateLimitResult>;
};

export const AUTH_RATE_LIMIT_RULES = {
  "/send-verification-email": { window: 60, max: 3 },
  [MAGIC_LINK_VERIFY_PATH]: { window: 60, max: 30 },
};

export function createSharedRateLimitStorage(): RateLimitStorage {
  const limiter = createSharedLimiter({
    getClient: getRedisClient,
    prefix: RATE_LIMIT_KEY_PREFIX,
    onError: createThrottledWarn(
      "[AUTH] Redis rate limit store failed, using in-process limiter",
    ),
  });
  return {
    async consume(key, { window, max }) {
      const { allowed, resetSeconds } = await limiter.consume(key, {
        windowSeconds: window,
        max,
      });
      return allowed
        ? { allowed, retryAfter: null }
        : { allowed, retryAfter: resetSeconds };
    },
  };
}
