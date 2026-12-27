import type { StatusChange } from "@/generated/prisma/client";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { can } from "@/shared/lib/auth/permissions";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { TransitionInput } from "../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import { isJob, type TransitionActor } from "./actor";
import { approvalRound, assertSameRound } from "./approval-round";
import { filledPlaces } from "./filled-places";
import { assertNotRefused, refusal } from "./refusal";
import { readRecord, recordKey, type WorkflowRecord } from "./status-model";
import { recordRefusal } from "./transition-rules";

type Approval = Pick<StatusChange, "actorUserId" | "approvalFor">;

export interface AcceptedApproval {
  approval: Partial<Pick<StatusChange, "approvalRound" | "approvalFor">>;
  changesStatus: boolean;
}

async function readLockedRecord(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: OrgContext,
  { recordId, from }: TransitionInput,
): Promise<WorkflowRecord> {
  const key = recordKey(actor, recordId);
  // WHY: without the lock two last approvals miss each other, and the status never changes.
  await lockForOrganization(
    tx,
    key.organizationId,
    `workflow:${workflow.key}:${key.id}`,
  );
  const record = await readRecord(tx, workflow, key);
  if (record[workflow.field] !== from) {
    throw refusal("workflows.status-changed");
  }
  return record;
}

function approvalsOf(
  tx: WorkflowTransaction,
  { key }: Workflow,
  { organizationId, id }: WorkflowRecord,
  round: string,
): Promise<Approval[]> {
  return tx.statusChange.findMany({
    where: {
      organizationId,
      workflow: key,
      recordId: id,
      approvalRound: round,
    },
    select: { actorUserId: true, approvalFor: true },
  });
}

function fillsLastPlace(
  needs: readonly string[],
  given: readonly Approval[],
  next: Approval,
): boolean {
  if (given.some(({ actorUserId }) => actorUserId === next.actorUserId)) {
    throw refusal("workflows.already-approved");
  }
  const held = given.map(({ approvalFor }) => approvalFor);
  const filled = filledPlaces(needs, [...held, next.approvalFor]);
  if (filled === filledPlaces(needs, held)) {
    throw refusal("workflows.approval-not-needed");
  }
  return filled === needs.length;
}

export async function acceptApproval(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  input: TransitionInput,
): Promise<AcceptedApproval> {
  if (isJob(actor)) {
    throw refusal("workflows.transition-not-allowed");
  }
  const { transition: name } = input;
  const record = await readLockedRecord(tx, workflow, actor, input);
  assertNotRefused(recordRefusal(workflow.transitions[name], record, actor));
  const current = approvalRound(workflow, name, record);
  assertSameRound(current, input);
  const { round, needs } = current;
  const given = await approvalsOf(tx, workflow, record, round);
  const approvalFor = needs.filter((permission) => can(actor, permission));
  return {
    approval: { approvalRound: round, approvalFor },
    changesStatus: fillsLastPlace(needs, given, {
      actorUserId: actor.userId,
      approvalFor,
    }),
  };
}
