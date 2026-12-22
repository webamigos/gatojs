import { project } from "@/shared/config/project";
import { getRedisClient } from "@/shared/lib/redis/client";
import { MAGIC_LINK_VERIFY_PATH } from "./magic-link-paths";
import {
  createMemoryRateLimitStorage,
  type RateLimitStorage,
} from "./memory-rate-limit-storage";
import {
  createRedisRateLimitStorage,
  createThrottledWarn,
} from "./rate-limit-storage";

export const AUTH_RATE_LIMIT_RULES = {
  "/send-verification-email": { window: 60, max: 3 },
  [MAGIC_LINK_VERIFY_PATH]: { window: 60, max: 30 },
};

export function createSharedRateLimitStorage(): RateLimitStorage {
  const fallback = createMemoryRateLimitStorage();
  const onError = createThrottledWarn();
  return {
    async consume(key, options) {
      try {
        const client = await getRedisClient();
        if (client === null) {
          return fallback.consume(key, options);
        }
        return createRedisRateLimitStorage({
          client,
          fallback,
          onError,
          prefix: `gato:rate-limit:${project.slug}:`,
        }).consume(key, options);
      } catch (error) {
        onError(error);
        return fallback.consume(key, options);
      }
    },
  };
}
