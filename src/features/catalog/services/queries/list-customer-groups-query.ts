import "server-only";

import { listGroups } from "@/features/contacts/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { prisma } from "@/shared/lib/prisma";

export async function listCustomerGroupsQuery(): Promise<SelectOption[]> {
  const context = await requirePermission("catalog.edit-prices");
  const groups = await listGroups(prisma, context);
  return groups.map(({ id, name }) => ({ value: id, label: name }));
}
