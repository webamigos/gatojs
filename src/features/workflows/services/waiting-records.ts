import { env } from "@/env";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { canAccessModule, moduleByKey } from "@/shared/lib/auth/permissions";
import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type { WaitingRecord } from "../contracts/waiting.types";
import type { Workflow, WorkflowTransition } from "../define-workflow";
import type { RegisteredWorkflow } from "../register";
import { approvalCount } from "./approval-count";
import type { EnteredWindow } from "./digest-window";
import { enteredConditions } from "./entered-conditions";
import { loadApprovals, ownRecord, type Approvals } from "./load-approvals";
import { offeredTransitions } from "./offered-transitions";
import { registeredWorkflows } from "./registry";
import {
  readWaitingBlock,
  readWaitingIds,
  type WaitingFilter,
  type WorkflowRecord,
} from "./status-model";
import { actorRefusal, startsFrom } from "./transition-rules";

const BLOCK_SIZE = 100;
const MAX_RECORDS_READ = 500;

export type { EnteredWindow };

interface WaitingOptions {
  limit: number;
  enteredWithin?: EnteredWindow;
}

export interface WaitingRecords {
  rows: WaitingRecord[];
  limited: boolean;
  incomplete: boolean;
}

type CheckedRecord = Pick<WaitingRecords, "rows" | "incomplete">;

// WHY: a person who can only reject a record that waits for approvals would see all of them.
function decidingTransitions(
  { transitions }: Workflow,
  status: unknown,
): WorkflowTransition[] {
  const leaving = Object.values(transitions).filter((transition) =>
    startsFrom(transition, status),
  );
  const withApprovals = leaving.filter(
    ({ approvals }) => approvals !== undefined,
  );
  return withApprovals.length > 0
    ? withApprovals
    : leaving.filter(({ decision }) => decision === true);
}

function statusesDecidedBy(context: OrgContext, workflow: Workflow): string[] {
  const allowed = Object.values(workflow.transitions).filter(
    (transition) => actorRefusal(transition, context) === null,
  );
  return Object.keys(workflow.statuses).filter((status) =>
    decidingTransitions(workflow, status).some((transition) =>
      allowed.includes(transition),
    ),
  );
}

function canOpen(context: OrgContext, { module }: Workflow): boolean {
  const moduleDef = moduleByKey(module);
  return (
    moduleDef !== null &&
    canAccessModule(moduleDef, { ...context, multiOrg: env.MULTI_ORG })
  );
}

function describedBy(
  { workflow, describe }: RegisteredWorkflow,
  record: WorkflowRecord,
): Pick<WaitingRecord, "label" | "href"> | null {
  try {
    const { label, href } = describe(record);
    return { label, href };
  } catch (error) {
    logger.error("A waiting record is left out, because describe failed", {
      code: "WORKFLOW_DESCRIBE_FAILED",
      workflow: workflow.key,
      recordId: record.id,
      err: errorNameOf(error),
    });
    return null;
  }
}

function checkedRecord(
  context: OrgContext,
  entry: RegisteredWorkflow,
  record: WorkflowRecord,
  approvals: Approvals,
): CheckedRecord {
  const { workflow } = entry;
  const own = ownRecord(context, record);
  if (own === null) {
    return { rows: [], incomplete: false };
  }
  try {
    const status = own[workflow.field];
    const ofRecord = approvals.ofRecord(workflow, own);
    const hasHiddenApproval = [...ofRecord.values()].includes(null);
    const deciding = decidingTransitions(workflow, status);
    const waits = offeredTransitions(workflow, context, own, ofRecord).some(
      ({ transition }) => deciding.includes(transition),
    );
    if (!waits) {
      return { rows: [], incomplete: hasHiddenApproval };
    }
    const described = describedBy(entry, own);
    if (described === null) {
      return { rows: [], incomplete: true };
    }
    const row: WaitingRecord = {
      workflow: workflow.key,
      recordId: own.id,
      status: status as string,
      since: own[workflow.since as string] as Date,
      ...described,
      progress: approvalCount(ofRecord),
    };
    return { rows: [row], incomplete: hasHiddenApproval };
  } catch (error) {
    logger.error("A waiting record is left out, because its check failed", {
      code: "WORKFLOW_WAITING_RECORD_FAILED",
      workflow: workflow.key,
      recordId: own.id,
      err: errorNameOf(error),
    });
    return { rows: [], incomplete: true };
  }
}

function waitingFilter(
  context: OrgContext,
  { workflow, where }: RegisteredWorkflow,
  enteredWithin: EnteredWindow | undefined,
): WaitingFilter | null {
  const { organizationId, userId } = context;
  const statuses = statusesDecidedBy(context, workflow);
  if (statuses.length === 0) {
    return null;
  }
  const entered =
    enteredWithin === undefined
      ? []
      : enteredConditions(workflow, enteredWithin);
  return {
    organizationId,
    statuses,
    narrowedBy: [where?.({ userId }) ?? {}, ...entered],
  };
}

async function readWaiting(
  context: OrgContext,
  entry: RegisteredWorkflow,
  filter: WaitingFilter,
  limit: number,
): Promise<WaitingRecords> {
  const { workflow } = entry;
  const rows: WaitingRecord[] = [];
  let incomplete = false;
  // WHY: with ids read once, a record that leaves the list between two blocks hides no other one.
  const ids = await readWaitingIds(prisma, workflow, filter, MAX_RECORDS_READ);
  for (
    let start = 0;
    start < ids.length && rows.length <= limit;
    start += BLOCK_SIZE
  ) {
    const block = await readWaitingBlock(
      prisma,
      workflow,
      filter,
      ids.slice(start, start + BLOCK_SIZE),
    );
    const approvals = await loadApprovals(workflow, context, block);
    for (const record of block) {
      const checked = checkedRecord(context, entry, record, approvals);
      rows.push(...checked.rows);
      incomplete ||= checked.incomplete;
    }
  }
  return { rows, limited: ids.length === MAX_RECORDS_READ, incomplete };
}

async function waitingInWorkflow(
  context: OrgContext,
  entry: RegisteredWorkflow,
  { limit, enteredWithin }: WaitingOptions,
): Promise<WaitingRecords> {
  const nothing = { rows: [], limited: false, incomplete: false };
  if (!canOpen(context, entry.workflow)) {
    return nothing;
  }
  let filter: WaitingFilter | null;
  try {
    filter = waitingFilter(context, entry, enteredWithin);
  } catch (error) {
    logger.error("A workflow is left out of the waiting list", {
      code: "WORKFLOW_WAITING_FAILED",
      workflow: entry.workflow.key,
      err: errorNameOf(error),
    });
    return { ...nothing, incomplete: true };
  }
  return filter === null ? nothing : readWaiting(context, entry, filter, limit);
}

function byWaitingTime(first: WaitingRecord, second: WaitingRecord): number {
  const difference = first.since.getTime() - second.since.getTime();
  if (difference !== 0) {
    return difference;
  }
  return first.recordId < second.recordId ? -1 : 1;
}

export async function waitingRecords(
  context: OrgContext,
  options: WaitingOptions,
): Promise<WaitingRecords> {
  const { limit } = options;
  const entries = await registeredWorkflows();
  const found = await Promise.all(
    entries.map((entry) => waitingInWorkflow(context, entry, options)),
  );
  const rows = found.flatMap((ofWorkflow) => ofWorkflow.rows);
  return {
    rows: rows.toSorted(byWaitingTime).slice(0, limit),
    limited: rows.length > limit || found.some(({ limited }) => limited),
    incomplete: found.some(({ incomplete }) => incomplete),
  };
}
