// @vitest-environment node
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

// WHY: mcp-endpoint-reads-no-environment-switch.test.ts ships with core and finds nothing to check in a
// project without the module, so only this repository can say that the files are where it looks.
describe("the files that the environment check of the MCP endpoint reads", () => {
  it.each([
    "src/app/api/mcp/route.ts",
    "src/features/mcp/services/principal-resolver.ts",
    "src/features/mcp/env.ts",
  ])("has %s", (file) => {
    expect(existsSync(path.join(repoRoot, file))).toBe(true);
  });
});
