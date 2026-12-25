// @vitest-environment node
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectWithAuthFiles,
  writeProjectFile,
} from "../../../packages/gato-cli/src/__tests__/auth-plugins-kit";
import { removeTempDirs } from "../../../packages/gato-cli/src/__tests__/helpers";
import { generate } from "../../../packages/gato-cli/src/generate/index";
import {
  enabledModuleEntries,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";

const LIST = "export const moduleMcpTools = ";
const repoRoot = path.resolve(import.meta.dirname, "../../..");

afterEach(async () => {
  await removeTempDirs();
});

async function modulesWithTools(config: GatoConfig): Promise<string[]> {
  const dir = await projectWithAuthFiles({
    notes: "export const authPlugin = {};\n",
    uploads: "export const authPlugin = {};\n",
  });
  for (const name of ["notes", "uploads"]) {
    await writeProjectFile(
      dir,
      `src/features/${name}/mcp-tools.ts`,
      "export const mcpTools = {};\n",
    );
  }
  await generate(dir);
  const line = (
    await readFile(path.join(dir, "src/mcp-tools.generated.ts"), "utf8")
  )
    .split("\n")
    .find((candidate) => candidate.startsWith(LIST));
  const entries = runInNewContext((line ?? "").slice(LIST.length), {
    enabledModuleEntries,
    gatoConfig: config,
    notesMcpTools: {},
    uploadsMcpTools: {},
  }) as { module: string }[];
  return Array.from(entries, ({ module }) => module);
}

describe("the generated list of MCP tools", () => {
  it("has the tools of every enabled module, without an mcp module in the project", async () => {
    expect(await modulesWithTools({})).toEqual(["notes", "uploads"]);
  });

  it("leaves out a disabled module", async () => {
    expect(
      await modulesWithTools({ modules: { uploads: { enabled: false } } }),
    ).toEqual(["notes"]);
  });

  it("is empty when every module with tools is disabled", async () => {
    expect(
      await modulesWithTools({
        modules: { notes: { enabled: false }, uploads: { enabled: false } },
      }),
    ).toEqual([]);
  });
});

describe("the core manifest", () => {
  it("brings no MCP SDK, which only the mcp module needs", () => {
    const core = readFileSync(
      path.join(repoRoot, "gato/modules/core.json"),
      "utf8",
    );
    expect(core).not.toContain("@modelcontextprotocol");
  });
});
