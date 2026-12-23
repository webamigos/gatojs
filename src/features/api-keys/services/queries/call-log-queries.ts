import "server-only";

import { env } from "@/env";
import type { Prisma } from "@/generated/prisma/client";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import type {
  CallOutcome,
  CallReason,
} from "@/shared/lib/call-log/call-record";
import { idSchema } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { callListSchema } from "../../contracts/call-log.schemas";
import type {
  ApiKeyCallPage,
  ApiKeyCallRow,
  ApiKeyUsageById,
} from "../../contracts/call-log.types";

const PAGE_SIZE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const CREDENTIAL_TYPE = "api_key";
const EMPTY_PAGE: ApiKeyCallPage = { items: [], nextCursor: null };

const CALL_FIELDS = {
  id: true,
  createdAt: true,
  operation: true,
  method: true,
  status: true,
  outcome: true,
  reason: true,
  durationMs: true,
  count: true,
} as const;

type StoredCall = Prisma.ApiCallLogGetPayload<{ select: typeof CALL_FIELDS }>;

function toRow(call: StoredCall): ApiKeyCallRow {
  return {
    ...call,
    outcome: call.outcome as CallOutcome,
    reason: call.reason as CallReason | null,
  };
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

function keptCallsOf(organizationId: string, credentialId: string) {
  return {
    organizationId,
    credentialType: CREDENTIAL_TYPE,
    credentialId,
    createdAt: { gte: daysAgo(env.CALL_LOG_RETENTION_DAYS) },
  };
}

export async function listApiKeyUsageQuery(): Promise<ApiKeyUsageById> {
  const context = await requireModuleAccess("api-keys");
  const { organizationId } = context;
  const sums = await runInRequestOrganization(context, () =>
    prisma.apiCallLog.groupBy({
      by: ["credentialId", "outcome"],
      where: {
        organizationId,
        credentialType: CREDENTIAL_TYPE,
        createdAt: { gte: daysAgo(1) },
      },
      _sum: { count: true },
    }),
  );
  const usage: ApiKeyUsageById = {};
  for (const { credentialId, outcome, _sum } of sums) {
    const { calls, limited } = usage[credentialId] ?? {
      calls: 0,
      limited: false,
    };
    usage[credentialId] = {
      calls: calls + (_sum.count ?? 0),
      limited: limited || outcome === "rate_limited",
    };
  }
  return usage;
}

export async function getApiKeyActivityQuery(
  id: unknown,
): Promise<{ name: string | null } | null> {
  const context = await requireModuleAccess("api-keys");
  const { organizationId } = context;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return null;
  }
  const apiKeyId = parsed.data;
  return runInRequestOrganization(context, async () => {
    const key = await prisma.apiKey.findFirst({
      where: { id: apiKeyId, organizationId },
      select: { name: true },
    });
    if (key !== null) {
      return key;
    }
    // WHY: without an order Postgres can choose to read the whole table to find one row.
    const call = await prisma.apiCallLog.findFirst({
      where: keptCallsOf(organizationId, apiKeyId),
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return call && { name: null };
  });
}

export async function listApiKeyCallsQuery(input: {
  apiKeyId: unknown;
  outcome?: unknown;
  cursor?: unknown;
}): Promise<ApiKeyCallPage> {
  const context = await requireModuleAccess("api-keys");
  const parsed = callListSchema.safeParse(input);
  if (!parsed.success) {
    return EMPTY_PAGE;
  }
  const { apiKeyId, outcome, cursor } = parsed.data;
  const where = {
    ...keptCallsOf(context.organizationId, apiKeyId),
    ...(outcome && { outcome }),
  };
  return runInRequestOrganization(context, async () => {
    // WHY: Prisma finds the cursor by its id alone, also a call outside this list.
    const lastSeen =
      cursor &&
      (await prisma.apiCallLog.findFirst({
        where: { ...where, id: cursor },
        select: { id: true },
      }));
    if (cursor && !lastSeen) {
      return EMPTY_PAGE;
    }
    const found = await prisma.apiCallLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: PAGE_SIZE + 1,
      ...(lastSeen && { cursor: lastSeen, skip: 1 }),
      select: CALL_FIELDS,
    });
    const items = found.slice(0, PAGE_SIZE).map(toRow);
    const hasMore = found.length > PAGE_SIZE;
    return { items, nextCursor: hasMore ? items[PAGE_SIZE - 1].id : null };
  });
}
