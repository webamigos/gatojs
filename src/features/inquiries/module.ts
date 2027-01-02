import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "inquiries",
  nav: [
    {
      id: "inquiries.forms",
      href: "/inquiries/forms",
      labelKey: "nav-forms",
      icon: "inbox",
      order: 30,
      permission: "inquiries.manage",
    },
  ],
  routePrefixes: ["/inquiries"],
  roles: ["owner", "admin", "member"],
  permissions: {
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
  ],
  auditActions: [
    { action: "inquiries.form-changed", labelKey: "audit-form-changed" },
  ],
});
