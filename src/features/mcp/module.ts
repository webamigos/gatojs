import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "mcp",
  nav: [],
  routePrefixes: [],
  permissions: {
    "mcp.connect": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-connect",
    },
  },
  commands: ["mcp.disconnect"],
  auditActions: [
    { action: "mcp.connected", labelKey: "audit-connected" },
    { action: "mcp.disconnected", labelKey: "audit-disconnected" },
  ],
});
