import { credentialLimiter } from "./api-limiters";

export const WINDOW_SECONDS = 60;

export type CredentialType = "api_key" | "oauth_client";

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

function countedPerModule({ module, limits }: ModuleLimits) {
  return limits.map(({ name, max }) => ({
    name,
    max,
    counter: `${module}:${name}`,
  }));
}

export async function consumePolicies(
  credentialType: CredentialType,
  credentialId: string,
  policy: RateLimitPolicy,
  moduleLimits?: ModuleLimits,
): Promise<ConsumedPolicies> {
  const counted = [
    { ...policy, counter: policy.name },
    ...(moduleLimits === undefined ? [] : countedPerModule(moduleLimits)),
  ];
  const quotas: PolicyState[] = [];
  for (const { name, max, counter } of counted) {
    const { allowed, remaining, resetSeconds } =
      await credentialLimiter().consume(
        `credential:${credentialType}:${credentialId}:${counter}`,
        { windowSeconds: WINDOW_SECONDS, max },
      );
    quotas.push({ name, max, remaining, resetSeconds });
    if (!allowed) {
      return { quotas, retryAfterSeconds: resetSeconds };
    }
  }
  return { quotas, retryAfterSeconds: null };
}
