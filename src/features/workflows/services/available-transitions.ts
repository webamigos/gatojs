import "server-only";

import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { TransitionView } from "../contracts/status-view.types";
import type {
  RecordOf,
  Workflow,
  WorkflowModel,
  WorkflowTransition,
} from "../define-workflow";
import { approvalBy, approvalRefusal, placesFilledBy } from "./approval-places";
import {
  approvalsOfRecord,
  ownRecord,
  type Approvals,
  type GivenApprovals,
} from "./load-approvals";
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

function canApprove(
  context: OrgContext,
  { needs, given }: GivenApprovals,
): boolean {
  return approvalRefusal(needs, given, approvalBy(context, needs)) === null;
}

function approvalView({
  needs,
  given,
  round,
}: GivenApprovals): TransitionView["approval"] {
  return { given: placesFilledBy(needs, given), needed: needs.length, round };
}

export async function availableTransitions<Model extends WorkflowModel>(
  workflow: Workflow<Model>,
  context: OrgContext,
  record: NoInfer<RecordOf<Model>>,
  approvals?: Approvals,
): Promise<TransitionView[]> {
  const { field, transitions }: Workflow = workflow;
  const own = ownRecord(context, record as WorkflowRecord);
  if (own === null) {
    return [];
  }
  const given = await approvalsOfRecord(workflow, context, own, approvals);
  const label = await workflowLabels(workflow);
  return Object.entries(transitions)
    .filter(([, transition]) =>
      isAvailable(transition, own[field], context, own),
    )
    .flatMap(([name, transition]) => {
      const view = {
        name,
        to: transition.to,
        label: label(transition.labelKey),
        reason: transition.reason ?? null,
        destructive: transition.destructive ?? false,
      };
      if (transition.approvals === undefined) {
        return [view];
      }
      const current = given.get(name);
      return current && canApprove(context, current)
        ? [{ ...view, approval: approvalView(current) }]
        : [];
    });
}
