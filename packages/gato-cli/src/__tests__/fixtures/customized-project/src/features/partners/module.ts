import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "partners",
  requires: ["api-keys", "audit-logs", "uploads"],
  nav: [
    {
      id: "partners.home",
      href: "/partners",
      labelKey: "nav",
      icon: "handshake",
      order: 5,
    },
  ],
  routePrefixes: ["/partners"],
  roles: ["owner", "admin", "member"],
  permissions: {
    "partners.manage": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-manage",
    },
  },
  auditActions: [
    { action: "partner.joined", labelKey: "action-partner-joined" },
  ],
  apiScopes: [{ key: "partners:read", labelKey: "scope-read" }],
  uploadPurposes: [
    {
      key: "partner-agreement",
      mimeTypes: ["application/pdf"],
      maxBytes: 5 * 1024 * 1024,
      visibility: "organization",
    },
  ],
});
