import { z } from "zod";
import { defineWorkflow } from "@/features/workflows/define-workflow";

const LARGEST_AMOUNT_WITHOUT_FINANCE = 10_000;

export const requestWorkflow = defineWorkflow({
  key: "requests.request",
  model: "Request",
  field: "status",
  since: "statusSince",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
    paid: { labelKey: "status-paid", badge: "violet" },
    cancelled: { labelKey: "status-cancelled", badge: "destructive" },
  },
  transitions: {
    submit: {
      from: ["draft"],
      to: "submitted",
      permission: "requests.submit",
      labelKey: "transition-submit",
    },
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: "requests.approve",
      labelKey: "transition-approve",
      approvals: {
        covers: ["amount"],
        needs: ({ amount }) =>
          amount > LARGEST_AMOUNT_WITHOUT_FINANCE
            ? ["requests.approve-department", "requests.approve-finance"]
            : ["requests.approve-department"],
      },
      refuse: (request, { userId }) =>
        userId !== null && request.createdById === userId
          ? "requests.own-request"
          : null,
    },
    "mark-paid": {
      from: ["approved"],
      to: "paid",
      permission: "requests.mark-paid",
      labelKey: "transition-mark-paid",
      input: {
        schema: z.object({
          paidOn: z.iso.date(),
          method: z.enum(["transfer", "card"]),
          note: z.string().trim().max(500).optional(),
        }),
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
      check: async (tx, { record, organizationId }) => {
        const openItems = await tx.requestItem.count({
          where: { organizationId, requestId: record.id },
        });
        return openItems > 0 ? "requests.open-items" : null;
      },
    },
    cancel: {
      from: ["draft", "submitted", "approved"],
      to: "cancelled",
      permission: "requests.cancel",
      labelKey: "transition-cancel",
      reason: "required",
      destructive: true,
    },
  },
});
