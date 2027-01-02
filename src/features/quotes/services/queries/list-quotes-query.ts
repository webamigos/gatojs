import "server-only";

import { companyScope, personScope } from "@/features/contacts/api";
import type { Prisma } from "@/generated/prisma/client";
import { archivedOnly } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import {
  calendarDayInTimeZone,
  dateColumnToDay,
  dayToDateColumn,
} from "@/shared/lib/timezone";
import type { PaginatedResult } from "@/shared/types/common";
import type { BuyerKind } from "../../contracts/buyer-kind";
import {
  readQuoteListFilters,
  type QuoteListFilters,
} from "../../contracts/quote-list.schemas";
import { STATUSES_WITH_END, statusSchema } from "../../contracts/quote-status";
import type { QuoteRow } from "../../contracts/quote.types";
import { customerOf, privateCustomerWhere } from "../customer";
import { quoteScope } from "../quote-scope";

const DAYS_SOON = 7;

const ROW = {
  id: true,
  number: true,
  currency: true,
  company: { select: { name: true } },
  person: { select: { firstName: true, lastName: true } },
  owner: { select: { name: true } },
  currentVersion: {
    select: {
      status: true,
      validUntil: true,
      net: true,
      tax: true,
      gross: true,
    },
  },
} as const satisfies Prisma.QuoteSelect;

function endsSoonWhere(timezone: string): Prisma.QuoteVersionWhereInput {
  const today = dayToDateColumn(calendarDayInTimeZone(new Date(), timezone));
  const last = new Date(today);
  last.setUTCDate(last.getUTCDate() + DAYS_SOON);
  return {
    status: { in: [...STATUSES_WITH_END] },
    validUntil: { gte: today, lte: last },
  };
}

function versionWhere(
  { status, endsSoon }: QuoteListFilters,
  { organizationId, timezone }: { organizationId: string; timezone: string },
): Prisma.QuoteWhereInput {
  const conditions: Prisma.QuoteVersionWhereInput[] = [
    ...(status === undefined ? [] : [{ status }]),
    ...(endsSoon ? [endsSoonWhere(timezone)] : []),
  ];
  return conditions.length === 0
    ? {}
    : { currentVersion: { is: { organizationId, AND: conditions } } };
}

function searchWhere(search: string | undefined): Prisma.QuoteWhereInput {
  if (search === undefined) {
    return {};
  }
  const text = containsText(search);
  return {
    OR: [
      { number: text },
      { company: { name: text } },
      privateCustomerWhere(search),
    ],
  };
}

const WHERE_BUYER = {
  company: { companyId: { not: null } },
  person: { companyId: null },
} as const satisfies Record<BuyerKind, Prisma.QuoteWhereInput>;

function orderOf({
  sortBy,
  sortDir,
}: QuoteListFilters): Prisma.QuoteOrderByWithRelationInput {
  return sortBy === "validUntil"
    ? { currentVersion: { validUntil: sortDir } }
    : { createdAt: sortDir };
}

function toRow({
  company,
  person,
  owner,
  currentVersion,
  ...quote
}: Prisma.QuoteGetPayload<{ select: typeof ROW }>): QuoteRow[] {
  return currentVersion === null
    ? []
    : [
        {
          ...quote,
          customer: customerOf({ company, person }),
          ownerName: owner?.name ?? null,
          status: statusSchema.parse(currentVersion.status),
          validUntil: dateColumnToDay(currentVersion.validUntil),
          net: currentVersion.net.toFixed(),
          tax: currentVersion.tax.toFixed(),
          gross: currentVersion.gross.toFixed(),
        },
      ];
}

export async function listQuotesQuery(
  input: unknown,
): Promise<PaginatedResult<QuoteRow>> {
  const context = await requirePermission("quotes.view");
  const filters = readQuoteListFilters(input);
  const { page, pageSize, search, archived, ownerId, companyId, buyer } =
    filters;
  const where = quoteScope.where(context, {
    ...searchWhere(search),
    ...versionWhere(filters, context),
    ...(ownerId === undefined ? {} : { ownerId }),
    ...(companyId === undefined ? {} : { companyId }),
    ...(buyer === undefined ? {} : { AND: WHERE_BUYER[buyer] }),
    organizationId: context.organizationId,
    archivedAt: archived ? archivedOnly : null,
  });
  const result = await loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.quote.count({ where }),
        find: (window) =>
          prisma.quote.findMany({
            ...window,
            where,
            orderBy: [orderOf(filters), { id: "desc" }],
            select: {
              ...ROW,
              company: {
                select: {
                  ...companyScope.every(
                    "a person who sees a quote also sees the name of its company",
                  ),
                  name: true,
                },
              },
              person: {
                select: {
                  ...personScope.every(
                    "a person who sees a quote also sees the name of its private customer",
                  ),
                  firstName: true,
                  lastName: true,
                },
              },
            },
          }),
      },
    ],
  });
  return { ...result, items: result.items.flatMap(toRow) };
}
