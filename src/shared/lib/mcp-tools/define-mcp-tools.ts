import type {
  McpObjectSchema,
  McpQueryTool,
  McpQueryToolDeclaration,
  McpToolMap,
  ModuleMcpTools,
} from "./types";

export function defineQueryTool<
  I extends McpObjectSchema,
  O extends McpObjectSchema,
>(declaration: McpQueryToolDeclaration<I, O>): McpQueryTool<I, O> {
  return {
    ...declaration,
    kind: "query",
    annotations: { readOnlyHint: true, openWorldHint: false },
  };
}

export function defineMcpTools(
  module: string,
  tools: McpToolMap,
): ModuleMcpTools {
  return { module, tools };
}
