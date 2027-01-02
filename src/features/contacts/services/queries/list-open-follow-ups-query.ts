import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone, dateColumnToDay } from "@/shared/lib/timezone";
import type { FollowUpView } from "../../contracts/follow-up.types";
import { companyScope } from "../company-scope";
import { followUpState } from "../follow-up-rules";
import { PERSON_NAME_FIELDS, personName } from "../person-fields";
import { personScope } from "../person-scope";
import { visibleFollowUps } from "../visible-follow-ups";

const SHOWN = 20;
const CHECKED = "visibleFollowUps leaves only what this person may see";

interface DueRow {
  id: string;
  dueOn: Date;
}

function byDay(one: DueRow, other: DueRow): number {
  return (
    one.dueOn.getTime() - other.dueOn.getTime() || (one.id < other.id ? -1 : 1)
  );
}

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
        select: {
          id: true,
          updatedAt: true,
          dueOn: true,
          note: true,
          reason: { select: { id: true, name: true } },
          assignee: { select: { id: true, name: true } },
          company: {
            select: { ...companyScope.every(CHECKED), id: true, name: true },
          },
          person: {
            select: {
              ...personScope.every(CHECKED),
              ...PERSON_NAME_FIELDS,
              id: true,
            },
          },
        },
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
    .map(({ updatedAt, dueOn, person, ...followUp }) => {
      const day = dateColumnToDay(dueOn);
      return {
        ...followUp,
        version: recordVersion(updatedAt),
        dueOn: day,
        state: followUpState(day, today),
        person: person && { id: person.id, name: personName(person) ?? "" },
      };
    });
}
