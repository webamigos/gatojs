import { randomUUID } from "node:crypto";
import { moduleSubscribers } from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";

export interface Grant {
  userId: string;
  clientId: string;
  organizationId: string;
}

export interface StoredGrants {
  consents: string[];
  accessTokens: string[];
  refreshTokens: string[];
  selections: string[];
  activities: string[];
}

const NAMES = new Map<string, string>();

export function nameIds(ids: Record<string, string>): void {
  NAMES.clear();
  for (const [name, id] of Object.entries(ids)) {
    NAMES.set(id, name);
  }
}

export function nameOf(id: string | null): string {
  return NAMES.get(id ?? "") ?? `unnamed ${id}`;
}

export function grantName(grant: {
  userId: string | null;
  clientId: string;
  organizationId: string | null;
}): string {
  return [grant.userId, grant.clientId, grant.organizationId]
    .map(nameOf)
    .join(" ");
}

export async function storeGrantTokens({
  userId,
  clientId,
  organizationId,
}: Grant): Promise<void> {
  const stored = {
    clientId,
    userId,
    referenceId: organizationId,
    scopes: ["mcp:read", "offline_access"],
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 3_600_000),
  };
  const { id: refreshId } = await prisma.oauthRefreshToken.create({
    data: { ...stored, token: randomUUID() },
    select: { id: true },
  });
  await prisma.oauthAccessToken.create({
    data: { ...stored, token: randomUUID(), refreshId },
  });
  await prisma.oauthAccessToken.create({
    data: { ...stored, token: randomUUID() },
  });
  await prisma.mcpConnectSelection.create({
    data: {
      sessionId: randomUUID(),
      clientId,
      userId,
      organizationId,
      createdAt: new Date(),
    },
  });
}

export async function storeGrant(
  grant: Grant,
  {
    connectedAt = new Date("2026-06-01T10:00:00.000Z"),
    lastUsedAt = new Date("2026-06-02T10:00:00.000Z"),
  }: { connectedAt?: Date; lastUsedAt?: Date | null } = {},
): Promise<void> {
  const { userId, clientId, organizationId } = grant;
  await prisma.oauthConsent.create({
    data: {
      clientId,
      userId,
      referenceId: organizationId,
      scopes: ["mcp:read", "offline_access"],
      createdAt: connectedAt,
      updatedAt: connectedAt,
    },
  });
  await storeGrantTokens(grant);
  if (lastUsedAt !== null) {
    await prisma.mcpGrantActivity.create({
      data: { userId, clientId, organizationId, lastUsedAt },
    });
  }
}

export function storedActivities(): Promise<(Grant & { lastUsedAt: Date })[]> {
  return withoutTenantScope("test: the use of every grant", () =>
    prisma.mcpGrantActivity.findMany({
      select: {
        userId: true,
        clientId: true,
        organizationId: true,
        lastUsedAt: true,
      },
    }),
  );
}

export async function storedGrants(): Promise<StoredGrants> {
  const OAUTH = { userId: true, clientId: true, referenceId: true } as const;
  const names = (
    rows: {
      userId: string | null;
      clientId: string;
      referenceId: string | null;
    }[],
  ) =>
    [
      ...new Set(
        rows.map(({ referenceId, ...row }) =>
          grantName({ ...row, organizationId: referenceId }),
        ),
      ),
    ].sort();
  const selections = await withoutTenantScope("test: every stored choice", () =>
    prisma.mcpConnectSelection.findMany(),
  );
  return {
    consents: names(await prisma.oauthConsent.findMany({ select: OAUTH })),
    accessTokens: names(
      await prisma.oauthAccessToken.findMany({ select: OAUTH }),
    ),
    refreshTokens: names(
      await prisma.oauthRefreshToken.findMany({ select: OAUTH }),
    ),
    selections: selections.map(grantName).sort(),
    activities: (await storedActivities()).map(grantName).sort(),
  };
}

// WHY: a list in every table, so a table that a delete forgets shows up by its name.
export function inEveryTable(grants: readonly string[]): StoredGrants {
  return {
    consents: [...grants],
    accessTokens: [...grants],
    refreshTokens: [...grants],
    selections: [...grants],
    activities: [...grants],
  };
}

export const disconnections: AnyDomainEvent[] = [];

// WHY: the bus reads the registry on its first event, so this runs before any test.
export function watchDisconnections(): void {
  (moduleSubscribers as unknown[]).push({
    module: "fixture",
    value: {
      "mcp.disconnected": {
        id: "fixture.disconnected",
        run: (event: AnyDomainEvent) => {
          disconnections.push(event);
        },
      },
    },
  });
}

export function disconnectedGrants(): string[] {
  return disconnections
    .map(({ organizationId, payload }) => {
      const { userId, clientId, reason } = payload as {
        userId: string;
        clientId: string;
        reason: string;
      };
      return `${grantName({ userId, clientId, organizationId })}: ${reason}`;
    })
    .sort();
}
