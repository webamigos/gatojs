import { isInJobScope } from "@/shared/lib/jobs/job-scope";
import { checkTransitionReason } from "../contracts/transition-reason";
import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type {
  Workflow,
  WorkflowTransaction,
  WorkflowTransition,
} from "../define-workflow";
import { isJob, type TransitionActor } from "./actor";
import { approvalRound, assertSameRound } from "./approval-round";
import { acceptApproval, type AcceptedApproval } from "./record-approval";
import { lockRecord } from "./record-lock";
import { assertNotRefused, refusal } from "./refusal";
import { addStatusChange } from "./status-history";
import {
  moveStatus,
  readRecord,
  recordKey,
  type RecordFields,
  type RecordKey,
} from "./status-model";
import { assertCheckPasses, type TransitionValues } from "./transition-check";
import { actorRefusal, recordRefusal, startsFrom } from "./transition-rules";
import { keptValues, parsedValues } from "./transition-values";

export interface AppliedTransition {
  change: StatusTransition;
  actorUserId: string | null;
}

// WHY: apart from TransitionInput, because that one comes from the browser.
export interface TransitionCondition {
  narrowedBy?: object[];
}

const ordinaryChange: AcceptedApproval = { approval: {}, changesStatus: true };

// WHY: a job skips the permission check, so a request must not get in with a made-up context.
function assertJobContextInJob(actor: TransitionActor): void {
  if (isJob(actor) && !isInJobScope()) {
    throw new Error(
      "applyTransition with the context of a job works only inside a job",
    );
  }
}

function declaredTransition(
  { transitions }: Workflow,
  name: string,
): WorkflowTransition {
  if (!Object.hasOwn(transitions, name)) {
    throw refusal("workflows.transition-not-allowed");
  }
  return transitions[name];
}

function acceptedReason(
  { reason: rule }: WorkflowTransition,
  text: string | undefined,
): string | null {
  const checked = checkTransitionReason(rule, text);
  if ("code" in checked) {
    throw refusal(checked.code);
  }
  return checked.reason;
}

function datesBefore(record: RecordFields, { since }: Workflow): RecordFields {
  return Object.fromEntries(
    Object.entries(record).filter(
      ([field]) => field === "updatedAt" || field === since,
    ),
  );
}

async function moveRecord(
  tx: WorkflowTransaction,
  workflow: Workflow,
  transition: WorkflowTransition,
  actor: TransitionActor,
  key: RecordKey,
  input: TransitionInput,
  values: TransitionValues,
  { narrowedBy }: TransitionCondition,
): Promise<void> {
  const { from } = input;
  // WHY: the update below sets the since and @updatedAt fields, so refuse and check would see the
  // time of this change, and it requires the since read here, so a restart of the waiting stops it.
  const needsRecordBefore =
    workflow.since !== undefined ||
    transition.refuse !== undefined ||
    transition.check !== undefined;
  const before = needsRecordBefore ? await readRecord(tx, workflow, key) : {};
  const moved = await moveStatus(tx, workflow, key, {
    from,
    to: transition.to,
    before,
    narrowedBy,
  });
  const record = await readRecord(tx, workflow, key);
  if (!moved) {
    throw refusal("workflows.status-changed");
  }
  // WHY: asked after the update, because only then is the row locked against other changes.
  const recordBefore = {
    ...record,
    ...datesBefore(before, workflow),
    [workflow.field]: from,
  };
  assertNotRefused(recordRefusal(transition, recordBefore, actor));
  if (transition.approvals !== undefined) {
    assertSameRound(
      approvalRound(workflow, input.transition, recordBefore),
      input,
    );
  }
  await assertCheckPasses(
    tx,
    workflow,
    input.transition,
    actor,
    recordBefore,
    values,
  );
}

export async function applyTransitionWithActor(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  input: TransitionInput,
  condition: TransitionCondition = {},
): Promise<AppliedTransition> {
  assertJobContextInJob(actor);
  const { transition: name, from } = input;
  const transition = declaredTransition(workflow, name);
  assertNotRefused(actorRefusal(transition, actor));
  const reason = acceptedReason(transition, input.reason);
  if (!startsFrom(transition, from)) {
    throw refusal("workflows.transition-not-allowed");
  }
  const values = parsedValues(workflow, name, input.values);
  const kept = keptValues(transition, values);
  const key = recordKey(actor, input.recordId);
  await lockRecord(tx, workflow, key);
  const { approval, changesStatus } =
    transition.approvals === undefined
      ? ordinaryChange
      : await acceptApproval(tx, workflow, actor, key, input);
  if (changesStatus) {
    await moveRecord(
      tx,
      workflow,
      transition,
      actor,
      key,
      input,
      values,
      condition,
    );
  }
  const to = changesStatus ? transition.to : from;
  const { id: statusChangeId, actorUserId } = await addStatusChange(
    tx,
    workflow,
    actor,
    {
      recordId: key.id,
      transition: name,
      fromStatus: from,
      toStatus: to,
      reason,
      keptValues: kept,
      ...approval,
    },
  );
  const change = {
    workflow: workflow.key,
    recordId: key.id,
    statusChangeId,
    transition: name,
    from,
    to,
  };
  if (changesStatus) {
    await transition.onTransition?.(
      tx,
      change,
      { organizationId: actor.organizationId, actorUserId },
      values,
    );
  }
  return { change, actorUserId };
}

export async function applyTransition(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  input: TransitionInput,
): Promise<StatusTransition> {
  const { change } = await applyTransitionWithActor(tx, workflow, actor, input);
  return change;
}
