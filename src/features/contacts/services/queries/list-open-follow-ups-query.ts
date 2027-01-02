import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { FollowUpView } from "../../contracts/follow-up.types";
import { byDay, FOLLOW_UP_FIELDS, toFollowUpView } from "../follow-up-view";
import { visibleFollowUps } from "../visible-follow-ups";

const SHOWN = 20;

export async function listOpenFollowUpsQuery(
  about: { companyId: string } | { personId: string },
): Promise<FollowUpView[]> {
  const context = await requirePermission("contacts.view");
  if (!Object.values(about).every(isId)) {
    return [];
  }
  const { organizationId, timezone } = context;
  const pages = await Promise.all(
    visibleFollowUps(context).map((visible) =>
      prisma.followUp.findMany({
        where: { organizationId, closedAt: null, AND: [about, visible] },
        select: FOLLOW_UP_FIELDS,
        orderBy: [{ dueOn: "asc" }, { id: "asc" }],
        take: SHOWN,
      }),
    ),
  );
  const today = calendarDayInTimeZone(new Date(), timezone);
  return pages
    .flat()
    .sort(byDay)
    .slice(0, SHOWN)
    .map((followUp) => toFollowUpView(followUp, today));
}
