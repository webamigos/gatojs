import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "workflows",
  nav: [],
  routePrefixes: [],
  auditActions: [
    { action: "workflow.status_changed", labelKey: "action-status-changed" },
  ],
});
