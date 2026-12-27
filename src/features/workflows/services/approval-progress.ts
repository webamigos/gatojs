import "server-only";

import { getTranslations } from "next-intl/server";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import type { RecordOf, Workflow, WorkflowModel } from "../define-workflow";
import { placesFilledBy } from "./approval-places";
import { approvalsOfRecord, ownRecord, type Approvals } from "./load-approvals";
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
  const ofRecord = await approvalsOfRecord(workflow, context, own, approvals);
  const [first] = ofRecord.values();
  if (!first || first.needs.length === 1) {
    return null;
  }
  const { needs, given } = first;
  const count = { given: placesFilledBy(needs, given), needed: needs.length };
  const t = await getTranslations("workflows");
  return { ...count, label: t("approval-progress", count) };
}
