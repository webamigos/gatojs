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

export interface WaitingFilter {
  organizationId: string;
  statuses: string[];
  narrowedBy: object[];
}

type SinceCondition = Readonly<Record<string, { lt: Date }>>;

type StatusCondition = RecordKey &
  Readonly<Record<string, string | DateRange | SinceCondition[]>>;

interface StatusMove {
  from: string;
  to: string;
  before: RecordFields;
  sinceBefore?: Date;
}

interface StatusDelegate {
  findFirst(args: { where: RecordKey }): Promise<WorkflowRecord | null>;
  findMany(args: {
    where: Readonly<Record<string, unknown>>;
    select: { id: true };
    orderBy: Readonly<Record<string, "asc">>[];
    take: number;
  }): Promise<{ id: string }[]>;
  findMany(args: {
    where: Readonly<Record<string, unknown>>;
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

function waitingCondition(
  { field }: WorkflowColumn,
  { organizationId, statuses, narrowedBy }: WaitingFilter,
): Readonly<Record<string, unknown>> {
  return {
    organizationId,
    [field]: { in: statuses },
    AND: narrowedBy,
  };
}

export async function readWaitingIds(
  database: Database,
  column: WorkflowColumn,
  filter: WaitingFilter,
  limit: number,
): Promise<string[]> {
  const found = await delegateOf(database, column).findMany({
    where: waitingCondition(column, filter),
    select: { id: true },
    orderBy: [{ [column.since as string]: "asc" }, { id: "asc" }],
    take: limit,
  });
  return found.map(({ id }) => id);
}

export async function readIdsAfter(
  database: Database,
  column: WorkflowColumn,
  filter: WaitingFilter,
  lastId: string | null,
  limit: number,
): Promise<string[]> {
  const found = await delegateOf(database, column).findMany({
    where: {
      ...waitingCondition(column, filter),
      ...(lastId !== null && { id: { gt: lastId } }),
    },
    select: { id: true },
    orderBy: [{ id: "asc" }],
    take: limit,
  });
  return found.map(({ id }) => id);
}

// WHY: a record can change after its id was read, so the block repeats the whole filter.
export async function readWaitingBlock(
  database: Database,
  column: WorkflowColumn,
  filter: WaitingFilter,
  ids: string[],
): Promise<WorkflowRecord[]> {
  const found = await delegateOf(database, column).findMany({
    where: { ...waitingCondition(column, filter), id: { in: ids } },
  });
  const byId = new Map(found.map((record) => [record.id, record]));
  return ids.map((id) => byId.get(id)).filter((record) => record !== undefined);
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

function overdueSince(
  { since }: WorkflowColumn,
  sinceBefore: Date | undefined,
): { AND?: SinceCondition[] } {
  return sinceBefore === undefined
    ? {}
    : { AND: [{ [since as string]: { lt: sinceBefore } }] };
}

export async function moveStatus(
  tx: WorkflowTransaction,
  column: WorkflowColumn,
  { id, organizationId }: RecordKey,
  { from, to, before, sinceBefore }: StatusMove,
): Promise<boolean> {
  const { count } = await delegateOf(tx, column).updateMany({
    where: {
      id,
      organizationId,
      [column.field]: from,
      ...stillWaitingSince(column, before),
      ...overdueSince(column, sinceBefore),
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
