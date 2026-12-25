import type { CallToolResult, Tool } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { CallOutcome } from "@/shared/lib/call-log/call-record";
import type { RegisteredMcpTool } from "@/shared/lib/mcp-tools/types";
import { callCorrelationId } from "./call-correlation-id";
import type { ToolCallReport } from "./call-recorder";
import { oncePerKey } from "./once-per-key";
import { serializeToolResult } from "./serialize-tool-result";
import { toolFailureOf } from "./tool-failure";

const MAX_INPUT_PROBLEMS = 10;
const truncationMark = { truncated: z.boolean().optional() };

function jsonSchemaOf(
  schema: z.ZodObject,
  io: "input" | "output",
): Tool["inputSchema"] {
  return z.toJSONSchema(schema, { io }) as Tool["inputSchema"];
}

function describedTool({ wireName, definition }: RegisteredMcpTool): Tool {
  const { title, description, input, output, annotations } = definition;
  return {
    name: wireName,
    title,
    description,
    inputSchema: jsonSchemaOf(input, "input"),
    outputSchema: jsonSchemaOf(output.safeExtend(truncationMark), "output"),
    annotations,
  };
}

export const listedTool = oncePerKey(describedTool);

function refusal(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

function invalidInputText({ issues }: z.ZodError): string {
  const problems = issues
    .slice(0, MAX_INPUT_PROBLEMS)
    .map(({ path, message }) =>
      path.length === 0 ? message : `${path.join(".")}: ${message}`,
    );
  return `Invalid input: ${problems.join("; ")}`;
}

interface RunEnd {
  result: CallToolResult;
  outcome: CallOutcome;
}

async function runTool(
  { key, definition }: RegisteredMcpTool,
  sent: unknown,
): Promise<RunEnd> {
  try {
    const input = await definition.input.safeParseAsync(sent ?? {});
    if (!input.success) {
      return {
        result: refusal(invalidInputText(input.error)),
        outcome: "invalid_input",
      };
    }
    const output = await definition.output.parseAsync(
      await definition.run(input.data),
    );
    const { text, value } = serializeToolResult(output);
    return {
      result: { content: [{ type: "text", text }], structuredContent: value },
      outcome: "ok",
    };
  } catch (error) {
    const { text, outcome } = await toolFailureOf(key, error);
    return { result: refusal(text), outcome };
  }
}

export async function callTool(
  tool: RegisteredMcpTool,
  sent: unknown,
  report: ToolCallReport,
): Promise<CallToolResult> {
  report.started();
  const startedAt = performance.now();
  const { result, outcome } = await runTool(tool, sent);
  const durationMs = Math.round(performance.now() - startedAt);
  report.ended({
    outcome,
    durationMs: outcome === "invalid_input" ? null : durationMs,
  });
  return { ...result, _meta: { correlationId: callCorrelationId() } };
}
