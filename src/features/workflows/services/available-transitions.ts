import "server-only";

import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { TransitionView } from "../contracts/status-view.types";
import type {
  RecordOf,
  Workflow,
  WorkflowModel,
  WorkflowTransition,
} from "../define-workflow";
import type { WorkflowRecord } from "./status-model";
import { actorRefusal, recordRefusal, startsFrom } from "./transition-rules";
import { workflowLabels } from "./workflow-labels";

function isAvailable(
  transition: WorkflowTransition,
  status: unknown,
  context: OrgContext,
  record: WorkflowRecord,
): boolean {
  return (
    startsFrom(transition, status) &&
    actorRefusal(transition, context) === null &&
    recordRefusal(transition, record, context) === null
  );
}

export async function availableTransitions<Model extends WorkflowModel>(
  workflow: Workflow<Model>,
  context: OrgContext,
  record: NoInfer<RecordOf<Model>>,
): Promise<TransitionView[]> {
  const { field, transitions }: Workflow = workflow;
  const row = record as WorkflowRecord;
  if (row.organizationId !== context.organizationId) {
    return [];
  }
  const label = await workflowLabels(workflow);
  return Object.entries(transitions)
    .filter(([, transition]) =>
      isAvailable(transition, row[field], context, row),
    )
    .map(([name, { labelKey, reason, destructive }]) => ({
      name,
      label: label(labelKey),
      reason: reason ?? null,
      destructive: destructive ?? false,
    }));
}
