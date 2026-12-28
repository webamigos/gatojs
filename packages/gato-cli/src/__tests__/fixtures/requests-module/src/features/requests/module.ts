import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "requests",
  requires: ["workflows", "numbering"],
  nav: [
    {
      id: "requests.list",
      href: "/requests",
      labelKey: "nav",
      icon: "file-text",
      order: 31,
    },
  ],
  routePrefixes: ["/requests"],
  roles: ["owner", "admin", "member"],
  permissions: {
    "requests.set-number": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-set-number",
    },
    "requests.submit": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit",
    },
    "requests.approve": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-approve",
    },
    "requests.approve-department": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-approve-department",
    },
    "requests.approve-finance": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-approve-finance",
    },
    "requests.mark-paid": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-mark-paid",
    },
    "requests.cancel": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-cancel",
    },
    "requests.archive": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-archive",
    },
    "requests.delete": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-delete",
    },
  },
  commands: [
    "requests.create",
    "requests.update",
    "requests.transition",
    "requests.archive",
    "requests.restore",
    "requests.delete",
  ],
});
