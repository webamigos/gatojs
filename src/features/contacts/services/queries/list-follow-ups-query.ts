import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage, type PageWindow } from "@/shared/lib/list/load-page";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { PaginatedResult } from "@/shared/types/common";
import { readFollowUpListFilters } from "../../contracts/follow-up-list.schemas";
import type { FollowUpRow } from "../../contracts/follow-up.types";
import { followUpListWhere } from "../follow-up-filters";
import { byDay, FOLLOW_UP_FIELDS, toFollowUpView } from "../follow-up-view";
import { visibleFollowUps } from "../visible-follow-ups";

const ROW_FIELDS = {
  ...FOLLOW_UP_FIELDS,
  company: { select: { ...FOLLOW_UP_FIELDS.company.select, phone: true } },
  person: { select: { ...FOLLOW_UP_FIELDS.person.select, phone: true } },
} satisfies Prisma.FollowUpSelect;

export async function listFollowUpsQuery(
  input: unknown,
): Promise<PaginatedResult<FollowUpRow>> {
  const context = await requirePermission("contacts.view");
  const { organizationId, timezone } = context;
  const filters = readFollowUpListFilters(input);
  const today = calendarDayInTimeZone(new Date(), timezone);
  const chosen = followUpListWhere(context, filters, today);
  const groups = visibleFollowUps(context).map((visible) => ({
    organizationId,
    closedAt: null,
    AND: [chosen, visible],
  }));

  async function count(): Promise<number> {
    const counts = await Promise.all(
      groups.map((where) => prisma.followUp.count({ where })),
    );
    return counts.reduce((sum, rows) => sum + rows, 0);
  }

  // WHY: the order goes across the groups, so a page is cut from the first rows of each of them.
  // Only ids and days are read for the rows before the page.
  async function find({ skip, take }: PageWindow): Promise<FollowUpRow[]> {
    const firstRows = await Promise.all(
      groups.map((where) =>
        prisma.followUp.findMany({
          where,
          select: { id: true, dueOn: true },
          orderBy: [{ dueOn: "asc" }, { id: "asc" }],
          take: skip + take,
        }),
      ),
    );
    const ids = firstRows
      .flat()
      .sort(byDay)
      .slice(skip, skip + take)
      .map(({ id }) => id);
    const rows = await Promise.all(
      groups.map((where) =>
        prisma.followUp.findMany({
          where: { ...where, id: { in: ids } },
          select: ROW_FIELDS,
        }),
      ),
    );
    return rows
      .flat()
      .sort(byDay)
      .map((row) => ({
        ...toFollowUpView(row, today),
        phone: row.person?.phone ?? row.company?.phone ?? null,
      }));
  }

  return loadPage({
    page: filters.page,
    pageSize: filters.pageSize,
    groups: [{ count, find }],
  });
}
