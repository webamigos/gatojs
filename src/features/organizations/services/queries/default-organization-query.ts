import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { logger } from "@/shared/lib/logger";
import { toUserRole, USER_ROLES } from "@/shared/lib/auth/roles";

export async function getDefaultActiveOrganizationId(
  userId: string,
): Promise<string | null> {
  try {
    return await withoutTenantScope(
      "organizations: first organization of a user",
      () => firstOrganizationOf(userId),
    );
  } catch (error) {
    logger.error("[AUTH] Failed to resolve active organization", {
      userId,
      err: error,
    });
    return null;
  }
}

async function firstOrganizationOf(userId: string): Promise<string | null> {
  const member = await prisma.member.findFirst({
    where: { userId },
    select: { organizationId: true },
    orderBy: { createdAt: "asc" },
  });
  return member?.organizationId ?? oldestOrganizationForSuperadmin(userId);
}

async function oldestOrganizationForSuperadmin(
  userId: string,
): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (toUserRole(user?.role) !== USER_ROLES.SUPERADMIN) {
    return null;
  }
  const organization = await prisma.organization.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return organization?.id ?? null;
}
