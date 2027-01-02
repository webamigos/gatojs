import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { prisma } from "@/shared/lib/prisma";

export async function listGroupOptionsQuery(): Promise<SelectOption[]> {
  const { organizationId } = await requirePermission("contacts.view");
  const groups = await prisma.companyGroup.findMany({
    where: { organizationId },
    select: { id: true, name: true },
    orderBy: [{ nameKey: "asc" }, { id: "asc" }],
  });
  return groups.map(({ id, name }) => ({ value: id, label: name }));
}
