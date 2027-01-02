import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone, dateColumnToDay } from "@/shared/lib/timezone";
import {
  NO_REASON,
  readFollowUpListFilters,
} from "../../contracts/follow-up-list.schemas";
import type {
  FollowUpCounts,
  FollowUpState,
} from "../../contracts/follow-up.types";
import { assigneeWhere } from "../follow-up-filters";
import { followUpState } from "../follow-up-rules";
import { visibleFollowUps } from "../visible-follow-ups";

interface Counted {
  state: FollowUpState;
  reason: string;
  count: number;
}

function sumOf(
  rows: readonly Counted[],
  isCounted: (row: Counted) => boolean,
): number {
  return rows.filter(isCounted).reduce((sum, { count }) => sum + count, 0);
}

// WHY: a number says how many rows the list has after a click on it. So the states are counted
// with the chosen reason, and the reasons with the chosen state.
export async function countFollowUpsQuery(
  input: unknown,
): Promise<FollowUpCounts> {
  const context = await requirePermission("contacts.view");
  const { organizationId, timezone } = context;
  const { assignee, reason, state } = readFollowUpListFilters(input);
  const [reasons, groups] = await Promise.all([
    prisma.followUpReason.findMany({
      where: { organizationId },
      select: { id: true, name: true },
      orderBy: [{ nameKey: "asc" }, { id: "asc" }],
    }),
    Promise.all(
      visibleFollowUps(context).map((visible) =>
        prisma.followUp.groupBy({
          by: ["dueOn", "reasonId"],
          where: {
            organizationId,
            closedAt: null,
            AND: [assigneeWhere(context, assignee), visible],
          },
          _count: { _all: true },
        }),
      ),
    ),
  ]);
  const today = calendarDayInTimeZone(new Date(), timezone);
  const rows = groups.flat().map(({ dueOn, reasonId, _count }) => ({
    state: followUpState(dateColumnToDay(dueOn), today),
    reason: reasonId ?? NO_REASON,
    count: _count._all,
  }));
  const withState = (counted: FollowUpState) =>
    sumOf(
      rows,
      (row) =>
        row.state === counted &&
        (reason === undefined || row.reason === reason),
    );
  const withReason = (counted: string) =>
    sumOf(
      rows,
      (row) =>
        row.reason === counted && (state === undefined || row.state === state),
    );
  return {
    states: {
      overdue: withState("overdue"),
      today: withState("today"),
      later: withState("later"),
    },
    reasons: reasons.map(({ id, name }) => ({
      id,
      name,
      count: withReason(id),
    })),
    withoutReason: withReason(NO_REASON),
  };
}
