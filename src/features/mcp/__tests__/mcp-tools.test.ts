import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import { moduleMcpTools } from "@/mcp-tools.generated";
import { modules } from "@/modules.data.generated";
import { mcpToolRegistry } from "@/shared/lib/mcp-tools/registry";
import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";

describe("the tools of the mcp module", () => {
  it("are in the generated list, which the endpoint reads", () => {
    const tools = mcpToolRegistry({
      tools: moduleMcpTools as McpToolRegistryInput["tools"],
      modules,
    });

    expect(
      tools
        .filter(({ module }) => module === "mcp")
        .map(({ key, wireName, definition }) => ({
          key,
          wireName,
          permission: definition.permission,
          fields: Object.keys(definition.output.shape),
          input: Object.keys(definition.input.shape),
        })),
    ).toEqual([
      {
        key: "mcp.whoami",
        wireName: "mcp_whoami",
        permission: undefined,
        fields: ["user", "organization", "role", "scopes", "app"],
        input: [],
      },
    ]);
  });
});
