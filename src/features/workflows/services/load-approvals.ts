import "server-only";

import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import type { RecordOf, Workflow, WorkflowModel } from "../define-workflow";
import type { Approval } from "./approval-places";
import { approvalRound, type ApprovalRound } from "./approval-round";
import type { WorkflowRecord } from "./status-model";
import { startsFrom } from "./transition-rules";

export interface GivenApprovals extends ApprovalRound {
  given: readonly Approval[];
}

function recordName({ key }: Workflow, { id }: WorkflowRecord): string {
  return `${key} ${id}`;
}

export class Approvals {
  constructor(
    private readonly recordNames: ReadonlySet<string>,
    private readonly byRound: ReadonlyMap<string | null, readonly Approval[]>,
  ) {}

  assertLoaded(workflow: Workflow, record: WorkflowRecord): void {
    if (!this.recordNames.has(recordName(workflow, record))) {
      throw new Error(
        `workflow ${workflow.key}: the approvals of record ${record.id} were not loaded`,
      );
    }
  }

  givenFor(
    workflow: Workflow,
    transition: string,
    record: WorkflowRecord,
  ): GivenApprovals {
    const current = approvalRound(workflow, transition, record);
    return { ...current, given: this.byRound.get(current.round) ?? [] };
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

export function transitionsToApprove(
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

async function approvalsInRounds(
  { organizationId }: OrgContext,
  rounds: string[],
): Promise<(Approval & { approvalRound: string | null })[]> {
  if (rounds.length === 0) {
    return [];
  }
  return prisma.statusChange.findMany({
    where: { organizationId, approvalRound: { in: rounds } },
    select: { approvalRound: true, actorUserId: true, approvalFor: true },
  });
}

async function loadForOwnRecords(
  workflow: Workflow,
  context: OrgContext,
  records: readonly WorkflowRecord[],
): Promise<Approvals> {
  const rounds = records.flatMap((record) =>
    transitionsToApprove(workflow, record).map(
      (name) => approvalRound(workflow, name, record).round,
    ),
  );
  const found = await approvalsInRounds(context, rounds);
  return new Approvals(
    new Set(records.map((record) => recordName(workflow, record))),
    Map.groupBy(found, (approval) => approval.approvalRound),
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
): Promise<Approvals> {
  if (approvals === undefined) {
    return loadForOwnRecords(workflow, context, [record]);
  }
  approvals.assertLoaded(workflow, record);
  return approvals;
}
