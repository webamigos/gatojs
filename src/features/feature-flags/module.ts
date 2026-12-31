import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "feature-flags",
  nav: [],
  routePrefixes: [],
  commands: [
    "feature-flags.set-app-value",
    "feature-flags.set-organization-value",
    "feature-flags.remove-flag-values",
  ],
  auditActions: [{ action: "feature-flag.changed", labelKey: "audit-changed" }],
});
