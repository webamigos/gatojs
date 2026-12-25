import {
  ProtocolError,
  ProtocolErrorCode,
  Server,
} from "@modelcontextprotocol/server";
import { project } from "@/shared/config/project";
import { appName } from "@/shared/lib/app/identity";
import { logger } from "@/shared/lib/logger";
import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";
import { callCorrelationId } from "./call-correlation-id";
import type { ToolCallReport } from "./call-recorder";
import { serverInstructions } from "./instructions";
import { callTool, listedTool } from "./tool-adapter";
import { toolsOfCaller, type ToolsOfCaller } from "./tools-of-caller";

// WHY: McpServer keeps its tools in a plain object, so a name such as "constructor" gets another
// answer there than an unknown tool, and it promises tools.listChanged.
function serverWith(tools: ToolsOfCaller, report: ToolCallReport): Server {
  const server = new Server(
    { name: project.slug, version: "1.0.0" },
    {
      capabilities: { tools: {} },
      instructions: serverInstructions(appName()),
    },
  );
  server.setRequestHandler("tools/list", () => ({
    tools: [...tools.values()].map(listedTool),
  }));
  server.setRequestHandler("tools/call", ({ params }) => {
    const tool = tools.get(params.name);
    if (tool === undefined) {
      report.ended({ outcome: "denied", durationMs: null });
      throw new ProtocolError(
        ProtocolErrorCode.InvalidParams,
        `Tool ${params.name} not found`,
      );
    }
    return callTool(tool, params.arguments, report);
  });
  return server;
}

export async function createMcpServer(
  tools: McpToolRegistryInput["tools"],
  report: ToolCallReport,
): Promise<Server> {
  try {
    return serverWith(await toolsOfCaller(tools), report);
  } catch (error) {
    logger.error("[MCP] The tools could not be prepared", {
      correlationId: callCorrelationId(),
      error,
    });
    throw error;
  }
}
