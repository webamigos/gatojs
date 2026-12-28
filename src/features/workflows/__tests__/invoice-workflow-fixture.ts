import type { PermissionKey } from "@/extension-points.generated";
import { defineWorkflow, type WorkflowTransition } from "../define-workflow";

export const SUBMIT = "invoices.submit" as PermissionKey;
export const DECIDE = "invoices.decide" as PermissionKey;
export const DEPARTMENT = "invoices.approve-department" as PermissionKey;
export const FINANCE = "invoices.approve-finance" as PermissionKey;

// WHY: a shipped test can use only core models, so an invitation plays the invoice:
// role = amount, email = supplier, expiresAt = note, inviterId = author, createdAt = since.
export const invoiceWorkflow = defineWorkflow({
  key: "invoices.invoice",
  model: "Invitation",
  field: "status",
  since: "createdAt" as never,
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
    rejected: { labelKey: "status-rejected", badge: "destructive" },
  },
  transitions: {
    submit: {
      from: ["draft", "rejected"],
      to: "submitted",
      permission: SUBMIT,
      labelKey: "transition-submit",
    },
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: DECIDE,
      labelKey: "transition-approve",
      blockedWhenImpersonating: true,
      approvals: {
        covers: ["role", "email"],
        needs: ({ role }) =>
          Number(role) > 10_000 ? [DEPARTMENT, FINANCE] : [DEPARTMENT],
      },
      refuse: ({ inviterId }, { userId }) =>
        inviterId === userId ? "invoices.own-invoice" : null,
    },
    reject: {
      from: ["submitted"],
      to: "rejected",
      permission: DECIDE,
      labelKey: "transition-reject",
      decision: true,
      reason: "required",
      destructive: true,
    },
    withdraw: {
      from: ["submitted"],
      to: "draft",
      permission: SUBMIT,
      labelKey: "transition-withdraw",
    },
  },
});

export type InvoiceWorkflow = typeof invoiceWorkflow;

type InvoiceTransition = WorkflowTransition<
  "Invitation",
  keyof InvoiceWorkflow["statuses"]
>;

export function withInvoiceApprove(
  overrides: Partial<InvoiceTransition>,
): InvoiceWorkflow {
  const { transitions } = invoiceWorkflow;
  return {
    ...invoiceWorkflow,
    transitions: {
      ...transitions,
      approve: { ...transitions.approve, ...overrides },
    },
  };
}

export function withInvoiceNeeds(
  needs: NonNullable<InvoiceTransition["approvals"]>["needs"],
): InvoiceWorkflow {
  return withInvoiceApprove({
    approvals: { covers: ["role", "email"], needs },
  });
}
