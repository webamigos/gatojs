import { z } from "zod";
import {
  defineImport,
  defineImportStep,
} from "@/shared/lib/import/define-import";
import { runImport } from "@/shared/lib/import/run-import";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { importHistory } from "./imported-history-fixture";
import { paidInvoiceWorkflow } from "./paid-invoice-workflow-fixture";

const oldInvoiceRow = z.object({
  id: z.string(),
  amount: z.string(),
  status: z.string(),
  waitsSince: z.coerce.date(),
  history: z.array(
    z.object({
      from: z.string().nullable(),
      to: z.string(),
      transition: z.string().optional(),
      reason: z.string().optional(),
      at: z.coerce.date(),
      author: z.string().nullable(),
    }),
  ),
});

type OldInvoiceStep = Parameters<
  typeof defineImportStep<typeof oldInvoiceRow>
>[0];

export type OldInvoice = z.input<typeof oldInvoiceRow>;

export type AfterHistory = (
  tx: Parameters<OldInvoiceStep["write"]>[0],
  record: { id: string; organizationId: string },
) => Promise<unknown>;

// WHY: expiresAt plays archivedAt in the archive test, so the lookup names it, as a real step does.
export function invoiceImport(
  afterHistory: AfterHistory = async () => undefined,
) {
  return defineImport({
    key: "old-app",
    steps: [
      defineImportStep({
        name: "invoices",
        row: oldInvoiceRow,
        write: async (tx, row, ctx) => {
          const { organizationId, job } = ctx;
          const id = ctx.id("invoice", row.id);
          const existing = await tx.invitation.findFirst({
            where: { id, organizationId, expiresAt: {} },
            select: { id: true },
          });
          if (existing) {
            return "skipped";
          }
          await tx.invitation.create({
            data: {
              id,
              organizationId,
              inviterId: job.actorUserId as string,
              status: row.status,
              role: row.amount,
              email: "supplier@example.com",
              createdAt: row.waitsSince,
            },
          });
          await importHistory(tx, paidInvoiceWorkflow, job, id, row.history);
          await afterHistory(tx, { id, organizationId });
          return "created";
        },
      }),
    ],
  });
}

export function runInvoiceImport(
  { organizationId, userId }: Pick<OrgContext, "organizationId" | "userId">,
  rows: readonly OldInvoice[],
  { dryRun, afterHistory }: { dryRun: boolean; afterHistory?: AfterHistory },
) {
  return runImport(invoiceImport(afterHistory), {
    organizationId,
    actorUserId: userId,
    rows: { invoices: rows },
    dryRun,
  });
}

export const OLD_INVOICES: readonly OldInvoice[] = [
  {
    id: "17",
    amount: "500",
    status: "approved",
    waitsSince: "2020-01-05",
    history: [
      { from: null, to: "draft", at: "2020-01-02", author: "J. Smith" },
      {
        from: "draft",
        to: "submitted",
        transition: "submit",
        at: "2020-01-03",
        author: null,
      },
      {
        from: "submitted",
        to: "approved",
        transition: "approve",
        at: "2020-01-05",
        author: "A. Jones",
      },
    ],
  },
  {
    id: "18",
    amount: "700",
    status: "submitted",
    waitsSince: "2020-02-01",
    history: [
      { from: null, to: "submitted", at: "2020-02-01", author: "J. Smith" },
    ],
  },
];
