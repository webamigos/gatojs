import { isId } from "@/shared/lib/ids";
import type {
  Workflow,
  WorkflowTransaction,
  WorkflowTransition,
} from "../define-workflow";
import type { TransitionActor } from "./actor";
import { refusal } from "./refusal";

export type RecordFields = Readonly<Record<string, unknown>>;

export type WorkflowRecord = Parameters<
  NonNullable<WorkflowTransition["refuse"]>
>[0] &
  RecordFields;

export interface RecordKey {
  id: string;
  organizationId: string;
}

interface DateRange {
  gte: Date;
  lt: Date;
}

interface WaitingBlock {
  organizationId: string;
  statuses: string[];
  narrowedBy: object;
  after: string | undefined;
  size: number;
}

type StatusCondition = RecordKey & Readonly<Record<string, string | DateRange>>;

interface StatusDelegate {
  findFirst(args: { where: RecordKey }): Promise<WorkflowRecord | null>;
  findMany(args: {
    where: Readonly<Record<string, unknown>>;
    orderBy: Readonly<Record<string, "asc">>[];
    take: number;
    cursor?: { id: string };
    skip?: number;
  }): Promise<WorkflowRecord[]>;
  updateMany(args: {
    where: StatusCondition;
    data: Readonly<Record<string, string | Date>>;
  }): Promise<{ count: number }>;
}

type WorkflowColumn = Pick<Workflow, "model" | "field" | "since">;

type Database = Omit<WorkflowTransaction, "$disconnect">;

function delegateOf(
  database: Database,
  { model }: WorkflowColumn,
): StatusDelegate {
  const name = model.charAt(0).toLowerCase() + model.slice(1);
  return database[name as keyof Database] as unknown as StatusDelegate;
}

// WHY: Prisma drops an undefined condition, so a missing id would match every record. Lower
// case, because the lock of the approvals compares text, not a UUID.
export function findRecordKey(
  { organizationId }: Pick<TransitionActor, "organizationId">,
  id: string,
): RecordKey | null {
  return isId(id) ? { id: id.toLowerCase(), organizationId } : null;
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

// WHY: Postgres compares the date of the cursor in microseconds, and a date read here has only
// milliseconds, so a block that starts at a date would skip or repeat a record.
export async function readWaitingBlock(
  database: Database,
  column: WorkflowColumn,
  { organizationId, statuses, narrowedBy, after, size }: WaitingBlock,
): Promise<WorkflowRecord[]> {
  return delegateOf(database, column).findMany({
    where: {
      organizationId,
      [column.field]: { in: statuses },
      AND: [narrowedBy],
    },
    orderBy: [{ [column.since as string]: "asc" }, { id: "asc" }],
    take: size,
    ...(after !== undefined && { cursor: { id: after }, skip: 1 }),
  });
}

function waitingFromNow({
  since,
}: WorkflowColumn): Readonly<Record<string, Date>> {
  return since === undefined ? {} : { [since]: new Date() };
}

// WHY: Postgres stores microseconds and JavaScript reads milliseconds, so equality would miss.
function sameMillisecond(date: Date): DateRange {
  return { gte: date, lt: new Date(date.getTime() + 1) };
}

function stillWaitingSince(
  { since }: WorkflowColumn,
  before: RecordFields,
): Readonly<Record<string, DateRange>> {
  return since === undefined
    ? {}
    : { [since]: sameMillisecond(before[since] as Date) };
}

export async function moveStatus(
  tx: WorkflowTransaction,
  column: WorkflowColumn,
  { id, organizationId }: RecordKey,
  { from, to, before }: { from: string; to: string; before: RecordFields },
): Promise<boolean> {
  const { count } = await delegateOf(tx, column).updateMany({
    where: {
      id,
      organizationId,
      [column.field]: from,
      ...stillWaitingSince(column, before),
    },
    data: { [column.field]: to, ...waitingFromNow(column) },
  });
  return count === 1;
}

export async function restartSince(
  tx: WorkflowTransaction,
  column: WorkflowColumn,
  { id, organizationId }: RecordKey,
  from: string,
): Promise<boolean> {
  const { count } = await delegateOf(tx, column).updateMany({
    where: { id, organizationId, [column.field]: from },
    data: waitingFromNow(column),
  });
  return count === 1;
}
