import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";
import { addStatusChange } from "./status-history";
import { readRecord, recordKey } from "./status-model";

export async function startWorkflow(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  recordId: string,
): Promise<void> {
  const record = await readRecord(tx, workflow, recordKey(actor, recordId));
  const status = String(record[workflow.field]);
  if (!Object.hasOwn(workflow.statuses, status)) {
    throw new Error(
      `workflow ${workflow.key}: status ${status} is not declared`,
    );
  }
  await addStatusChange(tx, workflow, actor, { recordId, toStatus: status });
}
