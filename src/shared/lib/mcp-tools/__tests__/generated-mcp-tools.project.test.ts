// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { modules } from "@/modules.data.generated";
import { z } from "zod";
import { mcpToolRegistry } from "../registry";
import type { McpToolRegistryInput } from "../types";

const GENERATED_FILE = path.join(process.cwd(), "src/mcp-tools.generated.ts");

const declaredModules: McpToolRegistryInput["modules"] = modules;

function listingProblems(
  key: string,
  io: "input" | "output",
  schema: z.ZodType,
): string[] {
  try {
    z.toJSONSchema(schema, { io });
    return [];
  } catch (error) {
    return [`tool ${key}: ${io}: ${String(error)}`];
  }
}

describe("src/mcp-tools.generated.ts", () => {
  it("exists in every project, also without the mcp module", () => {
    expect(fs.existsSync(GENERATED_FILE)).toBe(true);
  });

  it("builds a registry of the project's tools without a problem", async () => {
    const { moduleMcpTools } = (await import(GENERATED_FILE)) as {
      moduleMcpTools: McpToolRegistryInput["tools"];
    };

    expect(Array.isArray(moduleMcpTools)).toBe(true);
    expect(() =>
      mcpToolRegistry({ tools: moduleMcpTools, modules }),
    ).not.toThrow();
  });

  it("has only tools that a client can list, each with a permission of its own module", async () => {
    const { moduleMcpTools } = (await import(GENERATED_FILE)) as {
      moduleMcpTools: McpToolRegistryInput["tools"];
    };
    const problems = moduleMcpTools.flatMap(({ module, value }) => {
      const owner = declaredModules.find(({ key }) => key === module);
      const owned = Object.keys(owner?.permissions ?? {});
      return Object.entries(value.tools).flatMap(
        ([key, { input, output, permission }]) => [
          ...listingProblems(key, "input", input),
          ...listingProblems(key, "output", output),
          ...(permission === undefined || owned.includes(permission)
            ? []
            : [`tool ${key}: permission ${permission} is not of ${module}`]),
        ],
      );
    });

    expect(problems).toEqual([]);
  });
});
