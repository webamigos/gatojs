import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { prisma } from "@/shared/lib/prisma";

export async function listSalespeopleQuery(): Promise<SelectOption[]> {
  const { organizationId } = await requirePermission("quotes.view");
  const members = await prisma.member.findMany({
    where: { organizationId },
    select: { user: { select: { id: true, name: true } } },
    orderBy: [{ user: { name: "asc" } }, { userId: "asc" }],
  });
  return members.map(({ user }) => ({ value: user.id, label: user.name }));
}
