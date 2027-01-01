import type { Prisma, StatusChange } from "@/generated/prisma/client";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import {
  existingUserId,
  isExternal,
  isJob,
  type TransitionActor,
} from "./actor";

type ChangeOrigin = Pick<StatusChange, "source"> &
  Partial<Pick<StatusChange, "impersonatedBy">>;

function originOf(actor: TransitionActor): ChangeOrigin {
  if (isExternal(actor)) {
    return { source: "external" };
  }
  return isJob(actor)
    ? { source: "system" }
    : { source: "user", impersonatedBy: actor.impersonatedBy };
}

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
  return tx.statusChange.create({
    data: {
      ...change,
      ...originOf(actor),
      organizationId,
      serviceMode,
      workflow: key,
      actorUserId: await existingUserId(tx, actor),
    },
    select: { id: true, actorUserId: true },
  });
}
