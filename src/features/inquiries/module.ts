import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "inquiries",
  requires: ["contacts", "workflows"],
  nav: [
    {
      id: "inquiries.inquiries",
      href: "/inquiries",
      labelKey: "nav-inquiries",
      icon: "inbox",
      order: 30,
      permission: "inquiries.view",
    },
  ],
  routePrefixes: ["/inquiries"],
  roles: ["owner", "admin", "member"],
  permissions: {
    "inquiries.view": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-view",
    },
    "inquiries.edit": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-edit",
    },
    "inquiries.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage",
    },
  },
  commands: [
    "inquiries.create-form",
    "inquiries.update-form",
    "inquiries.change-form-address",
    "inquiries.close-form",
    "inquiries.open-form",
    "inquiries.change-status",
    "inquiries.assign",
    "inquiries.save-note",
    "inquiries.link-contact",
    "inquiries.create-contact",
    "inquiries.update-settings",
  ],
  auditActions: [
    { action: "inquiries.form-changed", labelKey: "audit-form-changed" },
    { action: "inquiries.assigned", labelKey: "audit-assigned" },
    { action: "inquiries.note-saved", labelKey: "audit-note-saved" },
    { action: "inquiries.contact-linked", labelKey: "audit-contact-linked" },
    {
      action: "inquiries.settings-changed",
      labelKey: "audit-settings-changed",
    },
  ],
});
