import "server-only";

import { isSuspended } from "@/shared/lib/auth/account-status";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import {
  rowsOfWindow,
  toOffsetPage,
  type OffsetWindow,
} from "@/shared/lib/list/offset-window";
import { prisma } from "@/shared/lib/prisma";
import type { MemberDirectory } from "../../contracts/member-directory.schemas";

export async function listMembersQuery(
  window: OffsetWindow,
): Promise<MemberDirectory> {
  const { organizationId } = await requirePermission(
    "organizations.view-members",
  );
  const rows = await prisma.member.findMany({
    ...rowsOfWindow(window),
    where: { organizationId },
    orderBy: [{ user: { name: "asc" } }, { userId: "asc" }],
    select: {
      role: true,
      user: {
        select: { id: true, name: true, banned: true, banExpires: true },
      },
    },
  });
  const now = new Date();
  const { items, hasMore } = toOffsetPage(rows, window);
  return {
    items: items.map(({ role, user }) => ({
      id: user.id,
      name: user.name,
      role,
      suspended: isSuspended(user, now),
    })),
    hasMore,
  };
}
