import { defineDevtoolsTab } from "@/features/devtools/contracts/devtools-tabs";

export const devtoolsTabs = [
  defineDevtoolsTab({
    id: "mcp.calls",
    priority: 80,
    label: "MCP",
    kinds: ["mcp.tool-call"],
    component: () => import("./devtools-tab"),
  }),
];
