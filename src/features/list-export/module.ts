import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "list-export",
  nav: [],
  routePrefixes: [],
  auditActions: [
    { action: "list-export.downloaded", labelKey: "audit-downloaded" },
  ],
});
