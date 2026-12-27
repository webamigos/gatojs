import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";
import { toolKeyOfWireName } from "@/shared/lib/mcp-tools/registry";
import type { TokenConnection } from "../contracts/token-connection.schemas";
import { toolCallBodySchema } from "../contracts/tool-call.schemas";
import type { CallBody } from "./call-body";

export const UNKNOWN_TOOL = "unknown";

export interface ToolCall {
  connection: TokenConnection;
  operation: string;
  correlationId: string;
}

export function toolCallOf(
  body: CallBody,
  tools: McpToolRegistryInput["tools"],
  caller: Pick<ToolCall, "connection" | "correlationId">,
): ToolCall | null {
  const sent = toolCallBodySchema.safeParse(body);
  if (!sent.success) {
    return null;
  }
  const key = toolKeyOfWireName(tools, sent.data.call.params?.name);
  return { ...caller, operation: key ?? UNKNOWN_TOOL };
}
