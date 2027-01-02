import type { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { ListGroup } from "@/shared/lib/list/load-page";
import { prisma } from "@/shared/lib/prisma";
import { byDay, FOLLOW_UP_ROW_FIELDS } from "./follow-up-view";
import { visibleFollowUps } from "./visible-follow-ups";

type OpenFollowUp = Prisma.FollowUpGetPayload<{
  select: typeof FOLLOW_UP_ROW_FIELDS;
}>;

export function openFollowUps(
  context: OrgContext,
  chosen: Prisma.FollowUpWhereInput,
): ListGroup<OpenFollowUp> {
  const groups = visibleFollowUps(context).map((visible) => ({
    organizationId: context.organizationId,
    closedAt: null,
    AND: [chosen, visible],
  }));

  return {
    count: async () => {
      const counts = await Promise.all(
        groups.map((where) => prisma.followUp.count({ where })),
      );
      return counts.reduce((sum, rows) => sum + rows, 0);
    },
    // WHY: the order goes across the groups, so a page is cut from the first rows of each of them.
    // Only ids and days are read for the rows before the page.
    find: async ({ skip, take }) => {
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
            select: FOLLOW_UP_ROW_FIELDS,
          }),
        ),
      );
      return rows.flat().sort(byDay);
    },
  };
}
