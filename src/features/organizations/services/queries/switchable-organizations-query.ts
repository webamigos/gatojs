import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { readAuthoritativeSession } from "@/shared/lib/auth/request-auth";
import { toUserRole, USER_ROLES } from "@/shared/lib/auth/roles";
import type { SwitchableOrganization } from "../../contracts/organization-switcher.types";

const SWITCHER_REASON = "organizations: switcher list";
const NAME_THEN_ID = [
  { name: "asc" },
  { id: "asc" },
] satisfies Prisma.OrganizationOrderByWithRelationInput[];

export async function getSwitchableOrganizationsQuery(): Promise<
  SwitchableOrganization[]
> {
  const session = await readAuthoritativeSession();
  if (!session?.user) {
    return [];
  }
  const userId = session.user.id;

  if (toUserRole(session.user.role) === USER_ROLES.SUPERADMIN) {
    const organizations = await withoutTenantScope(SWITCHER_REASON, () =>
      prisma.organization.findMany({
        orderBy: NAME_THEN_ID,
        select: {
          id: true,
          name: true,
          members: { where: { userId }, select: { id: true } },
        },
      }),
    );
    return organizations.map((organization) => ({
      id: organization.id,
      name: organization.name,
      isMember: organization.members.length > 0,
    }));
  }

  const organizations = await withoutTenantScope(SWITCHER_REASON, () =>
    prisma.organization.findMany({
      where: { members: { some: { userId } } },
      orderBy: NAME_THEN_ID,
      select: { id: true, name: true },
    }),
  );
  return organizations.map(({ id, name }) => ({ id, name, isMember: true }));
}
