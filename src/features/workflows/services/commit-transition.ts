import type { EmitResult } from "@/shared/lib/events/event-bus";
import { prisma } from "@/shared/lib/prisma";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";
import {
  applyTransitionWithActor,
  type TransitionCondition,
} from "./apply-transition";
import {
  auditAppliedTransition,
  type TransitionAuditChannel,
} from "./audit-transition";

export type Announce<Result extends EmitResult | void> = (
  tx: WorkflowTransaction,
  change: StatusTransition,
) => Promise<Result>;

export interface CommitOptions {
  auditChannel?: TransitionAuditChannel;
}

export async function commitTransition(
  workflow: Workflow,
  actor: TransitionActor,
  input: TransitionInput,
  announce: Announce<void> | Announce<EmitResult>,
  condition: TransitionCondition = {},
  { auditChannel }: CommitOptions = {},
): Promise<StatusTransition> {
  const { applied, announced } = await prisma.$transaction(async (tx) => {
    const applied = await applyTransitionWithActor(
      tx,
      workflow,
      actor,
      input,
      condition,
    );
    const { change } = applied;
    // WHY: an approval that is not the last one changes no status, so nobody is told.
    const announced =
      change.from === change.to ? undefined : await announce(tx, change);
    return { applied, announced };
  });
  // WHY: the change is saved, so a query that fails here must not stop afterCommit.
  await auditAppliedTransition(workflow, actor, applied, auditChannel);
  if (announced !== undefined) {
    await announced.afterCommit();
  }
  return applied.change;
}
