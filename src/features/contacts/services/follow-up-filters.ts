import type { Prisma } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { dayToDateColumn } from "@/shared/lib/timezone";
import {
  ASSIGNEE_EVERYONE,
  ASSIGNEE_MINE,
  ASSIGNEE_NOBODY,
  NO_REASON,
  type FollowUpListFilters,
} from "../contracts/follow-up-list.schemas";
import type { FollowUpState } from "../contracts/follow-up.types";

export function assigneeWhere(
  { userId }: Pick<OrgContext, "userId">,
  assignee: string,
): Prisma.FollowUpWhereInput {
  switch (assignee) {
    case ASSIGNEE_EVERYONE:
      return {};
    case ASSIGNEE_NOBODY:
      return { assigneeId: null };
    case ASSIGNEE_MINE:
      return { assigneeId: userId };
    default:
      return { assigneeId: assignee };
  }
}

function reasonWhere(reason: string | undefined): Prisma.FollowUpWhereInput {
  if (reason === undefined) {
    return {};
  }
  return { reasonId: reason === NO_REASON ? null : reason };
}

function stateWhere(
  state: FollowUpState | undefined,
  today: string,
): Prisma.FollowUpWhereInput {
  const day = dayToDateColumn(today);
  switch (state) {
    case "overdue":
      return { dueOn: { lt: day } };
    case "today":
      return { dueOn: day };
    case "later":
      return { dueOn: { gt: day } };
    default:
      return {};
  }
}

export function followUpListWhere(
  context: Pick<OrgContext, "userId">,
  {
    assignee,
    reason,
    state,
  }: Pick<FollowUpListFilters, "assignee" | "reason" | "state">,
  today: string,
): Prisma.FollowUpWhereInput {
  return {
    ...assigneeWhere(context, assignee),
    ...reasonWhere(reason),
    ...stateWhere(state, today),
  };
}
