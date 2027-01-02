import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { dayToDateColumn } from "@/shared/lib/timezone";
import type { PlannedFollowUp } from "../contracts/follow-up.schemas";
import { isMember } from "./company-owner";
import {
  assertAssigneeIsMember,
  assertDueOn,
  assertReasonExists,
} from "./follow-up-rules";

interface Parties {
  companyId: string | null;
  personId: string | null;
}

// WHY: a superadmin in service mode is not a member, so nobody is set instead of them.
async function memberOrNobody(
  tx: DataScopeClient,
  { organizationId, userId }: OrgContext,
): Promise<string | null> {
  return (await isMember(tx, organizationId, userId)) ? userId : null;
}

// WHY: the caller has checked the company and the person, and holds the lock of the person.
export async function planFollowUp(
  tx: DataScopeClient,
  context: OrgContext,
  { dueOn, reasonId, note, assigneeId: typed }: PlannedFollowUp,
  { companyId, personId }: Parties,
): Promise<Parties & { followUpId: string }> {
  assertDueOn(context, dueOn);
  await assertReasonExists(tx, context, reasonId);
  const assigneeId =
    typed === undefined ? await memberOrNobody(tx, context) : typed;
  await assertAssigneeIsMember(tx, context, assigneeId);
  const { id } = await tx.followUp.create({
    data: {
      organizationId: context.organizationId,
      companyId,
      personId,
      dueOn: dayToDateColumn(dueOn),
      reasonId,
      note,
      assigneeId,
      createdById: context.userId,
    },
    select: { id: true },
  });
  return { followUpId: id, companyId, personId };
}
