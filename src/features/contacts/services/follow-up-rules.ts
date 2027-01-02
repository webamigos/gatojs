import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import { isAllowedDueOn } from "../contracts/follow-up-day";
import type { FollowUpState } from "../contracts/follow-up.types";
import { isMember } from "./company-owner";
import { refusal } from "./refusal";

export function followUpState(dueOn: string, today: string): FollowUpState {
  if (dueOn === today) {
    return "today";
  }
  return dueOn < today ? "overdue" : "later";
}

export function assertDueOn(
  { timezone }: Pick<OrgContext, "timezone">,
  dueOn: string,
): void {
  if (!isAllowedDueOn(dueOn, calendarDayInTimeZone(new Date(), timezone))) {
    throw refusal("core.invalid-input");
  }
}

export async function assertReasonExists(
  tx: DataScopeClient,
  { organizationId }: Pick<OrgContext, "organizationId">,
  reasonId: string | null,
): Promise<void> {
  const reason =
    reasonId === null ||
    (await tx.followUpReason.findFirst({
      where: { id: reasonId, organizationId },
      select: { id: true },
    }));
  if (reason === null) {
    throw refusal("contacts.reason-not-found");
  }
}

export async function assertAssigneeIsMember(
  tx: DataScopeClient,
  { organizationId }: Pick<OrgContext, "organizationId">,
  assigneeId: string | null,
): Promise<void> {
  if (
    assigneeId !== null &&
    !(await isMember(tx, organizationId, assigneeId))
  ) {
    throw refusal("contacts.assignee-not-member");
  }
}
