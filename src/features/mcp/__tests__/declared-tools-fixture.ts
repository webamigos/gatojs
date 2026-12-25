import * as generated from "@/mcp-tools.generated";
import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";

// WHY: Vitest gives the real module to the second of two concurrent imports of a mocked one, and
// the route imports this list in each call. So the export of the real module is replaced here.
export function declareTools(entries: McpToolRegistryInput["tools"]): void {
  const declared = [...entries];
  Object.defineProperty(generated, "moduleMcpTools", {
    configurable: true,
    enumerable: true,
    get: () => declared,
  });
}
