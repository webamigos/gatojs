import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createProject, removeTempDirs } from "../../__tests__/helpers.js";
import { generate } from "../../generate/index.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import { LIST_TOOL_FILE } from "./mcp-tool-files.js";

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new mcp-tool with the real gato generate, in a project without the mcp module", () => {
  it("lists the tool of a new feature and a second generate has nothing to change", async () => {
    const projectDir = await createProject("notes-app", []);
    for (const argv of [
      ["feature", "notes"],
      ["model", "notes", "Note"],
      ["mcp-tool", "notes", "list"],
    ]) {
      const outcome = await runNew({
        argv,
        projectDir,
        kinds: SCAFFOLD_KINDS,
        runGenerate: (dir) => generate(dir).then(() => undefined),
      });
      expect(outcome.stderr).toBe("");
    }
    const read = (path: string) => readFile(join(projectDir, path), "utf8");
    expect(existsSync(join(projectDir, "src/features/mcp"))).toBe(false);
    expect(await read("src/features/notes/mcp-tools.ts")).toBe(LIST_TOOL_FILE);
    expect(await read("src/mcp-tools.generated.ts")).toContain(
      '{ module: "notes", value: notesMcpTools }',
    );
    expect((await read("EXTENSION_POINTS.md")).split("\n")).toContain(
      "| `notes.list` | notes | experimental | Lists the note records of the organization, newest first. |",
    );
    expect((await generate(projectDir)).changed).toEqual([]);
  }, 60_000);
});
