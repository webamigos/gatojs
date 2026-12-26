import { defineWorkflow } from "../define-workflow";

export const paymentWorkflow = defineWorkflow({
  key: "requests.payment",
  model: "Invitation",
  field: "status",
  initial: "submitted",
  statuses: {
    submitted: { labelKey: "payment.waiting", badge: "warning" },
    paid: { labelKey: "payment.paid", badge: "violet", retired: true },
    approved: { labelKey: "status-approved", badge: "cyan" },
  },
  transitions: {
    pay: {
      from: ["submitted", "paid"],
      to: "approved",
      permission: null,
      labelKey: "payment.pay",
      reason: "optional",
    },
  },
});
