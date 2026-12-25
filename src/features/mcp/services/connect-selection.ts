import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { Connection } from "../contracts/connect.types";
import { noteUseOfApps } from "./app-use";

const SELECTION_LIFETIME_MS = 600_000;
const DELETED_AFTER_MS = 24 * 60 * 60 * 1000;
const MOST_SELECTIONS_AT_ONCE = 100;
const SELECTION_SCOPE_REASON =
  "mcp: the organization chosen for this connection";

export interface ConnectSelection {
  organizationId: string;
  expired: boolean;
}

function oldestValidTime(now: Date): Date {
  return new Date(now.getTime() - SELECTION_LIFETIME_MS);
}

export async function findSelection({
  sessionId,
  userId,
  clientId,
}: Connection): Promise<ConnectSelection | null> {
  const selection = await withoutTenantScope(SELECTION_SCOPE_REASON, () =>
    prisma.mcpConnectSelection.findFirst({
      where: { sessionId, userId, clientId },
      select: { organizationId: true, createdAt: true },
    }),
  );
  return (
    selection && {
      organizationId: selection.organizationId,
      expired: selection.createdAt < oldestValidTime(new Date()),
    }
  );
}

async function deleteSelectionsOfAnybody(createdBefore: Date): Promise<void> {
  const isOld = { createdAt: { lt: createdBefore } };
  const old = await prisma.mcpConnectSelection.findMany({
    where: isOld,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: MOST_SELECTIONS_AT_ONCE,
    select: { id: true },
  });
  if (old.length > 0) {
    // WHY: its person can renew a selection after it was read here, so the age counts again.
    await prisma.mcpConnectSelection.deleteMany({
      where: { id: { in: old.map(({ id }) => id) }, ...isOld },
    });
  }
}

async function deleteOldSelections(
  { sessionId, userId }: Connection,
  now: Date,
): Promise<void> {
  try {
    await prisma.mcpConnectSelection.deleteMany({
      where: { sessionId, userId, createdAt: { lt: oldestValidTime(now) } },
    });
    await deleteSelectionsOfAnybody(new Date(now.getTime() - DELETED_AFTER_MS));
  } catch (error) {
    logger.warn("[MCP] Old organization choices were not deleted", {
      err: errorNameOf(error),
    });
  }
}

export async function storeSelection(
  connection: Connection,
  organizationId: string,
): Promise<void> {
  const { sessionId, userId, clientId } = connection;
  const createdAt = new Date();
  await withoutTenantScope(SELECTION_SCOPE_REASON, async () => {
    await prisma.mcpConnectSelection.upsert({
      where: { sessionId_clientId: { sessionId, clientId } },
      create: { sessionId, clientId, userId, organizationId, createdAt },
      update: { userId, organizationId, createdAt },
    });
    await noteUseOfApps({ clientId });
    await deleteOldSelections(connection, createdAt);
  });
}
