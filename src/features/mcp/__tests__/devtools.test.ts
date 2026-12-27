// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createDevtoolsTabRegistry } from "@/features/devtools/contracts/devtools-tabs";
import { devtoolsTabs } from "../devtools";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

describe("the dev console tab of the mcp module", () => {
  it("is called MCP, comes after the tabs of the console itself and shows tool calls", () => {
    expect(devtoolsTabs).toStrictEqual([
      {
        id: "mcp.calls",
        priority: 80,
        label: "MCP",
        kinds: ["mcp.tool-call"],
        component: expect.any(Function),
      },
    ]);
  });

  it("is accepted by the registry of the console and loads a component", async () => {
    const [tab] = createDevtoolsTabRegistry([
      { module: "mcp", value: devtoolsTabs },
    ]);

    expect(tab?.id).toBe("mcp.calls");
    expect(typeof (await tab?.component())?.default).toBe("function");
  });

  it("is listed as experimental", () => {
    const points = JSON.parse(
      readRepoFile("src/features/mcp/extension-points.json"),
    );

    expect(points.devtoolsTabs).toStrictEqual({
      "mcp.calls": {
        stability: "experimental",
        description: expect.stringMatching(/\S/),
      },
    });
  });

  it("is registered in the generated file", () => {
    expect(readRepoFile("src/devtools.generated.ts")).toContain(
      '{ module: "mcp", value: mcpDevtoolsTabs }',
    );
  });
});
