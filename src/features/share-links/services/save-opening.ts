import { emitEvent } from "@/shared/lib/events";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  lockForOrganization,
  runInRequestOrganization,
} from "@/shared/lib/tenant-scope";
import type { SharedRecord, ShareLinkTransaction } from "./share-link-record";

const QUIET_MS = 30 * 60 * 1000;

type OpeningResult = "opened" | "expired" | "revoked";

interface OpenedLink {
  id: string;
  organizationId: string;
}

async function addRow(
  tx: ShareLinkTransaction,
  { id, organizationId }: OpenedLink,
  result: OpeningResult,
): Promise<Date | null> {
  await lockForOrganization(tx, organizationId, `share-links.opening:${id}`);
  const openedAt = new Date();
  const recent = await tx.shareLinkOpening.count({
    where: {
      organizationId,
      shareLinkId: id,
      result,
      openedAt: { gt: new Date(openedAt.getTime() - QUIET_MS) },
    },
  });
  if (recent > 0) {
    return null;
  }
  await tx.shareLinkOpening.create({
    data: { organizationId, shareLinkId: id, openedAt, result },
  });
  return openedAt;
}

export async function saveOpening(
  link: OpenedLink & SharedRecord,
): Promise<void> {
  const { id, organizationId, target, targetId } = link;
  const announcement = await prisma.$transaction(async (tx) => {
    const lastOpenedAt = await addRow(tx, link, "opened");
    if (lastOpenedAt === null) {
      return null;
    }
    await tx.shareLink.updateMany({
      where: { id, organizationId },
      data: { lastOpenedAt },
    });
    return emitEvent(
      { organizationId, actorUserId: null },
      "share-links.opened",
      { shareLinkId: id, target, targetId },
      { tx },
    );
  });
  await announcement?.afterCommit();
}

export async function saveClosedOpening(
  link: OpenedLink & { revokedAt: Date | null },
): Promise<void> {
  const { id, organizationId, revokedAt } = link;
  const result = revokedAt === null ? "expired" : "revoked";
  try {
    await runInRequestOrganization({ organizationId }, () =>
      prisma.$transaction((tx) => addRow(tx, link, result)),
    );
  } catch (error) {
    logger.error("[SHARE LINKS] An attempt on a closed link was not saved", {
      shareLinkId: id,
      error,
    });
  }
}
