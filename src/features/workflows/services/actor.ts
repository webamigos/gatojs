import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type { WorkflowTransaction } from "../define-workflow";

export type TransitionActor = OrgContext | OrganizationJobContext;

// WHY: a job skips the permission check, so the test looks for a field that only a job has;
// anything else is treated as a person.
export function isJob(actor: TransitionActor): actor is OrganizationJobContext {
  return Object.hasOwn(actor, "jobId");
}

export async function existingUserId(
  database: Pick<WorkflowTransaction, "user">,
  actor: TransitionActor,
): Promise<string | null> {
  if (!isJob(actor)) {
    return actor.userId;
  }
  if (actor.actorUserId === null) {
    return null;
  }
  const user = await database.user.findUnique({
    where: { id: actor.actorUserId },
    select: { id: true },
  });
  return user?.id ?? null;
}
