import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { currentImport } from "@/shared/lib/import/import-scope";
import { isInJobScope } from "@/shared/lib/jobs/job-scope";
import {
  importedHistorySchema,
  type ParsedImportedChange,
} from "../contracts/imported-change.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import { existingUserId } from "./actor";
import { lockRecord } from "./record-lock";
import { refusal } from "./refusal";
import { readRecord, recordKey, type RecordKey } from "./status-model";

export interface ImportedChange {
  from: string | null;
  to: string;
  transition?: string;
  reason?: string;
  at: Date;
  author: string | null;
}

interface DatedChange extends ParsedImportedChange {
  storedAt: Date;
}

function importInvalid(): Error {
  return refusal("workflows.import-invalid");
}

function isDeclared(
  names: Readonly<Record<string, unknown>>,
  name: string | undefined,
): boolean {
  return name === undefined || Object.hasOwn(names, name);
}

function fitsAfter(
  workflow: Workflow,
  change: ParsedImportedChange,
  previous: ParsedImportedChange | undefined,
): boolean {
  const startsRight =
    previous === undefined
      ? change.from === null
      : change.from === previous.to && change.at >= previous.at;
  return (
    startsRight &&
    change.to !== change.from &&
    Object.hasOwn(workflow.statuses, change.to) &&
    isDeclared(workflow.transitions, change.transition)
  );
}

// WHY: changes of one day often share a date without a time, so each later one gets a
// millisecond more and the history keeps its order.
function datedChanges(changes: readonly ParsedImportedChange[]): DatedChange[] {
  const dated: DatedChange[] = [];
  for (const change of changes) {
    const previous = dated.at(-1)?.storedAt.getTime();
    const at = change.at.getTime();
    const storedAt =
      previous !== undefined && at <= previous
        ? new Date(previous + 1)
        : change.at;
    dated.push({ ...change, storedAt });
  }
  return dated;
}

function validHistory(
  workflow: Workflow,
  changes: readonly ImportedChange[],
): DatedChange[] {
  const parsed = importedHistorySchema.safeParse(changes);
  if (!parsed.success) {
    throw importInvalid();
  }
  const history = parsed.data;
  const fits = history.every((change, index) =>
    fitsAfter(workflow, change, history[index - 1]),
  );
  const dated = datedChanges(history);
  const last = dated[dated.length - 1];
  if (!fits || last.storedAt.getTime() > new Date().getTime()) {
    throw importInvalid();
  }
  return dated;
}

async function assertWithoutHistory(
  tx: WorkflowTransaction,
  { key }: Workflow,
  { id, organizationId }: RecordKey,
): Promise<void> {
  const existing = await tx.statusChange.findFirst({
    where: { organizationId, workflow: key, recordId: id },
    select: { id: true },
  });
  if (existing !== null) {
    throw refusal("workflows.history-exists");
  }
}

export async function importStatusHistory(
  tx: WorkflowTransaction,
  workflow: Workflow,
  ctx: OrganizationJobContext,
  recordId: string,
  changes: readonly ImportedChange[],
): Promise<void> {
  if (!isInJobScope()) {
    throw new Error("importStatusHistory works only inside a job");
  }
  const key = recordKey(ctx, recordId);
  const history = validHistory(workflow, changes);
  if (currentImport()?.dryRun !== true) {
    await lockRecord(tx, workflow, key);
  }
  const record = await readRecord(tx, workflow, key);
  await assertWithoutHistory(tx, workflow, key);
  if (history[history.length - 1].to !== record[workflow.field]) {
    throw importInvalid();
  }
  const actorUserId = await existingUserId(tx, ctx);
  await tx.statusChange.createMany({
    data: history.map((change) => ({
      organizationId: key.organizationId,
      workflow: workflow.key,
      recordId: key.id,
      transition: change.transition ?? null,
      fromStatus: change.from,
      toStatus: change.to,
      reason: change.reason ?? null,
      source: "import",
      actorUserId,
      serviceMode: ctx.serviceMode,
      createdAt: change.storedAt,
      importedAuthor: change.author,
    })),
  });
}
