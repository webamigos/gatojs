import "server-only";

import { can } from "@/shared/lib/auth/permissions";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import type {
  ShareLinkRow,
  ShareLinkState,
} from "../../contracts/share-link.types";
import { findShareTarget } from "../../registry";
import { isWorking, type SharedRecord } from "../share-link-record";

const DENIED = "core.denied";

function stateOf(
  link: { expiresAt: Date; revokedAt: Date | null },
  now: Date,
): ShareLinkState {
  if (link.revokedAt !== null) {
    return "revoked";
  }
  return isWorking(link, now) ? "active" : "expired";
}

export async function listShareLinks({
  target,
  targetId,
}: SharedRecord): Promise<ShareLinkRow[]> {
  const context = await requireModuleAccess("share-links");
  const { permission } = await findShareTarget(target);
  if (!can(context, permission)) {
    throw new DomainError(DENIED, { code: DENIED });
  }
  const { organizationId } = context;
  const links = await prisma.shareLink.findMany({
    where: { organizationId, target, targetId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      createdAt: true,
      expiresAt: true,
      revokedAt: true,
      lastOpenedAt: true,
      createdBy: { select: { name: true } },
      _count: {
        select: { openings: { where: { organizationId, result: "opened" } } },
      },
    },
  });
  const now = new Date();
  return links.map(({ createdBy, _count, ...link }) => ({
    ...link,
    state: stateOf(link, now),
    createdByName: createdBy?.name ?? null,
    openings: _count.openings,
  }));
}
