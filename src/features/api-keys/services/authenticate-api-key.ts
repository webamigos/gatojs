import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  consumePolicies,
  type ModuleLimits,
  type PolicyState,
} from "@/shared/lib/rate-limit/consume-policies";
import type { FailedCallReason } from "@/shared/lib/rate-limit/failed-calls";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { defaultPolicy } from "./api-limits";
import { knownApiScopes } from "./api-scopes";
import { apiKeyPepper } from "./api-key-pepper";
import { hashApiKey } from "./api-key-secret";
import { blockedAddressSeconds, countFailedCall } from "./failed-calls";
import { claimLastUsedUpdate } from "./last-used";

const BEARER_PREFIX = "Bearer ";

export interface ApiKeyContext {
  organizationId: string;
  apiKeyId: string;
  scopes: string[];
}

export type ApiKeyAuthResult =
  | { ok: true; context: ApiKeyContext }
  | {
      ok: false;
      status: 401 | 403 | 429;
      error:
        | "missing"
        | "invalid"
        | "revoked"
        | "expired"
        | "scope"
        | "rate_limited";
    };

export interface ApiKeyCheck {
  result: ApiKeyAuthResult;
  credential: { apiKeyId: string; organizationId: string } | null;
  quotas: readonly PolicyState[];
  retryAfterSeconds: number | null;
}

interface StoredApiKey {
  id: string;
  organizationId: string;
  scopes: string[];
  revokedAt: Date | null;
  expiresAt: Date | null;
}

const RATE_LIMITED: ApiKeyAuthResult = {
  ok: false,
  status: 429,
  error: "rate_limited",
};

function readBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (header === null || !header.startsWith(BEARER_PREFIX)) {
    return null;
  }
  const token = header.slice(BEARER_PREFIX.length);
  return token.trim() === "" ? null : token;
}

function touchLastUsedAt(apiKeyId: string, organizationId: string): void {
  void prisma.apiKey
    .update({
      where: { id: apiKeyId, organizationId },
      data: { lastUsedAt: new Date() },
    })
    .catch((error: unknown) => {
      logger.warn("Failed to update API key lastUsedAt", {
        apiKeyId,
        organizationId,
        error: error instanceof Error ? error.message : String(error),
      });
    });
}

function findStoredKey(token: string): Promise<StoredApiKey | null> {
  const hashedKey = hashApiKey(token, apiKeyPepper());
  return withoutTenantScope("api key lookup by hash", () =>
    prisma.apiKey.findUnique({
      where: { hashedKey },
      select: {
        id: true,
        organizationId: true,
        scopes: true,
        revokedAt: true,
        expiresAt: true,
      },
    }),
  );
}

function authorize(
  record: StoredApiKey,
  requiredScope: string,
): ApiKeyAuthResult {
  if (record.revokedAt !== null) {
    return { ok: false, status: 401, error: "revoked" };
  }
  if (record.expiresAt !== null && record.expiresAt <= new Date()) {
    return { ok: false, status: 401, error: "expired" };
  }
  const known = new Set(knownApiScopes());
  const scopes = record.scopes.filter((scope) => known.has(scope));
  if (!scopes.includes(requiredScope)) {
    return { ok: false, status: 403, error: "scope" };
  }
  return {
    ok: true,
    context: {
      organizationId: record.organizationId,
      apiKeyId: record.id,
      scopes,
    },
  };
}

function checkWithoutKey(
  result: ApiKeyAuthResult,
  retryAfterSeconds: number | null,
): ApiKeyCheck {
  return { result, credential: null, quotas: [], retryAfterSeconds };
}

async function refuseFailedCall(
  address: string | null,
  reason: FailedCallReason,
): Promise<ApiKeyCheck> {
  await countFailedCall(address, reason);
  return checkWithoutKey({ ok: false, status: 401, error: reason }, null);
}

export async function checkApiKey(
  request: Request,
  requiredScope: string,
  moduleLimits?: ModuleLimits,
): Promise<ApiKeyCheck> {
  // WHY: the auth configuration reads env when it loads, and `next build` loads this file
  // without env.
  const { clientAddress } = await import("@/shared/lib/auth/client-address");
  const address = clientAddress(request);
  const blockedSeconds = await blockedAddressSeconds(address);
  if (blockedSeconds !== null) {
    return checkWithoutKey(RATE_LIMITED, blockedSeconds);
  }
  const token = readBearerToken(request);
  if (token === null) {
    return refuseFailedCall(address, "missing");
  }
  const record = await findStoredKey(token);
  if (record === null) {
    return refuseFailedCall(address, "invalid");
  }
  const { id: apiKeyId, organizationId } = record;
  const { quotas, retryAfterSeconds } = await consumePolicies(
    "api_key",
    apiKeyId,
    defaultPolicy(),
    moduleLimits,
  );
  const result =
    retryAfterSeconds === null
      ? authorize(record, requiredScope)
      : RATE_LIMITED;
  if (result.ok && claimLastUsedUpdate(apiKeyId)) {
    touchLastUsedAt(apiKeyId, organizationId);
  }
  return {
    result,
    credential: { apiKeyId, organizationId },
    quotas,
    retryAfterSeconds,
  };
}

export async function authenticateApiKey(
  request: Request,
  requiredScope: string,
): Promise<ApiKeyAuthResult> {
  return (await checkApiKey(request, requiredScope)).result;
}
