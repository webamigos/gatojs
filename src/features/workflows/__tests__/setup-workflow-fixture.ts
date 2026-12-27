import { defineWorkflow } from "../define-workflow";

export const setupWorkflow = defineWorkflow({
  key: "requests.setup",
  model: "OrganizationModuleSetup",
  field: "moduleVersion",
  since: "finishedAt",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
  },
  transitions: {
    submit: {
      from: ["draft"],
      to: "submitted",
      permission: null,
      labelKey: "transition-submit",
    },
  },
});
