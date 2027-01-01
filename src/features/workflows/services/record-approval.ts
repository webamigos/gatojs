import type { StatusChange } from "@/generated/prisma/client";
import type { TransitionInput } from "../contracts/transition.schemas";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import { isPerson, type TransitionActor } from "./actor";
import {
  approvalBy,
  approvalRefusal,
  placesFilledBy,
  type Approval,
} from "./approval-places";
import { approvalRound, assertSameRound } from "./approval-round";
import { lockRecord } from "./record-lock";
import { assertNotRefused, refusal } from "./refusal";
import {
  readRecord,
  type RecordKey,
  type WorkflowRecord,
} from "./status-model";
import { assertCheckPasses } from "./transition-check";
import { recordRefusal } from "./transition-rules";

export interface AcceptedApproval {
  approval: Partial<Pick<StatusChange, "approvalRound" | "approvalFor">>;
  changesStatus: boolean;
}

async function readLockedRecord(
  tx: WorkflowTransaction,
  workflow: Workflow,
  key: RecordKey,
  { from }: TransitionInput,
): Promise<WorkflowRecord> {
  await lockRecord(tx, workflow, key);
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

export async function acceptApproval(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  key: RecordKey,
  input: TransitionInput,
): Promise<AcceptedApproval> {
  if (!isPerson(actor)) {
    throw refusal("workflows.transition-not-allowed");
  }
  const { transition: name } = input;
  const record = await readLockedRecord(tx, workflow, key, input);
  assertNotRefused(recordRefusal(workflow.transitions[name], record, actor));
  const current = approvalRound(workflow, name, record);
  assertSameRound(current, input);
  const { round, needs } = current;
  const given = await approvalsOf(tx, workflow, record, round);
  const next = approvalBy(actor, needs);
  assertNotRefused(approvalRefusal(needs, given, next));
  await assertCheckPasses(tx, workflow, name, actor, record, undefined);
  return {
    approval: { approvalRound: round, approvalFor: next.approvalFor },
    changesStatus: placesFilledBy(needs, [...given, next]) === needs.length,
  };
}
