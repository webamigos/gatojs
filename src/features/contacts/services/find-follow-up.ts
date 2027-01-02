import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { dateColumnToDay } from "@/shared/lib/timezone";
import { partiesOf } from "./parties";
import { lockPerson } from "./person-lock";
import { refusal } from "./refusal";

const NOT_FOUND = "core.record-not-found";

// WHY: a follow-up is on a list only while its company and its person are active and visible,
// and only then can it be changed.
export async function findFollowUpToChange(
  tx: DataScopeClient,
  context: OrgContext,
  { id, version }: { id: string; version: string },
) {
  const followUp = await tx.followUp.findFirst({
    where: { id, organizationId: context.organizationId },
    select: {
      companyId: true,
      personId: true,
      dueOn: true,
      reasonId: true,
      note: true,
      assigneeId: true,
      closedAt: true,
      updatedAt: true,
    },
  });
  if (followUp === null) {
    throw refusal(NOT_FOUND);
  }
  const { dueOn, closedAt, updatedAt, ...fields } = followUp;
  if (fields.personId !== null) {
    await lockPerson(tx, context, fields.personId);
  }
  const parties = await partiesOf(tx, context, fields);
  if (!parties.every((party) => party?.archivedAt === null)) {
    throw refusal(NOT_FOUND);
  }
  if (recordVersion(updatedAt) !== version) {
    throw refusal("core.record-changed");
  }
  if (closedAt !== null) {
    throw refusal("contacts.follow-up-closed");
  }
  return { ...fields, dueOn: dateColumnToDay(dueOn) };
}
