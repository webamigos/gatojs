import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import type { RecordKey } from "./status-model";

// WHY: a transition, an approval and an import of one record wait for each other, so two last
// approvals do not miss each other and an imported history never lands next to a new row.
export function lockRecord(
  tx: WorkflowTransaction,
  { key }: Pick<Workflow, "key">,
  { id, organizationId }: RecordKey,
): Promise<void> {
  return lockForOrganization(tx, organizationId, `workflow:${key}:${id}`);
}
