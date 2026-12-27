import type { TransitionInput } from "../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";
import { refusal } from "./refusal";
import { readRecord, recordKey, restartSince } from "./status-model";

export async function restartWaiting(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  { recordId, from }: Pick<TransitionInput, "recordId" | "from">,
): Promise<void> {
  if (workflow.since === undefined) {
    throw new Error(`workflow ${workflow.key}: restartWaiting needs since`);
  }
  const key = recordKey(actor, recordId);
  // WHY: Prisma drops an undefined condition, so a missing status would match every status.
  if (!Object.hasOwn(workflow.statuses, from)) {
    throw refusal("workflows.status-changed");
  }
  if (!(await restartSince(tx, workflow, key, from))) {
    await readRecord(tx, workflow, key);
    throw refusal("workflows.status-changed");
  }
}
