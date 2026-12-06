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
    },
  });

  const now = new Date();
  return users.map(({ banned, banReason, banExpires, ...user }) => {
    const suspended = isSuspended({ banned, banExpires }, now);
    return {
      ...user,
      role: toUserRole(user.role),
      suspended,
      banReason: suspended ? banReason : null,
      banExpires: suspended ? banExpires : null,
    };
  });
}
