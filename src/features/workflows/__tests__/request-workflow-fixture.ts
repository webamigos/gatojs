import { defineWorkflow } from "../define-workflow";

export const requestWorkflow = defineWorkflow({
  key: "requests.request",
  model: "Invitation",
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
      permission: null,
      labelKey: "transition-submit",
    },
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: "organizations.manage-settings",
      labelKey: "transition-approve",
      refuse: (request, { userId }) =>
        request.inviterId === userId ? "requests.own-request" : null,
    },
    cancel: {
      from: ["draft", "submitted", "approved"],
      to: "cancelled",
      permission: "organizations.manage-settings",
      labelKey: "transition-cancel",
      reason: "required",
      destructive: true,
    },
  },
});
