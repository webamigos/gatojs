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
    {
      id: "contacts.people",
      href: "/contacts/people",
      labelKey: "nav-people",
      icon: "contact",
      order: 21,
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
    "contacts.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage",
    },
    "contacts.erase": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-erase",
    },
  },
  commands: [
    "contacts.create-company",
    "contacts.update-company",
    "contacts.archive-company",
    "contacts.restore-company",
    "contacts.create-person",
    "contacts.update-person",
    "contacts.archive-person",
    "contacts.restore-person",
    "contacts.erase-person",
    "contacts.link-person",
    "contacts.unlink-person",
    "contacts.set-primary-person",
    "contacts.save-group",
    "contacts.delete-group",
  ],
  auditActions: [
    { action: "contacts.company-created", labelKey: "audit-company-created" },
    { action: "contacts.company-updated", labelKey: "audit-company-updated" },
    { action: "contacts.person-created", labelKey: "audit-person-created" },
    { action: "contacts.person-updated", labelKey: "audit-person-updated" },
    { action: "contacts.person-linked", labelKey: "audit-person-linked" },
    { action: "contacts.person-unlinked", labelKey: "audit-person-unlinked" },
    { action: "contacts.person-erased", labelKey: "audit-person-erased" },
    { action: "contacts.group-saved", labelKey: "audit-group-saved" },
    { action: "contacts.group-deleted", labelKey: "audit-group-deleted" },
  ],
});
