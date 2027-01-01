import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "feature-flags",
  nav: [
    {
      id: "feature-flags.admin",
      href: "/admin/flags",
      labelKey: "nav",
      icon: "flag",
      order: 96,
    },
  ],
  routePrefixes: ["/admin/flags"],
  adminOnly: true,
  commands: [
    "feature-flags.set-app-value",
    "feature-flags.set-organization-value",
    "feature-flags.remove-flag-values",
  ],
  auditActions: [{ action: "feature-flag.changed", labelKey: "audit-changed" }],
});
