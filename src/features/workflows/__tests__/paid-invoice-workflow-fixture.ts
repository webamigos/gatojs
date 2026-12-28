import { z } from "zod";
import type { PermissionKey } from "@/extension-points.generated";
import {
  defineWorkflow,
  type Workflow,
  type WorkflowTransaction,
} from "../define-workflow";
import type { StatusTransition } from "../contracts/transition.schemas";
import {
  DECIDE,
  DEPARTMENT,
  FINANCE,
  SUBMIT,
} from "./invoice-workflow-fixture";

export const MARK_PAID = "invoices.mark-paid" as PermissionKey;

export const paymentSchema = z.object({
  paidOn: z.iso.date(),
  method: z.enum(["transfer", "card"]),
  note: z.string().trim().max(500).optional(),
});

export const paymentInput = {
  schema: paymentSchema,
  fields: {
    paidOn: { labelKey: "field-paid-on" },
    method: {
      labelKey: "field-method",
      options: { transfer: "method-transfer", card: "method-card" },
    },
    note: { labelKey: "field-note", multiline: true },
  },
  keep: ["paidOn", "method"],
} as const;

// WHY: a shipped test can use only core models, so an invitation plays the invoice:
// role = amount, email = supplier, expiresAt = paid on, inviterId = author, createdAt = since.
export const paidInvoiceWorkflow = defineWorkflow({
  key: "invoices.invoice",
  model: "Invitation",
  field: "status",
  since: "createdAt" as never,
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
    paid: { labelKey: "status-paid", badge: "violet" },
  },
  transitions: {
    submit: {
      from: ["draft"],
      to: "submitted",
      permission: SUBMIT,
      labelKey: "transition-submit",
    },
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: DECIDE,
      labelKey: "transition-approve",
      approvals: {
        covers: ["role", "email"],
        needs: ({ role }) =>
          Number(role) > 10_000 ? [DEPARTMENT, FINANCE] : [DEPARTMENT],
      },
    },
    "mark-paid": {
      from: ["approved"],
      to: "paid",
      permission: MARK_PAID,
      labelKey: "transition-mark-paid",
      input: {
        schema: paymentSchema,
        fields: {
          paidOn: { labelKey: "field-paid-on" },
          method: {
            labelKey: "field-method",
            options: { transfer: "method-transfer", card: "method-card" },
          },
          note: { labelKey: "field-note", multiline: true },
        },
        keep: ["paidOn", "method"],
      },
      onTransition: async (tx, { recordId }, { organizationId }, input) => {
        await tx.invitation.updateMany({
          where: { id: recordId, organizationId },
          data: { expiresAt: new Date(input.paidOn) },
        });
      },
    },
  },
});

export interface LooseHooks {
  input?: {
    schema: z.ZodType;
    fields?: Readonly<Record<string, object>>;
    form?: "custom";
    labels?: Readonly<Record<string, string>>;
    keep?: readonly string[];
  };
  reason?: "required" | "optional";
  refuse?: (
    record: Record<string, unknown>,
    actor: { userId: string | null },
  ) => string | null;
  check?: (
    tx: WorkflowTransaction,
    given: {
      record: Record<string, unknown>;
      input: unknown;
      organizationId: string;
      userId: string | null;
    },
  ) => unknown;
  onTransition?: (
    tx: WorkflowTransaction,
    change: StatusTransition,
    actor: { organizationId: string; actorUserId: string | null },
    input: unknown,
  ) => Promise<void>;
}

export function withHooks(
  name: keyof typeof paidInvoiceWorkflow.transitions,
  hooks: LooseHooks,
): Workflow {
  const { transitions } = paidInvoiceWorkflow;
  return {
    ...paidInvoiceWorkflow,
    transitions: { ...transitions, [name]: { ...transitions[name], ...hooks } },
  } as unknown as Workflow;
}

export function withMarkPaid(hooks: LooseHooks): Workflow {
  return withHooks("mark-paid", hooks);
}
