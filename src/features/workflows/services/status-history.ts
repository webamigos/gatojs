import type { StatusChange } from "@/generated/prisma/client";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import { isJob, type TransitionActor } from "./actor";

function actorColumns(actor: TransitionActor) {
  const { organizationId, serviceMode } = actor;
  return isJob(actor)
    ? {
        organizationId,
        serviceMode,
        source: "system",
        actorUserId: actor.actorUserId,
      }
    : {
        organizationId,
        serviceMode,
        source: "user",
        actorUserId: actor.userId,
        impersonatedBy: actor.impersonatedBy,
      };
}

export async function addStatusChange(
  tx: WorkflowTransaction,
  { key }: Workflow,
  actor: TransitionActor,
  change: Pick<StatusChange, "recordId" | "toStatus"> &
    Partial<Pick<StatusChange, "transition" | "fromStatus" | "reason">>,
): Promise<string> {
  const { id } = await tx.statusChange.create({
    data: { ...change, ...actorColumns(actor), workflow: key },
    select: { id: true },
  });
  return id;
}
