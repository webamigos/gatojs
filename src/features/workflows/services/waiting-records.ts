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
import { loadApprovals, ownRecord, type Approvals } from "./load-approvals";
import { offeredTransitions } from "./offered-transitions";
import { registeredWorkflows } from "./registry";
import {
  readWaitingBlock,
  readWaitingIds,
  type WorkflowRecord,
} from "./status-model";
import { actorRefusal, startsFrom } from "./transition-rules";

const BLOCK_SIZE = 100;
const MAX_RECORDS_READ = 500;

interface WaitingRecords {
  rows: WaitingRecord[];
  limited: boolean;
}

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
  return Object.keys(workflow.statuses).filter((status) =>
    decidingTransitions(workflow, status).some(
      (transition) => actorRefusal(transition, context) === null,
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

function waitingRecord(
  context: OrgContext,
  entry: RegisteredWorkflow,
  record: WorkflowRecord,
  approvals: Approvals,
): WaitingRecord | null {
  const { workflow } = entry;
  const own = ownRecord(context, record);
  if (own === null) {
    return null;
  }
  const status = own[workflow.field];
  const ofRecord = approvals.ofRecord(workflow, own);
  const deciding = decidingTransitions(workflow, status);
  const waits = offeredTransitions(workflow, context, own, ofRecord).some(
    ({ transition }) => deciding.includes(transition),
  );
  const described = waits ? describedBy(entry, own) : null;
  return (
    described && {
      workflow: workflow.key,
      recordId: own.id,
      status: status as string,
      since: own[workflow.since as string] as Date,
      ...described,
      progress: approvalCount(ofRecord),
    }
  );
}

async function waitingInWorkflow(
  context: OrgContext,
  entry: RegisteredWorkflow,
  limit: number,
): Promise<WaitingRecords> {
  const { workflow } = entry;
  const statuses = canOpen(context, workflow)
    ? statusesDecidedBy(context, workflow)
    : [];
  const rows: WaitingRecord[] = [];
  if (statuses.length === 0) {
    return { rows, limited: false };
  }
  const { organizationId, userId } = context;
  const filter = {
    organizationId,
    statuses,
    narrowedBy: entry.where?.({ userId }) ?? {},
  };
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
    rows.push(
      ...block
        .map((record) => waitingRecord(context, entry, record, approvals))
        .filter((row) => row !== null),
    );
  }
  return { rows, limited: ids.length === MAX_RECORDS_READ };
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
  { limit }: { limit: number },
): Promise<WaitingRecords> {
  const entries = await registeredWorkflows();
  const found = await Promise.all(
    entries.map((entry) => waitingInWorkflow(context, entry, limit)),
  );
  const rows = found.flatMap((ofWorkflow) => ofWorkflow.rows);
  return {
    rows: rows.toSorted(byWaitingTime).slice(0, limit),
    limited: rows.length > limit || found.some(({ limited }) => limited),
  };
}
