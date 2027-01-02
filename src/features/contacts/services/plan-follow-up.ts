import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { dayToDateColumn } from "@/shared/lib/timezone";
import type { PlannedFollowUp } from "../contracts/follow-up.schemas";
import {
  assertAssigneeIsMember,
  assertDueOn,
  assertReasonExists,
} from "./follow-up-rules";

interface Parties {
  companyId: string | null;
  personId: string | null;
}

// WHY: the caller has checked the company and the person, and holds the lock of the person.
export async function planFollowUp(
  tx: DataScopeClient,
  context: OrgContext,
  { dueOn, reasonId, note, assigneeId = context.userId }: PlannedFollowUp,
  { companyId, personId }: Parties,
): Promise<Parties & { followUpId: string }> {
  assertDueOn(context, dueOn);
  await assertReasonExists(tx, context, reasonId);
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
