import { isId } from "@/shared/lib/ids";
import type {
  Workflow,
  WorkflowTransaction,
  WorkflowTransition,
} from "../define-workflow";
import type { TransitionActor } from "./actor";
import { refusal } from "./refusal";

export type WorkflowRecord = Parameters<
  NonNullable<WorkflowTransition["refuse"]>
>[0] &
  Readonly<Record<string, unknown>>;

interface RecordKey {
  id: string;
  organizationId: string;
}

interface StatusDelegate {
  findFirst(args: { where: RecordKey }): Promise<WorkflowRecord | null>;
  updateMany(args: {
    where: RecordKey;
    data: Readonly<Record<string, string>>;
  }): Promise<{ count: number }>;
}

type WorkflowColumn = Pick<Workflow, "model" | "field">;

function delegateOf(
  tx: WorkflowTransaction,
  { model }: WorkflowColumn,
): StatusDelegate {
  const name = model.charAt(0).toLowerCase() + model.slice(1);
  return tx[name as keyof WorkflowTransaction] as unknown as StatusDelegate;
}

// WHY: Prisma drops an undefined condition, so a missing id would match every record.
export function findRecordKey(
  { organizationId }: Pick<TransitionActor, "organizationId">,
  id: string,
): RecordKey | null {
  return isId(id) ? { id, organizationId } : null;
}

export function recordKey(actor: TransitionActor, id: string): RecordKey {
  const key = findRecordKey(actor, id);
  if (key === null) {
    throw refusal("workflows.record-not-found");
  }
  return key;
}

export async function readRecord(
  tx: WorkflowTransaction,
  column: WorkflowColumn,
  { id, organizationId }: RecordKey,
): Promise<WorkflowRecord> {
  const record = await delegateOf(tx, column).findFirst({
    where: { id, organizationId },
  });
  if (record === null) {
    throw refusal("workflows.record-not-found");
  }
  return record;
}

export async function moveStatus(
  tx: WorkflowTransaction,
  column: WorkflowColumn,
  { id, organizationId }: RecordKey,
  { from, to }: { from: string; to: string },
): Promise<boolean> {
  const { count } = await delegateOf(tx, column).updateMany({
    where: { id, organizationId, [column.field]: from },
    data: { [column.field]: to },
  });
  return count === 1;
}
