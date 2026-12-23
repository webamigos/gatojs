import "server-only";

import { notFound } from "next/navigation";
import { prisma } from "@/shared/lib/prisma";
import { getAdminUserOrNull } from "@/shared/lib/auth/helpers";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { isGlobalAdmin, toUserRole } from "@/shared/lib/auth/roles";
import type { UserAccountListItem } from "../../contracts/user-account.types";

export async function getUserAccountsQuery(): Promise<UserAccountListItem[]> {
  const context = await getOrgContext();
  const admin = await getAdminUserOrNull();
  if (!isGlobalAdmin(context.userRole) || !admin) {
    notFound();
  }

  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      emailVerified: true,
      createdAt: true,
      banned: true,
      banReason: true,
      banExpires: true,
      twoFactorEnabled: true,
      members: {
        where: { organizationId: context.organizationId },
        select: { role: true },
        take: 1,
      },
    },
  });

  const now = new Date();
  return users.map(({ banned, banReason, banExpires, members, ...user }) => {
    const suspended = isSuspended({ banned, banExpires }, now);
    return {
      ...user,
      role: toUserRole(user.role),
      suspended,
      banReason: suspended ? banReason : null,
      banExpires: suspended ? banExpires : null,
      organizationRole: members[0]?.role ?? null,
      twoFactorEnabled: user.twoFactorEnabled ?? false,
    };
  });
}
