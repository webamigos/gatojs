import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "contacts",
  nav: [
    {
      id: "contacts.companies",
      href: "/contacts/companies",
      labelKey: "nav-companies",
      icon: "building-2",
      order: 20,
      permission: "contacts.view",
    },
  ],
  routePrefixes: ["/contacts"],
  roles: ["owner", "admin", "member"],
  permissions: {
    "contacts.view": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-view",
    },
    "contacts.edit": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-edit",
    },
    "contacts.archive": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-archive",
    },
  },
  commands: [
    "contacts.create-company",
    "contacts.update-company",
    "contacts.archive-company",
    "contacts.restore-company",
  ],
  auditActions: [
    { action: "contacts.company-created", labelKey: "audit-company-created" },
    { action: "contacts.company-updated", labelKey: "audit-company-updated" },
  ],
});
