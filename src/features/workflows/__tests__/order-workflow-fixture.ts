import { defineWorkflow } from "../define-workflow";

// WHY: the same core model as the invoice, with statuses of its own, so the two never share a record.
export const orderWorkflow = defineWorkflow({
  key: "requests.order",
  model: "Invitation",
  field: "status",
  since: "createdAt" as never,
  initial: "planned",
  statuses: {
    planned: { labelKey: "status-planned", badge: "secondary" },
    open: { labelKey: "status-open", badge: "warning" },
    closed: { labelKey: "status-closed", badge: "success" },
  },
  transitions: {
    place: {
      from: ["planned"],
      to: "open",
      permission: null,
      labelKey: "transition-place",
    },
    accept: {
      from: ["open"],
      to: "closed",
      permission: null,
      labelKey: "transition-accept",
      decision: true,
    },
  },
});
