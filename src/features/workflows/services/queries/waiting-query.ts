import "server-only";

import { getTranslations } from "next-intl/server";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import type {
  WaitingRecord,
  WaitingRow,
  WaitingRows,
} from "../../contracts/waiting.types";
import type { RegisteredWorkflow } from "../../register";
import { registeredWorkflows } from "../registry";
import { getStatusViews, statusView } from "../status-views";
import { waitingRecords } from "../waiting-records";
import { workflowLabels } from "../workflow-labels";

const MAX_ROWS = 50;

type RowOfRecord = (record: WaitingRecord) => WaitingRow;

async function rowsOf({
  workflow,
  labelKey,
}: RegisteredWorkflow): Promise<RowOfRecord> {
  const [t, label, views] = await Promise.all([
    getTranslations("workflows"),
    workflowLabels(workflow),
    getStatusViews(workflow),
  ]);
  return ({ status, progress, ...record }) => ({
    ...record,
    kind: label(labelKey),
    statusView: statusView(views, status),
    approvalNote: progress && t("approval-progress", progress),
  });
}

export async function getWaitingQuery(): Promise<WaitingRows> {
  const context = await requireModuleAccess("workflows");
  const {
    rows: records,
    limited,
    incomplete,
  } = await waitingRecords(context, { limit: MAX_ROWS });
  const shown = new Set(records.map(({ workflow }) => workflow));
  const entries = (await registeredWorkflows()).filter(({ workflow }) =>
    shown.has(workflow.key),
  );
  const rowOf = new Map(
    await Promise.all(
      entries.map(
        async (entry) => [entry.workflow.key, await rowsOf(entry)] as const,
      ),
    ),
  );
  return {
    rows: records.flatMap(
      (record) => rowOf.get(record.workflow)?.(record) ?? [],
    ),
    limited,
    incomplete,
  };
}
