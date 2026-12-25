import { z } from "zod";
import { mcpTools } from "@/features/mcp/mcp-tools";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { prisma } from "@/shared/lib/prisma";
import { declareTools } from "./declared-tools-fixture";

export interface ToolRun {
  tool: string;
  input: unknown;
}

export const toolRuns: ToolRun[] = [];

type Report = () => unknown;
const EMPTY_REPORT = { items: [], total: 0 };

export const report: { run: Report } = { run: () => EMPTY_REPORT };

const page = z.object({
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).default(0),
});

const names = z.object({ items: z.array(z.object({ name: z.string() })) });

async function memberNames(tool: string, input: unknown) {
  toolRuns.push({ tool, input });
  const { organizationId } = await getOrgContext();
  const members = await prisma.member.findMany({
    where: { organizationId },
    select: { user: { select: { name: true, email: true } } },
    orderBy: { user: { name: "asc" } },
  });
  return { items: members.map(({ user }) => user) };
}

function namesTool(tool: string, permission?: string) {
  return defineQueryTool({
    title: `Title of ${tool}`,
    description: `Description of ${tool}.`,
    input: page,
    output: names,
    permission,
    run: (input) => memberNames(tool, input),
  });
}

const reportSchema = z.object({
  items: z.array(z.string()),
  total: z.number(),
  text: z.string().optional(),
});

const reportTool = defineQueryTool({
  title: "Report",
  description: "Does what a test asks for.",
  input: z.object({
    limit: z.number().int().min(1).max(100).optional(),
    note: z.string().optional(),
    filter: z.object({ from: z.iso.date() }).optional(),
  }),
  output: reportSchema,
  run: async (input) => {
    toolRuns.push({ tool: "account.report", input });
    return (await report.run()) as z.input<typeof reportSchema>;
  },
});

function moduleTools(
  module: string,
  tools: Parameters<typeof defineMcpTools>[1],
) {
  return { module, value: defineMcpTools(module, tools) };
}

const testTools = [
  { module: "mcp", value: mcpTools },
  moduleTools("account", {
    "account.list": namesTool("account.list"),
    "account.report": reportTool,
  }),
  moduleTools("organizations", {
    "organizations.list-others": namesTool(
      "organizations.list-others",
      "organizations.view-members",
    ),
  }),
  moduleTools("dashboard", {
    "dashboard.list": namesTool("dashboard.list"),
  }),
  moduleTools("users", { "users.list": namesTool("users.list") }),
  moduleTools("devtools", { "devtools.list": namesTool("devtools.list") }),
];

export function resetTools(): void {
  declareTools(testTools);
  toolRuns.length = 0;
  report.run = () => EMPTY_REPORT;
}
