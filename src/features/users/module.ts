import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "users",
  nav: [
    {
      id: "users.list",
      href: "/users",
      labelKey: "nav",
      multiOrgLabelKey: "nav-members",
      icon: "users",
      order: 80,
    },
  ],
  routePrefixes: ["/users"],
  adminOnly: true,
  multiOrgRoles: ["owner", "admin"],
  commands: [
    "users.invite",
    "users.ban",
    "users.unban",
    "users.set-role",
    "users.send-password-reset",
    "users.revoke-sessions",
    "users.remove",
    "users.start-impersonation",
    "users.set-organization-role",
    "users.reset-two-factor",
  ],
});
