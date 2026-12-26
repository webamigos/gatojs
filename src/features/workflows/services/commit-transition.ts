import { trackAudit, type OrganizationAuditEvent } from "@/shared/lib/audit";
import type { EmitResult } from "@/shared/lib/events/event-bus";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";
import { applyTransition } from "./apply-transition";

export type AnnounceTransition = (
  tx: WorkflowTransaction,
  change: StatusTransition,
) => Promise<void> | Promise<EmitResult>;

type AuditOrigin = Omit<
  OrganizationAuditEvent,
  "action" | "entityType" | "entityId" | "oldData" | "newData"
>;

export async function commitTransition(
  workflow: Workflow,
  actor: TransitionActor,
  auditOrigin: AuditOrigin,
  input: TransitionInput,
  announce: AnnounceTransition,
): Promise<OperationResult<StatusTransition>> {
  const { change, announced } = await prisma.$transaction(async (tx) => {
    const change = await applyTransition(tx, workflow, actor, input);
    return { change, announced: await announce(tx, change) };
  });
  const { recordId, transition, from, to } = change;
  await trackAudit({
    ...auditOrigin,
    action: "workflow.status_changed",
    entityType: workflow.key,
    entityId: recordId,
    oldData: { status: from },
    newData: { status: to, transition },
  });
  if (announced !== undefined) {
    await announced.afterCommit();
  }
  return { success: true, data: change };
}
