import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "quotes",
  requires: ["contacts", "catalog", "numbering", "workflows"],
  nav: [
    {
      id: "quotes.quotes",
      href: "/quotes",
      labelKey: "nav-quotes",
      icon: "file-text",
      order: 40,
      permission: "quotes.view",
    },
  ],
  routePrefixes: ["/quotes"],
  roles: ["owner", "admin", "member"],
  permissions: {
    "quotes.view": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-view",
    },
    "quotes.edit": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-edit",
    },
    "quotes.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage",
    },
  },
  commands: [
    "quotes.create-quote",
    "quotes.update-draft",
    "quotes.archive-quote",
    "quotes.restore-quote",
    "quotes.update-settings",
  ],
  auditActions: [
    { action: "quotes.created", labelKey: "audit-created" },
    { action: "quotes.draft-updated", labelKey: "audit-draft-updated" },
    { action: "quotes.settings-changed", labelKey: "audit-settings-changed" },
  ],
});
