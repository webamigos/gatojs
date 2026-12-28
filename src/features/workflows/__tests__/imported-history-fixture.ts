import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import type { Workflow, WorkflowTransaction } from "../define-workflow";
import { paidInvoiceWorkflow } from "./paid-invoice-workflow-fixture";
import { codeOf } from "./paid-invoice-world-fixture";
import {
  inJobOf,
  jobContextOf,
  type RequestRow,
} from "./transition-world-fixture";

export interface OldChange {
  from: string | null;
  to: string;
  transition?: string;
  reason?: string;
  at: Date;
  author: string | null;
}

export function oldChange(
  from: string | null,
  to: string,
  at: string,
  overrides: Partial<OldChange> = {},
): OldChange {
  return { from, to, at: new Date(at), author: null, ...overrides };
}

export const OLD_CHANGES: readonly OldChange[] = [
  oldChange(null, "draft", "2020-01-02", { author: "J. Smith" }),
  oldChange("draft", "submitted", "2020-01-03", { transition: "submit" }),
  oldChange("submitted", "approved", "2020-01-05", {
    transition: "approve",
    reason: "Within budget",
    author: "A. Jones",
  }),
];

// WHY: loaded here and not at the top, so that each test fails by itself while the entry is missing.
export async function importHistory(
  tx: WorkflowTransaction,
  workflow: Workflow,
  ctx: OrganizationJobContext,
  recordId: string,
  changes: readonly OldChange[],
): Promise<void> {
  const { importStatusHistory } = await import("../import");
  await importStatusHistory(tx, workflow, ctx, recordId, changes);
}

interface ImportRun {
  changes?: readonly OldChange[];
  workflow?: Workflow;
  actorUserId?: string | null;
  organizationId?: string;
}

export function importInJob(
  record: RequestRow,
  {
    changes = OLD_CHANGES,
    workflow = paidInvoiceWorkflow,
    actorUserId = null,
    organizationId = record.organizationId,
  }: ImportRun = {},
): Promise<void> {
  const ctx = jobContextOf(organizationId, { actorUserId });
  return inJobOf(ctx, () =>
    prisma.$transaction((tx) =>
      importHistory(tx, workflow, ctx, record.id, changes),
    ),
  );
}

export function importOutcome(
  record: RequestRow,
  run: ImportRun = {},
): Promise<string> {
  return codeOf(importInJob(record, run));
}

export function changesIn(organizationId: string) {
  return prisma.statusChange.findMany({
    where: { organizationId },
    omit: { id: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

export async function stepsOf({
  id,
  organizationId,
}: RequestRow): Promise<string[]> {
  const rows = await prisma.statusChange.findMany({
    where: { organizationId, recordId: id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return rows.map(
    ({ source, fromStatus, toStatus }) =>
      `${source}: ${fromStatus} -> ${toStatus}`,
  );
}
