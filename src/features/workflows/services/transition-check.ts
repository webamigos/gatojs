import type {
  Workflow,
  WorkflowTransaction,
  WorkflowTransition,
} from "../define-workflow";
import { isJob, type TransitionActor } from "./actor";
import { refusal } from "./refusal";
import type { WorkflowRecord } from "./status-model";

export type TransitionValues = Parameters<
  NonNullable<WorkflowTransition["check"]>
>[1]["input"];

export async function assertCheckPasses(
  tx: WorkflowTransaction,
  { key, transitions }: Workflow,
  name: string,
  actor: TransitionActor,
  record: WorkflowRecord,
  input: TransitionValues,
): Promise<void> {
  const transition = transitions[name];
  if (transition.check === undefined) {
    return;
  }
  const code: unknown = await transition.check(tx, {
    record,
    input,
    organizationId: actor.organizationId,
    userId: isJob(actor) ? null : actor.userId,
  });
  if (code === null) {
    return;
  }
  // WHY: a forgotten return gives undefined, and it must not allow the change.
  if (typeof code !== "string" || code === "") {
    throw new Error(
      `workflow ${key}: check of ${name} must return an error code or null`,
    );
  }
  throw refusal(code);
}
