import "server-only";

import { companyScope } from "@/features/contacts/api";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { prisma } from "@/shared/lib/prisma";

export async function findCompanyOptionQuery(
  companyId: string,
): Promise<SelectOption | null> {
  const context = await requirePermission("quotes.view");
  const company = await prisma.company.findFirst({
    where: companyScope.where(context, {
      id: companyId,
      organizationId: context.organizationId,
      archivedAt: anyArchiveState,
    }),
    select: { id: true, name: true },
  });
  return company && { value: company.id, label: company.name };
}
