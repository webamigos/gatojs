import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "workflows",
  nav: [],
  routePrefixes: ["/waiting"],
  auditActions: [
    { action: "workflow.status_changed", labelKey: "action-status-changed" },
    {
      action: "workflow.approval_recorded",
      labelKey: "action-approval-recorded",
    },
  ],
});
