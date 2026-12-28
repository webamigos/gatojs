import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { RecordKey } from "./status-model";

// WHY: approvals and imports of one record wait for each other, so two last approvals do not
// miss each other and two imports never both write a history. An ordinary transition does not lock.
export function lockRecord(
  tx: WorkflowTransaction,
  { key }: Pick<Workflow, "key">,
  { id, organizationId }: RecordKey,
): Promise<void> {
  return lockForOrganization(tx, organizationId, `workflow:${key}:${id}`);
}
