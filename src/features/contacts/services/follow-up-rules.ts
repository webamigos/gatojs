import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import { isAllowedDueOn } from "../contracts/follow-up-day";
import type { FollowUpState } from "../contracts/follow-up.types";
import { isMember } from "./company-owner";
import { refusal } from "./refusal";

export function followUpState(dueOn: string, today: string): FollowUpState {
  throw new Error("not implemented");
}

export function assertDueOn(
  { timezone }: Pick<OrgContext, "timezone">,
  dueOn: string,
): void {
  throw new Error("not implemented");
}

export async function assertReasonExists(
  tx: DataScopeClient,
  { organizationId }: Pick<OrgContext, "organizationId">,
  reasonId: string | null,
): Promise<void> {
  throw new Error("not implemented");
}

export async function assertAssigneeIsMember(
  tx: DataScopeClient,
  { organizationId }: Pick<OrgContext, "organizationId">,
  assigneeId: string | null,
): Promise<void> {
  throw new Error("not implemented");
}
