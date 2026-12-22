import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createProject, removeTempDirs } from "../../__tests__/helpers.js";
import { generate } from "../../generate/index.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";

afterAll(async () => {
  await removeTempDirs();
});

describe("gato new feature with the real gato generate", () => {
  it("registers the module and its nav catalogue entry, and a second generate has nothing to change", async () => {
    const projectDir = await createProject("notes-app", []);
    const outcome = await runNew({
      argv: ["feature", "notes"],
      projectDir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate: (dir) => generate(dir).then(() => undefined),
    });
    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
    expect(
      await readFile(join(projectDir, "src/modules.data.generated.ts"), "utf8"),
    ).toContain('import notesModule from "@/features/notes/module";');
    expect(
      await readFile(
        join(projectDir, "src/extension-points.generated.ts"),
        "utf8",
      ),
    ).toContain('key: "notes.home"');
    const second = await generate(projectDir);
    expect(second.changed).toEqual([]);
  }, 60_000);
});

describe("gato new command with the real gato generate", () => {
  it.each([
    ["one long word", `notes.${"a".repeat(161)}`],
    ["a word that ends at the limit", `notes.${"a".repeat(159)}-sent`],
  ])(
    "generates the catalogue of an event with a too long description: %s",
    async (_case, event) => {
      const projectDir = await createProject("notes-app", []);
      const run = (argv: string[]) =>
        runNew({
          argv,
          projectDir,
          distribution: "bundle",
          kinds: SCAFFOLD_KINDS,
          runGenerate: (dir) => generate(dir).then(() => undefined),
        });
      await run(["feature", "notes"]);
      const outcome = await run([
        "command",
        "notes",
        "remind-client",
        "--kind",
        "custom",
        "--event",
        event,
      ]);

      expect(outcome.stderr).toBe("");
      expect(outcome.exitCode).toBe(0);
      expect(
        await readFile(
          join(projectDir, "src/extension-points.generated.ts"),
          "utf8",
        ),
      ).toContain(`"${event}"`);
      expect((await generate(projectDir)).changed).toEqual([]);
    },
    60_000,
  );
});
