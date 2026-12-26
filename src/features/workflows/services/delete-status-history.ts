import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { TransitionActor } from "./actor";

export async function deleteStatusHistory(
  tx: WorkflowTransaction,
  { key }: Workflow,
  { organizationId }: TransitionActor,
  recordId: string,
): Promise<void> {
  await tx.statusChange.deleteMany({
    where: { organizationId, workflow: key, recordId },
  });
}
