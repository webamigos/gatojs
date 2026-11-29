import type { Logger } from "@gatojs/observability";
import { logger } from "@/shared/lib/logger";

export interface RedisConfigClient {
  config(subcommand: "GET", parameter: string): Promise<unknown>;
}

export class RedisEvictionPolicyError extends Error {
  name = "RedisEvictionPolicyError";
}

export type EvictionCheck = { status: "ok" } | { status: "unverified" };

const POLICY_PARAMETER = "maxmemory-policy";
const REQUIRED_POLICY = "noeviction";
const UNVERIFIED_WARNING =
  "redis maxmemory-policy could not be read; make sure it is noeviction";

function policyFromArray(answer: readonly unknown[]): unknown {
  const index = answer.indexOf(POLICY_PARAMETER);
  return index === -1 ? undefined : answer[index + 1];
}

function policyFromObject(answer: unknown): unknown {
  if (typeof answer !== "object" || answer === null) {
    return undefined;
  }
  return (answer as Record<string, unknown>)[POLICY_PARAMETER];
}

function policyFrom(answer: unknown): string | undefined {
  const policy = Array.isArray(answer)
    ? policyFromArray(answer)
    : policyFromObject(answer);
  return typeof policy === "string" && policy !== "" ? policy : undefined;
}

async function readPolicy(
  client: RedisConfigClient,
): Promise<{ policy?: string; error?: string }> {
  try {
    return { policy: policyFrom(await client.config("GET", POLICY_PARAMETER)) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

export async function checkEvictionPolicy(
  client: RedisConfigClient,
  log: Logger = logger,
): Promise<EvictionCheck> {
  const { policy, error } = await readPolicy(client);
  if (policy === undefined) {
    log.warn(UNVERIFIED_WARNING, error === undefined ? {} : { error });
    return { status: "unverified" };
  }
  if (policy !== REQUIRED_POLICY) {
    throw new RedisEvictionPolicyError(
      `redis maxmemory-policy is ${policy}, expected ${REQUIRED_POLICY}`,
    );
  }
  return { status: "ok" };
}
