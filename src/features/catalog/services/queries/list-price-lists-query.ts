import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { archivedOnly } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { PaginatedResult } from "@/shared/types/common";
import { readPriceListFilters } from "../../contracts/price-list.schemas";
import type { PriceListRow } from "../../contracts/price.types";
import { periodOf } from "../price-list-period";
import { priceListState } from "../price-list-state";

export async function listPriceListsQuery(
  input: unknown,
): Promise<PaginatedResult<PriceListRow>> {
  const { organizationId, timezone } = await requirePermission("catalog.view");
  const { page, pageSize, search, archived, sortDir } =
    readPriceListFilters(input);
  const where = {
    ...(search === undefined ? {} : { name: containsText(search) }),
    organizationId,
    archivedAt: archived ? archivedOnly : null,
  } satisfies Prisma.PriceListWhereInput;
  const result = await loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.priceList.count({ where }),
        find: (window) =>
          prisma.priceList.findMany({
            ...window,
            where,
            orderBy: [{ name: sortDir }, { id: "asc" }],
            select: {
              id: true,
              name: true,
              currency: true,
              forEveryone: true,
              validFrom: true,
              validTo: true,
              groups: {
                where: { organizationId },
                orderBy: [{ group: { nameKey: "asc" } }, { id: "asc" }],
                select: { group: { select: { name: true } } },
              },
            },
          }),
      },
    ],
  });
  const today = calendarDayInTimeZone(new Date(), timezone);
  return {
    ...result,
    items: result.items.map(({ groups, validFrom, validTo, ...list }) => {
      const period = periodOf({ validFrom, validTo });
      return {
        ...list,
        ...period,
        groupNames: groups.map(({ group }) => group.name),
        state: priceListState(period, today),
      };
    }),
  };
}
