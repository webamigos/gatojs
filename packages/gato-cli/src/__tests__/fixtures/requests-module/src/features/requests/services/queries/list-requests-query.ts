import type { Prisma } from "@/generated/prisma/client";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { loadPage } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import { readRequestListFilters } from "../../contracts/request-list.schemas";
import type { RequestRow } from "../../contracts/request.types";

function searchWhere(search: string | undefined): Prisma.RequestWhereInput {
  if (search === undefined) {
    return {};
  }
  const text = containsText(search);
  return { OR: [{ number: text }, { title: text }] };
}

export async function listRequestsQuery(
  input: unknown,
): Promise<PaginatedResult<RequestRow>> {
  const { organizationId } = await requireModuleAccess("requests");
  const { page, pageSize, search, sortBy, sortDir } =
    readRequestListFilters(input);
  const where = { organizationId, ...searchWhere(search) };
  return loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.request.count({ where }),
        find: (window) =>
          prisma.request.findMany({
            ...window,
            where,
            orderBy: [
              { [sortBy]: sortDir },
              { createdAt: "desc" },
              { id: "asc" },
            ],
            select: { id: true, number: true, title: true, createdAt: true },
          }),
      },
    ],
  });
}
