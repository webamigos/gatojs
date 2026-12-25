import { z } from "zod";
import { moduleMcpTools } from "@/mcp-tools.generated";
import type {
  McpTool,
  McpToolRegistryInput,
} from "@/shared/lib/mcp-tools/types";

export function generatedTool(key: string): McpTool {
  const entries: McpToolRegistryInput["tools"] = moduleMcpTools;
  const tool = entries
    .flatMap(({ value }) => Object.entries(value.tools))
    .find(([toolKey]) => toolKey === key)?.[1];
  if (tool === undefined) {
    throw new Error(`the generated list has no tool ${key}`);
  }
  return tool;
}

interface PageSchema {
  required?: string[];
  properties: {
    items: { items: { properties: Record<string, unknown> } };
  };
}

export function outputSchemaOf(key: string): PageSchema {
  const { output } = generatedTool(key);
  return z.toJSONSchema(output, { io: "output" }) as unknown as PageSchema;
}

export function acceptsInput(key: string, input: unknown): boolean {
  return generatedTool(key).input.safeParse(input).success;
}
