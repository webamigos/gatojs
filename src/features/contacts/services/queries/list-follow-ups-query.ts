import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage, type PageWindow } from "@/shared/lib/list/load-page";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { PaginatedResult } from "@/shared/types/common";
import { readFollowUpListFilters } from "../../contracts/follow-up-list.schemas";
import type { FollowUpRow } from "../../contracts/follow-up.types";
import { followUpListWhere } from "../follow-up-filters";
import { openFollowUps } from "../open-follow-ups";
import { toFollowUpView } from "../follow-up-view";

export async function listFollowUpsQuery(
  input: unknown,
): Promise<PaginatedResult<FollowUpRow>> {
  const context = await requirePermission("contacts.view");
  const filters = readFollowUpListFilters(input);
  const today = calendarDayInTimeZone(new Date(), context.timezone);
  const { count, find } = openFollowUps(
    context,
    followUpListWhere(context, filters, today),
  );

  async function findRows(window: PageWindow): Promise<FollowUpRow[]> {
    return (await find(window)).map((row) => ({
      ...toFollowUpView(row, today),
      phone: row.person?.phone ?? row.company?.phone ?? null,
    }));
  }

  return loadPage({
    page: filters.page,
    pageSize: filters.pageSize,
    groups: [{ count, find: findRows }],
  });
}
