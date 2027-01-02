import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { rowsOfWindow, toOffsetPage } from "@/shared/lib/list/offset-window";
import { calendarDayInTimeZone, dateColumnToDay } from "@/shared/lib/timezone";
import {
  ASSIGNEE_EVERYONE,
  ASSIGNEE_MINE,
} from "../../contracts/follow-up-list.schemas";
import type {
  OpenFollowUps,
  OpenFollowUpsInput,
} from "../../contracts/contacts-for-ai.schemas";
import { followUpListWhere } from "../follow-up-filters";
import { openFollowUps } from "../open-follow-ups";
import { personName } from "../person-fields";

export async function findFollowUpsQuery({
  state,
  mine = false,
  ...window
}: OpenFollowUpsInput): Promise<OpenFollowUps> {
  const context = await requirePermission("contacts.view");
  const today = calendarDayInTimeZone(new Date(), context.timezone);
  const chosen = followUpListWhere(
    context,
    {
      assignee: mine ? ASSIGNEE_MINE : ASSIGNEE_EVERYONE,
      reason: undefined,
      state,
    },
    today,
  );
  const rows = await openFollowUps(context, chosen).find(rowsOfWindow(window));
  const { items, hasMore } = toOffsetPage(rows, window);
  return {
    items: items.map(({ id, dueOn, company, person, reason, assignee }) => ({
      id,
      dueOn: dateColumnToDay(dueOn),
      customer: [person && personName(person), company?.name]
        .filter(Boolean)
        .join(", "),
      reason: reason?.name ?? null,
      assigneeName: assignee?.name ?? null,
    })),
    hasMore,
  };
}
