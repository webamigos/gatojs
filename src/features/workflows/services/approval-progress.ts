import "server-only";

import { getTranslations } from "next-intl/server";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { RecordOf, Workflow, WorkflowModel } from "../define-workflow";
import { placesFilledBy } from "./approval-places";
import {
  approvalsOfRecord,
  ownRecord,
  transitionsToApprove,
  type Approvals,
} from "./load-approvals";
import type { WorkflowRecord } from "./status-model";

export async function approvalProgress<Model extends WorkflowModel>(
  workflow: Workflow<Model>,
  context: OrgContext,
  record: NoInfer<RecordOf<Model>>,
  approvals?: Approvals,
): Promise<{ given: number; needed: number; label: string } | null> {
  const own = ownRecord(context, record as WorkflowRecord);
  if (own === null) {
    return null;
  }
  const loaded = await approvalsOfRecord(workflow, context, own, approvals);
  const name = transitionsToApprove(workflow, own).at(0);
  if (name === undefined) {
    return null;
  }
  const { needs, given } = loaded.givenFor(workflow, name, own);
  if (needs.length === 1) {
    return null;
  }
  const count = { given: placesFilledBy(needs, given), needed: needs.length };
  const t = await getTranslations("workflows");
  return { ...count, label: t("approval-progress", count) };
}
