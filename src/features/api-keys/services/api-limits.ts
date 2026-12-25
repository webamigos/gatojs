import { env, type CoreEnv } from "@/env";
import type { RateLimitPolicy } from "@/shared/lib/rate-limit/consume-policies";
import type { ApiKeysEnv } from "../env";

export function defaultPolicy(): RateLimitPolicy {
  return {
    name: "default",
    max: (env as CoreEnv & ApiKeysEnv).API_RATE_LIMIT_PER_MINUTE,
  };
}
