import type { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { ORG_ROLES, USER_ROLES } from "@/shared/lib/auth/roles";

type TransactionClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

const ADMIN_SET_LOCK_KEY = 8_204_117_302;

export async function lockAdminSet(tx: TransactionClient): Promise<void> {
  await withoutTenantScope(
    "users: lock on the set of global admins",
    () => tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADMIN_SET_LOCK_KEY})`,
  );
}

export async function remainingActiveAdmins(
  tx: TransactionClient,
  input: { excludeUserId: string; now: Date },
): Promise<number> {
  return tx.user.count({
    where: {
      id: { not: input.excludeUserId },
      role: { in: [USER_ROLES.ADMIN, USER_ROLES.SUPERADMIN] },
      OR: [
        { banned: false },
        { banned: null },
        { banExpires: { lt: input.now } },
      ],
    },
  });
}

export async function soleOwnerOrganizationCount(
  tx: TransactionClient,
  userId: string,
): Promise<number> {
  return withoutTenantScope(
    "users: organizations where the user is the only owner",
    async () => {
      const owned = await tx.member.findMany({
        where: { userId, role: ORG_ROLES.OWNER },
        select: { organizationId: true },
      });
      const organizationIds = owned.map((member) => member.organizationId);
      await tx.$queryRaw`SELECT id FROM members WHERE organization_id = ANY(${organizationIds}::uuid[]) AND role = ${ORG_ROLES.OWNER} ORDER BY id FOR UPDATE`;
      const withOtherOwners = await tx.member.groupBy({
        by: ["organizationId"],
        where: {
          organizationId: { in: organizationIds },
          role: ORG_ROLES.OWNER,
          userId: { not: userId },
        },
      });
      return owned.length - withOtherOwners.length;
    },
  );
}
