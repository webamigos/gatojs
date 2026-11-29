import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "organizations",
  nav: [
    {
      id: "organizations.settings",
      href: "/organization",
      labelKey: "nav-settings",
      icon: "settings",
      order: 95,
      permission: "organizations.manage-settings",
    },
  ],
  routePrefixes: ["/accept-invitation", "/no-organization", "/organization"],
  public: true,
  commands: ["organizations.update-timezone"],
  permissions: {
    "organizations.manage-settings": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage-settings",
    },
  },
});
