import { env, type CoreEnv } from "@/env";
import { credentialLimiter } from "@/shared/lib/rate-limit";
import type { ApiKeysEnv } from "../env";

export const WINDOW_SECONDS = 60;

export interface RateLimitPolicy {
  name: string;
  max: number;
}

export interface ModuleLimits {
  module: string;
  limits: readonly RateLimitPolicy[];
}

export interface PolicyState extends RateLimitPolicy {
  remaining: number;
  resetSeconds: number;
}

export interface ConsumedPolicies {
  quotas: readonly PolicyState[];
  retryAfterSeconds: number | null;
}

export function defaultPolicy(): RateLimitPolicy {
  return {
    name: "default",
    max: (env as CoreEnv & ApiKeysEnv).API_RATE_LIMIT_PER_MINUTE,
  };
}

function countedPerModule({ module, limits }: ModuleLimits) {
  return limits.map(({ name, max }) => ({
    name,
    max,
    counter: `${module}:${name}`,
  }));
}

export async function consumePolicies(
  apiKeyId: string,
  keyPolicy: RateLimitPolicy,
  moduleLimits?: ModuleLimits,
): Promise<ConsumedPolicies> {
  const counted = [
    { ...keyPolicy, counter: keyPolicy.name },
    ...(moduleLimits === undefined ? [] : countedPerModule(moduleLimits)),
  ];
  const quotas: PolicyState[] = [];
  for (const { name, max, counter } of counted) {
    const { allowed, remaining, resetSeconds } =
      await credentialLimiter().consume(
        `credential:api_key:${apiKeyId}:${counter}`,
        { windowSeconds: WINDOW_SECONDS, max },
      );
    quotas.push({ name, max, remaining, resetSeconds });
    if (!allowed) {
      return { quotas, retryAfterSeconds: resetSeconds };
    }
  }
  return { quotas, retryAfterSeconds: null };
}
