import type { Prisma, Request } from "@/generated/prisma/client";
import { archivedOnly } from "@/shared/lib/archive/archive-state";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { loadPage } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import { readRequestListFilters } from "../../contracts/request-list.schemas";

function searchWhere(
  search: string | undefined,
  archived: boolean,
): Prisma.RequestWhereInput {
  if (search === undefined) {
    return {};
  }
  const text = containsText(search);
  return {
    OR: [
      { number: text },
      { title: text },
      ...(archived ? [{ archiveReason: text }] : []),
    ],
  };
}

export async function listRequestsQuery(
  input: unknown,
): Promise<PaginatedResult<Request>> {
  const { organizationId } = await requireModuleAccess("requests");
  const { page, pageSize, search, sortBy, sortDir, archived } =
    readRequestListFilters(input);
  const where = {
    organizationId,
    archivedAt: archived ? archivedOnly : null,
    ...searchWhere(search, archived),
  };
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
          }),
      },
    ],
  });
}
