// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findExtensionPointProblems } from "../../../scripts/lib/architecture/extension-points";

const TOOLS_FILE = "src/features/x/mcp-tools.ts";
const TOOLS = `export const mcpTools = { module: "x", tools: { "x.list": {}, "x.search": {} } };
`;

describe("MCP tool extension points", { timeout: 20_000 }, () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  const writeCatalog = (keys: string[]) => {
    const mcpTools = keys.map((key) => ({
      key,
      module: "x",
      stability: "experimental",
      description: "d",
    }));
    write(
      "src/extension-points.generated.ts",
      `export const extensionPoints = ${JSON.stringify({ mcpTools })};\n`,
    );
  };

  const problems = () => findExtensionPointProblems(root);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "extension-points-mcp-"));
    write(TOOLS_FILE, TOOLS);
    writeCatalog(["x.list", "x.search"]);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("agree when the catalog lists every declared tool", async () => {
    await expect(problems()).resolves.toEqual([]);
  });

  it("agree when a feature has no mcp-tools.ts and no row", async () => {
    fs.rmSync(path.join(root, TOOLS_FILE));
    writeCatalog([]);
    await expect(problems()).resolves.toEqual([]);
  });

  it("report a declared tool missing from the catalog", async () => {
    writeCatalog(["x.list"]);
    await expect(problems()).resolves.toEqual([
      "x.search: missing from EXTENSION_POINTS.md (src/features/x/mcp-tools.ts)",
    ]);
  });

  it("report a catalogued tool that mcp-tools.ts does not declare", async () => {
    writeCatalog(["x.ghost", "x.list", "x.search"]);
    await expect(problems()).resolves.toEqual([
      "x.ghost: no MCP tool (expected in src/features/x/mcp-tools.ts)",
    ]);
  });

  it("report a catalogued tool of a feature without mcp-tools.ts", async () => {
    fs.rmSync(path.join(root, TOOLS_FILE));
    writeCatalog(["x.list"]);
    await expect(problems()).resolves.toEqual([
      "x.list: no MCP tool (expected in src/features/x/mcp-tools.ts)",
    ]);
  });

  it("report a tool key that does not start with its module", async () => {
    write(
      TOOLS_FILE,
      'export const mcpTools = { module: "x", tools: { "other.list": {} } };\n',
    );
    writeCatalog(["other.list"]);
    await expect(problems()).resolves.toEqual([
      'other.list: must start with "x."',
    ]);
  });
});
