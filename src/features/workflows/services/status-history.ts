import type { Prisma, StatusChange } from "@/generated/prisma/client";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import { existingUserId, isJob, type TransitionActor } from "./actor";

export async function addStatusChange(
  tx: WorkflowTransaction,
  { key }: Workflow,
  actor: TransitionActor,
  change: Pick<StatusChange, "recordId" | "toStatus"> &
    Partial<
      Pick<
        StatusChange,
        "transition" | "fromStatus" | "reason" | "approvalRound" | "approvalFor"
      >
    > & { keptValues?: Prisma.InputJsonObject },
): Promise<Pick<StatusChange, "id" | "actorUserId">> {
  const { organizationId, serviceMode } = actor;
  const origin = isJob(actor)
    ? { source: "system" }
    : { source: "user", impersonatedBy: actor.impersonatedBy };
  return tx.statusChange.create({
    data: {
      ...change,
      ...origin,
      organizationId,
      serviceMode,
      workflow: key,
      actorUserId: await existingUserId(tx, actor),
    },
    select: { id: true, actorUserId: true },
  });
}
