import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "requests",
  requires: ["numbering"],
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
  },
  commands: ["requests.create"],
});
