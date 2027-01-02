import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { rowsOfWindow, toOffsetPage } from "@/shared/lib/list/offset-window";
import { prisma } from "@/shared/lib/prisma";
import type {
  FindCompaniesInput,
  FoundCompanies,
} from "../../contracts/contacts-for-ai.schemas";
import { companyScope } from "../company-scope";
import { companySearchWhere } from "../company-search";

export async function findCompaniesQuery({
  search,
  ...window
}: FindCompaniesInput): Promise<FoundCompanies> {
  const context = await requirePermission("contacts.view");
  const rows = await prisma.company.findMany({
    ...rowsOfWindow(window),
    where: companyScope.where(context, {
      ...companySearchWhere(search),
      organizationId: context.organizationId,
      archivedAt: null,
    }),
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      city: true,
      group: { select: { name: true } },
    },
  });
  const { items, hasMore } = toOffsetPage(rows, window);
  return {
    items: items.map(({ id, name, city, group }) => ({
      id,
      name,
      city,
      groupName: group?.name ?? null,
    })),
    hasMore,
  };
}
