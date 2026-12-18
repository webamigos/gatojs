import * as realFs from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import type { ScaffoldFs } from "../apply.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import { addInputSchema } from "../templates/contracts.js";
import type { ScaffoldKind, ScaffoldKindName, ScaffoldPlan } from "../types.js";
import { makeDataProject } from "./data-project.js";
import { makeFixtureProject } from "./fixture-project.js";

const PAIR: string = "pair";

let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(() => {
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function expectRefusal(dir: string, argv: string[], problem: string) {
  const before = await snapshotDir(dir, []);
  const outcome = await runNew({
    argv,
    projectDir: dir,
    distribution: "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
  expect(outcome.exitCode).toBe(1);
  expect(outcome.stderr).toBe(`Nothing was written:\n- ${problem}\n`);
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new page: params that cannot work", () => {
  it("refuses a param named locale", async () => {
    const dir = await makeDataProject();
    await expectRefusal(
      dir,
      ["page", "notes", "notes/[locale]"],
      'Page path "notes/[locale]": the param name locale is reserved',
    );
  });

  it("refuses the same param twice in one path", async () => {
    const dir = await makeDataProject();
    await expectRefusal(
      dir,
      ["page", "notes", "notes/x/[id]/y/[id]"],
      'Page path "notes/x/[id]/y/[id]": the param id appears twice',
    );
  });
});

describe("gato new feature: the name e2e", () => {
  it("is refused as a reserved name, not as a test path", async () => {
    const dir = await makeFixtureProject();
    await expectRefusal(
      dir,
      ["feature", "e2e"],
      'Feature name "e2e" is reserved',
    );
  });
});

describe("addInputSchema: imports", () => {
  const MULTI_LINE_IMPORT =
    'import {\n  type Alpha,\n  type Beta,\n} from "@/shared/lib/other";\n\nexport const createNoteSchema = z.object({});\n';

  it("adds the missing imports after a multi-line import block", () => {
    expect(
      addInputSchema(MULTI_LINE_IMPORT, {
        schemaName: "deleteNoteSchema",
        withId: true,
      }),
    ).toBe(
      'import {\n  type Alpha,\n  type Beta,\n} from "@/shared/lib/other";\nimport { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const createNoteSchema = z.object({});\n\nexport const deleteNoteSchema = z.object({ id: idSchema });\n',
    );
  });

  it("does not add a second z import when zod is imported with a type specifier", () => {
    const previous =
      'import { z, type ZodType } from "zod";\n\nexport const createNoteSchema = z.object({});\n';
    expect(
      addInputSchema(previous, {
        schemaName: "deleteNoteSchema",
        withId: true,
      }),
    ).toBe(
      'import { z, type ZodType } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const createNoteSchema = z.object({});\n\nexport const deleteNoteSchema = z.object({ id: idSchema });\n',
    );
  });

  it("adds a z import when zod is imported without z", () => {
    const previous =
      'import { type ZodType } from "zod";\n\nexport const createNoteSchema = {};\n';
    expect(
      addInputSchema(previous, {
        schemaName: "archiveNotesSchema",
        withId: false,
      }),
    ).toBe(
      'import { type ZodType } from "zod";\nimport { z } from "zod";\n\nexport const createNoteSchema = {};\n\nexport const archiveNotesSchema = z.object({});\n',
    );
  });

  it("adds no import at all for a schema without an id next to a zod type import", () => {
    const previous =
      'import { z, type ZodType } from "zod";\n\nexport const createNoteSchema = z.object({});\n';
    expect(
      addInputSchema(previous, {
        schemaName: "archiveNotesSchema",
        withId: false,
      }),
    ).toBe(`${previous}\nexport const archiveNotesSchema = z.object({});\n`);
  });
});

describe("applying a plan when a file appears after the check", () => {
  function pairKind(): ScaffoldKind {
    return {
      name: PAIR as ScaffoldKindName,
      usage: "pair <feature>",
      positionals: ["feature"],
      options: {},
      async plan({ facts }) {
        const previous = await readFile(
          join(facts.projectDir, ".gato/state.json"),
          "utf8",
        );
        const plan: ScaffoldPlan = {
          creates: [
            {
              path: "src/features/notes/a.ts",
              content: "export const a = 1;\n",
            },
            {
              path: "src/features/notes/b.ts",
              content: "export const b = 1;\n",
            },
          ],
          edits: [
            {
              path: ".gato/state.json",
              previous,
              next: previous.replace(
                '"description": "Notes"',
                '"description": "Notes and more"',
              ),
            },
          ],
          problems: [],
          skipped: [],
          toTranslate: [],
          nextSteps: [],
          tests: [],
          generate: false,
        };
        return plan;
      },
    };
  }

  function fsWhereFileAppears(relative: string): ScaffoldFs {
    const writeFile = (async (...args: Parameters<typeof realFs.writeFile>) => {
      if (String(args[0]).endsWith(relative)) {
        await realFs.writeFile(args[0], "mine\n");
      }
      return realFs.writeFile(...args);
    }) as ScaffoldFs["writeFile"];
    return {
      readFile: realFs.readFile,
      writeFile,
      mkdir: realFs.mkdir,
      rm: realFs.rm,
    } as ScaffoldFs;
  }

  it("refuses to overwrite it, rolls back the rest and keeps the file", async () => {
    const dir = await makeFixtureProject();
    const stateBefore = await readFile(join(dir, ".gato/state.json"), "utf8");
    const outcome = await runNew({
      argv: ["pair", "notes"],
      projectDir: dir,
      distribution: "bundle",
      kinds: [pairKind()],
      runGenerate,
      fs: fsWhereFileAppears("src/features/notes/b.ts"),
    });
    expect(outcome.exitCode).toBe(1);
    expect(
      outcome.stderr.startsWith("Could not write src/features/notes/b.ts: "),
    ).toBe(true);
    expect(outcome.stderr).toContain("EEXIST");
    expect(outcome.stderr.endsWith("; the run was rolled back\n")).toBe(true);
    expect(await readFile(join(dir, "src/features/notes/b.ts"), "utf8")).toBe(
      "mine\n",
    );
    const { existsSync } = await import("node:fs");
    expect(existsSync(join(dir, "src/features/notes/a.ts"))).toBe(false);
    expect(await readFile(join(dir, ".gato/state.json"), "utf8")).toBe(
      stateBefore,
    );
    expect(runGenerate).not.toHaveBeenCalled();
  });
});
