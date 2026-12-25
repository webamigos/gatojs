import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";
import { toolKeyOfWireName } from "@/shared/lib/mcp-tools/registry";
import type { TokenConnection } from "../contracts/token-connection.schemas";
import { toolCallSchema } from "../contracts/tool-call.schemas";
import type { CallBody } from "./call-body";

const UNKNOWN_TOOL = "unknown";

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
  const sent = toolCallSchema.safeParse(
    body.kind === "call" ? body.call : undefined,
  );
  if (!sent.success) {
    return null;
  }
  const name = sent.data.params?.name;
  const key = name === undefined ? name : toolKeyOfWireName(tools, name);
  return { ...caller, operation: key ?? UNKNOWN_TOOL };
}
