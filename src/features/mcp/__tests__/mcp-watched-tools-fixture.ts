import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import type {
  McpObjectSchema,
  McpTool,
  McpToolRegistryInput,
} from "@/shared/lib/mcp-tools/types";

const CHECKED_OR_DESCRIBED = ["title", "description", "input", "output"];

export const readFields: string[] = [];

function watchedTool(key: string, output: McpObjectSchema): McpTool {
  const tool = defineQueryTool({
    title: `Title of ${key}`,
    description: `Description of ${key}.`,
    input: z.object({}),
    output,
    run: () => ({}),
  });
  return new Proxy(tool, {
    get(target, field, receiver) {
      if (CHECKED_OR_DESCRIBED.includes(String(field))) {
        readFields.push(`${key} ${String(field)}`);
      }
      return Reflect.get(target, field, receiver);
    },
  });
}

export function readFieldsOf(key: string): string[] {
  const own = readFields.filter((read) => read.startsWith(`${key} `));
  return [...new Set(own.map((read) => read.slice(key.length + 1)))].sort();
}

export function watchedTools(): McpToolRegistryInput["tools"] {
  const tools = {
    "account.first": watchedTool("account.first", z.object({})),
    "account.second": watchedTool("account.second", z.object({})),
    "account.broken": watchedTool(
      "account.broken",
      z.object({ at: z.date().optional() }),
    ),
  };
  return [{ module: "account", value: defineMcpTools("account", tools) }];
}
