import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";
import { refusal } from "./refusal";
import { recordKey, restartSince } from "./status-model";

export async function restartWaiting(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  recordId: string,
): Promise<void> {
  if (workflow.since === undefined) {
    throw new Error(`workflow ${workflow.key}: restartWaiting needs since`);
  }
  if (!(await restartSince(tx, workflow, recordKey(actor, recordId)))) {
    throw refusal("workflows.record-not-found");
  }
}
