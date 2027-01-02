import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { archivedOnly } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage } from "@/shared/lib/list/load-page";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import {
  readCompanyListFilters,
  type CompanyListFilters,
} from "../../contracts/company-list.schemas";
import type { CompanyRow } from "../../contracts/company.types";
import { companyScope } from "../company-scope";
import { companySearchWhere } from "../company-search";

const ROW = {
  id: true,
  name: true,
  identifierValue: true,
  city: true,
  owner: { select: { name: true } },
  group: { select: { name: true } },
} as const satisfies Prisma.CompanySelect;

function orderOf({
  sortBy,
  sortDir,
}: CompanyListFilters): Prisma.CompanyOrderByWithRelationInput {
  return sortBy === "city"
    ? { city: { sort: sortDir, nulls: "last" } }
    : { name: sortDir };
}

function toRow({
  owner,
  group,
  ...company
}: Prisma.CompanyGetPayload<{ select: typeof ROW }>): CompanyRow {
  return {
    ...company,
    ownerName: owner?.name ?? null,
    groupName: group?.name ?? null,
  };
}

export async function listCompaniesQuery(
  input: unknown,
): Promise<PaginatedResult<CompanyRow>> {
  const context = await requirePermission("contacts.view");
  const filters = readCompanyListFilters(input);
  const { page, pageSize, search, archived, ownerId, groupId } = filters;
  const where = companyScope.where(context, {
    ...companySearchWhere(search),
    ...(ownerId === undefined ? {} : { ownerId }),
    ...(groupId === undefined ? {} : { groupId }),
    organizationId: context.organizationId,
    archivedAt: archived ? archivedOnly : null,
  });
  const result = await loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.company.count({ where }),
        find: (window) =>
          prisma.company.findMany({
            ...window,
            where,
            orderBy: [orderOf(filters), { name: "asc" }, { id: "asc" }],
            select: ROW,
          }),
      },
    ],
  });
  return { ...result, items: result.items.map(toRow) };
}
