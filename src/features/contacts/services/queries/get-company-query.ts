import "server-only";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { CompanyDetails } from "../../contracts/company.types";
import { COMPANY_FIELDS } from "../company-changes";
import { companyScope } from "../company-scope";

export async function getCompanyQuery(
  id: string,
): Promise<CompanyDetails | null> {
  const context = await requirePermission("contacts.view");
  if (!isId(id)) {
    return null;
  }
  const visible = (companyId: string) =>
    companyScope.where(context, {
      organizationId: context.organizationId,
      id: companyId,
      archivedAt: anyArchiveState,
    });
  const found = await prisma.company.findFirst({
    where: visible(id),
    select: {
      ...COMPANY_FIELDS,
      id: true,
      updatedAt: true,
      archivedAt: true,
      owner: { select: { id: true, name: true } },
      group: { select: { id: true, name: true } },
      duplicateOfId: true,
    },
  });
  if (found === null) {
    return null;
  }
  const { updatedAt, owner, group, duplicateOfId, ...company } = found;
  return {
    ...company,
    duplicateOf:
      duplicateOfId === null
        ? null
        : await prisma.company.findFirst({
            where: visible(duplicateOfId),
            select: { id: true, name: true },
          }),
    version: recordVersion(updatedAt),
    owner: owner && { value: owner.id, label: owner.name },
    group: group && { value: group.id, label: group.name },
  };
}
