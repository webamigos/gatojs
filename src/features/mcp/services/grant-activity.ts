import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { runForOrganization } from "@/shared/lib/tenant-scope";
import type { Grant } from "../contracts/grant.types";

const WRITE_INTERVAL_MS = 60_000;
const MAX_REMEMBERED_GRANTS = 10_000;

const writtenAt = new Map<string, number>();

function isDue({ userId, clientId, organizationId }: Grant, now: number) {
  const key = JSON.stringify([userId, clientId, organizationId]);
  const last = writtenAt.get(key);
  if (last !== undefined && now - last < WRITE_INTERVAL_MS) {
    return false;
  }
  writtenAt.delete(key);
  writtenAt.set(key, now);
  if (writtenAt.size > MAX_REMEMBERED_GRANTS) {
    const [oldest = key] = writtenAt.keys();
    writtenAt.delete(oldest);
  }
  return true;
}

async function writeUse(grant: Grant, lastUsedAt: Date): Promise<void> {
  const { userId, clientId, organizationId } = grant;
  await prisma.$transaction(async (tx) => {
    // WHY: writing the same value locks the consent. A disconnect at the same time then waits and
    // deletes this use too, or it was first and there is no consent left.
    const { count } = await tx.oauthConsent.updateMany({
      where: { userId, clientId, referenceId: organizationId },
      data: { clientId },
    });
    if (count === 0) {
      return;
    }
    await tx.mcpGrantActivity.upsert({
      where: {
        userId_clientId_organizationId: { userId, clientId, organizationId },
        organizationId,
      },
      create: { userId, clientId, organizationId, lastUsedAt },
      update: { lastUsedAt },
    });
  });
}

export async function recordGrantUse({
  userId,
  clientId,
  organizationId,
}: Grant): Promise<void> {
  const grant = { userId, clientId, organizationId };
  const now = new Date();
  if (!isDue(grant, now.getTime())) {
    return;
  }
  try {
    await runForOrganization(
      organizationId,
      "mcp: the use of an app belongs to the organization of its grant",
      () => writeUse(grant, now),
    );
  } catch (error) {
    logger.error("[MCP] The last use of an app could not be stored", {
      organizationId,
      error,
    });
  }
}
