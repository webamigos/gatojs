import type {
  StatusTransition,
  TransitionInput,
} from "../contracts/transition.schemas";
import type {
  Workflow,
  WorkflowTransaction,
  WorkflowTransition,
} from "../define-workflow";
import type { TransitionActor } from "./actor";
import { refusal } from "./refusal";
import { addStatusChange } from "./status-history";
import { moveStatus, readRecord, recordKey } from "./status-model";
import { actorRefusal, recordRefusal, startsFrom } from "./transition-rules";

function declaredTransition(
  { transitions }: Workflow,
  name: string,
): WorkflowTransition {
  if (!Object.hasOwn(transitions, name)) {
    throw refusal("workflows.transition-not-allowed");
  }
  return transitions[name];
}

function assertNotRefused(code: string | null): void {
  if (code !== null) {
    throw refusal(code);
  }
}

function acceptedReason(
  { reason: rule }: WorkflowTransition,
  text: string | undefined,
): string | null {
  const reason = text?.trim() || null;
  if (rule === "required" && reason === null) {
    throw refusal("workflows.reason-required");
  }
  return rule === undefined ? null : reason;
}

async function moveRecord(
  tx: WorkflowTransaction,
  workflow: Workflow,
  transition: WorkflowTransition,
  actor: TransitionActor,
  { recordId, from }: TransitionInput,
): Promise<void> {
  const key = recordKey(actor, recordId);
  const moved = await moveStatus(tx, workflow, key, {
    from,
    to: transition.to,
  });
  const record = await readRecord(tx, workflow, key);
  if (!moved) {
    throw refusal("workflows.status-changed");
  }
  // WHY: asked after the update, because only then is the row locked against other changes.
  assertNotRefused(
    recordRefusal(transition, { ...record, [workflow.field]: from }, actor),
  );
}

export async function applyTransition(
  tx: WorkflowTransaction,
  workflow: Workflow,
  actor: TransitionActor,
  input: TransitionInput,
): Promise<StatusTransition> {
  const { recordId, transition: name, from } = input;
  const transition = declaredTransition(workflow, name);
  assertNotRefused(actorRefusal(transition, actor));
  const reason = acceptedReason(transition, input.reason);
  if (!startsFrom(transition, from)) {
    throw refusal("workflows.transition-not-allowed");
  }
  await moveRecord(tx, workflow, transition, actor, input);
  const { to } = transition;
  const { id: statusChangeId, actorUserId } = await addStatusChange(
    tx,
    workflow,
    actor,
    { recordId, transition: name, fromStatus: from, toStatus: to, reason },
  );
  const change = {
    workflow: workflow.key,
    recordId,
    statusChangeId,
    transition: name,
    from,
    to,
  };
  await transition.onTransition?.(tx, change, {
    organizationId: actor.organizationId,
    actorUserId,
  });
  return change;
}
