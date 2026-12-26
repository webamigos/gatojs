import type { EmitResult } from "@/shared/lib/events/event-bus";
import { prisma } from "@/shared/lib/prisma";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";
import { applyTransition } from "./apply-transition";
import { auditTransition } from "./audit-transition";

export type Announce<Result extends EmitResult | void> = (
  tx: WorkflowTransaction,
  change: StatusTransition,
) => Promise<Result>;

export async function commitTransition(
  workflow: Workflow,
  actor: TransitionActor,
  input: TransitionInput,
  announce: Announce<void> | Announce<EmitResult>,
): Promise<StatusTransition> {
  const { change, announced } = await prisma.$transaction(async (tx) => {
    const change = await applyTransition(tx, workflow, actor, input);
    return { change, announced: await announce(tx, change) };
  });
  await auditTransition(workflow, actor, change);
  if (announced !== undefined) {
    await announced.afterCommit();
  }
  return change;
}
