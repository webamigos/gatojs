import { defineWorkflow } from "@/features/workflows/define-workflow";

export const requestWorkflow = defineWorkflow({
  key: "requests.request",
  model: "Request",
  field: "status",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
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
      refuse: (request, { userId }) =>
        userId !== null && request.createdById === userId
          ? "requests.own-request"
          : null,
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
