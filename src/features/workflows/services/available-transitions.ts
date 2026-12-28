import "server-only";

import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { TransitionView } from "../contracts/status-view.types";
import type {
  RecordOf,
  TransitionInputDefinition,
  Workflow,
  WorkflowModel,
} from "../define-workflow";
import { placesFilledBy } from "./approval-places";
import {
  approvalsOfRecord,
  ownRecord,
  type Approvals,
  type GivenApprovals,
} from "./load-approvals";
import { fieldViews } from "./field-views";
import { offeredTransitions } from "./offered-transitions";
import type { WorkflowRecord } from "./status-model";
import { workflowLabels } from "./workflow-labels";

function approvalView({
  needs,
  given,
  round,
}: GivenApprovals): TransitionView["approval"] {
  return { given: placesFilledBy(needs, given), needed: needs.length, round };
}

function inputView(
  input: TransitionInputDefinition,
  label: (labelKey: string) => string,
): Pick<TransitionView, "fields" | "customForm"> {
  return input.form === "custom"
    ? { customForm: true }
    : { fields: fieldViews(input, label) };
}

export async function availableTransitions<Model extends WorkflowModel>(
  workflow: Workflow<Model>,
  context: OrgContext,
  record: NoInfer<RecordOf<Model>>,
  approvals?: Approvals,
): Promise<TransitionView[]> {
  const own = ownRecord(context, record as WorkflowRecord);
  if (own === null) {
    return [];
  }
  const given = await approvalsOfRecord(workflow, context, own, approvals);
  const label = await workflowLabels(workflow);
  return offeredTransitions(workflow, context, own, given).map(
    ({ name, transition, approval }) => ({
      name,
      to: transition.to,
      label: label(transition.labelKey),
      reason: transition.reason ?? null,
      destructive: transition.destructive ?? false,
      ...(approval !== null && { approval: approvalView(approval) }),
      ...(transition.input !== undefined && inputView(transition.input, label)),
    }),
  );
}
