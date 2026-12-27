import "server-only";

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type { RecordOf, Workflow, WorkflowModel } from "../define-workflow";
import type { Approval } from "./approval-places";
import { approvalRound, type ApprovalRound } from "./approval-round";
import type { WorkflowRecord } from "./status-model";
import { startsFrom } from "./transition-rules";

export interface GivenApprovals extends ApprovalRound {
  given: readonly Approval[];
}

// WHY: null is an approval that is hidden, because its needs is broken for this record.
export type RecordApprovals = ReadonlyMap<string, GivenApprovals | null>;

interface HiddenApproval {
  workflow: string;
  transition: string;
  recordId: string;
  err: string;
}

function recordName({ key }: Workflow, { id }: WorkflowRecord): string {
  return `${key} ${id}`;
}

function approvalName(
  workflow: Workflow,
  transition: string,
  record: WorkflowRecord,
): string {
  return `${recordName(workflow, record)} ${transition}`;
}

function roundOrHidden(
  workflow: Workflow,
  transition: string,
  record: WorkflowRecord,
): ApprovalRound | HiddenApproval {
  try {
    return approvalRound(workflow, transition, record);
  } catch (error) {
    return {
      workflow: workflow.key,
      transition,
      recordId: record.id,
      err: errorNameOf(error),
    };
  }
}

function logHidden(hidden: HiddenApproval): void {
  logger.error("An approval is hidden, because its needs is broken", {
    code: "WORKFLOW_APPROVAL_HIDDEN",
    ...hidden,
  });
}

export class Approvals {
  constructor(
    private readonly recordNames: ReadonlySet<string>,
    private readonly byRound: ReadonlyMap<string, readonly Approval[]>,
    private readonly hidden: ReadonlyMap<string, HiddenApproval>,
  ) {}

  ofRecord(workflow: Workflow, record: WorkflowRecord): RecordApprovals {
    if (!this.recordNames.has(recordName(workflow, record))) {
      throw new Error(
        `workflow ${workflow.key}: the approvals of record ${record.id} were not loaded`,
      );
    }
    return new Map(
      transitionsToApprove(workflow, record).map((transition) => [
        transition,
        this.givenFor(workflow, transition, record),
      ]),
    );
  }

  private givenFor(
    workflow: Workflow,
    transition: string,
    record: WorkflowRecord,
  ): GivenApprovals | null {
    const current = roundOrHidden(workflow, transition, record);
    if ("round" in current) {
      const given = this.byRound.get(current.round);
      if (given !== undefined) {
        return { ...current, given };
      }
    } else if (this.hidden.has(approvalName(workflow, transition, record))) {
      return null;
    }
    throw new Error(
      `workflow ${workflow.key}: record ${record.id} is not the one whose approvals were loaded, load the approvals again`,
    );
  }
}

// WHY: the round hashes the id as text, and the engine always hashes it in lower case.
export function ownRecord(
  { organizationId }: OrgContext,
  record: WorkflowRecord,
): WorkflowRecord | null {
  return record.organizationId === organizationId
    ? { ...record, id: record.id.toLowerCase() }
    : null;
}

function transitionsToApprove(
  { field, transitions }: Workflow,
  record: WorkflowRecord,
): string[] {
  return Object.entries(transitions)
    .filter(
      ([, transition]) =>
        transition.approvals !== undefined &&
        startsFrom(transition, record[field]),
    )
    .map(([name]) => name);
}

async function approvalsByRound(
  { organizationId }: OrgContext,
  rounds: string[],
): Promise<Map<string, readonly Approval[]>> {
  if (rounds.length === 0) {
    return new Map();
  }
  const found = await prisma.statusChange.findMany({
    where: { organizationId, approvalRound: { in: rounds } },
    select: { approvalRound: true, actorUserId: true, approvalFor: true },
  });
  const byRound = Map.groupBy(found, ({ approvalRound: round }) => round);
  return new Map(rounds.map((round) => [round, byRound.get(round) ?? []]));
}

async function loadForOwnRecords(
  workflow: Workflow,
  context: OrgContext,
  records: readonly WorkflowRecord[],
): Promise<Approvals> {
  const rounds: string[] = [];
  const hidden = new Map<string, HiddenApproval>();
  for (const record of records) {
    for (const transition of transitionsToApprove(workflow, record)) {
      const current = roundOrHidden(workflow, transition, record);
      if ("round" in current) {
        rounds.push(current.round);
      } else {
        hidden.set(approvalName(workflow, transition, record), current);
      }
    }
  }
  hidden.forEach((approval) => logHidden(approval));
  return new Approvals(
    new Set(records.map((record) => recordName(workflow, record))),
    await approvalsByRound(context, rounds),
    hidden,
  );
}

export async function loadApprovals<Model extends WorkflowModel>(
  workflow: Workflow<Model>,
  context: OrgContext,
  records: readonly NoInfer<RecordOf<Model>>[],
): Promise<Approvals> {
  const own = records
    .map((record) => ownRecord(context, record as WorkflowRecord))
    .filter((record) => record !== null);
  return loadForOwnRecords(workflow, context, own);
}

export async function approvalsOfRecord(
  workflow: Workflow,
  context: OrgContext,
  record: WorkflowRecord,
  approvals: Approvals | undefined,
): Promise<RecordApprovals> {
  const loaded =
    approvals ?? (await loadForOwnRecords(workflow, context, [record]));
  return loaded.ofRecord(workflow, record);
}
