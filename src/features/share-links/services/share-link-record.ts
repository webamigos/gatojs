import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { prisma } from "@/shared/lib/prisma";

// WHY: only the root client has $disconnect; outside a transaction a link could stay after the
// command that made it failed.
export type ShareLinkTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0] & { $disconnect?: never };

export type ShareLinkContext = Pick<OrgContext, "organizationId" | "userId">;

export interface SharedRecord {
  target: string;
  targetId: string;
}

interface LinkEnd {
  expiresAt: Date;
  revokedAt: Date | null;
}

export function isWorking(
  { expiresAt, revokedAt }: LinkEnd,
  now: Date,
): boolean {
  return revokedAt === null && now < expiresAt;
}

export function workingLinks(
  { organizationId }: Pick<ShareLinkContext, "organizationId">,
  { target, targetId }: SharedRecord,
  now: Date,
) {
  return {
    organizationId,
    target,
    targetId,
    revokedAt: null,
    expiresAt: { gt: now },
  };
}
