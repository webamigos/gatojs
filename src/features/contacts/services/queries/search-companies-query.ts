import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { containsText } from "@/shared/lib/list/search-text";
import {
  OPTIONS_TO_READ,
  toOptionPage,
  type OptionPage,
} from "@/shared/lib/options/option-page";
import { prisma } from "@/shared/lib/prisma";
import { companyScope } from "../company-scope";

export async function searchCompaniesQuery(
  search: string | undefined,
): Promise<OptionPage> {
  const context = await requirePermission("contacts.view");
  const companies = await prisma.company.findMany({
    where: companyScope.where(context, {
      organizationId: context.organizationId,
      archivedAt: null,
      ...(search === undefined
        ? {}
        : {
            OR: [
              { name: containsText(search) },
              { identifierValue: containsText(search) },
            ],
          }),
    }),
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: OPTIONS_TO_READ,
  });
  return toOptionPage(
    companies.map(({ id, name }) => ({ value: id, label: name })),
  );
}
