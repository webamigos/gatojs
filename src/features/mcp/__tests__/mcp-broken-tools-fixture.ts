import { z } from "zod";
import { mcpTools } from "@/features/mcp/mcp-tools";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import type { McpObjectSchema, McpToolMap } from "@/shared/lib/mcp-tools/types";
import { declareTools } from "./declared-tools-fixture";

export const brokenToolRuns: string[] = [];

interface Schemas {
  input?: unknown;
  output?: unknown;
  permission?: string;
}

function tool(
  key: string,
  { input = z.object({}), output = z.object({}), permission }: Schemas = {},
) {
  return defineQueryTool({
    title: key,
    description: key,
    input: input as McpObjectSchema,
    output: output as McpObjectSchema,
    permission,
    run: () => {
      brokenToolRuns.push(key);
      return {};
    },
  });
}

function entry(module: string, tools: McpToolMap, declaredAs = module) {
  return { module, value: defineMcpTools(declaredAs, tools) };
}

const dates = z.object({ at: z.date().optional() });

const brokenTools = [
  { module: "mcp", value: mcpTools },
  entry("organizations", {
    "organizations.list": tool("organizations.list"),
    "organizations.own-permission": tool("organizations.own-permission", {
      permission: "organizations.view-members",
    }),
    "organizations.date-output": tool("organizations.date-output", {
      output: dates,
    }),
    "organizations.date-input": tool("organizations.date-input", {
      input: dates,
    }),
    "organizations.list-output": tool("organizations.list-output", {
      output: z.array(z.string()),
    }),
    "organizations.foreign-permission": tool(
      "organizations.foreign-permission",
      {
        permission: "mcp.connect",
      },
    ),
    "organizations.no-permission": tool("organizations.no-permission", {
      permission: "organizations.no-such-permission",
    }),
    "organizations.credential": tool("organizations.credential", {
      input: z.object({ password: z.string().optional() }),
    }),
    "organizations.twin": tool("organizations.twin"),
    organizations_twin: tool("organizations_twin"),
    "dashboard.stolen": tool("dashboard.stolen"),
  }),
  entry(
    "dashboard",
    { "dashboard.list": tool("dashboard.list") },
    "organizations",
  ),
];

export function declareBrokenTools(): void {
  declareTools(brokenTools);
  brokenToolRuns.length = 0;
}
