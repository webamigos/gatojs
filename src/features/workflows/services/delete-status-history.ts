import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";
import { recordKey } from "./status-model";

export async function deleteStatusHistory(
  tx: WorkflowTransaction,
  { key }: Workflow,
  actor: TransitionActor,
  recordId: string,
): Promise<void> {
  const { id, organizationId } = recordKey(actor, recordId);
  await tx.statusChange.deleteMany({
    where: { organizationId, workflow: key, recordId: id },
  });
}
