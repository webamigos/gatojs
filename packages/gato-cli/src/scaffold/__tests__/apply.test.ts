import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { applyPlan } from "../apply.js";
import { readProjectFacts } from "../project.js";
import type { ProjectFacts, ScaffoldPlan } from "../types.js";
import {
  fsFailingWriteOf,
  makeFixtureProject,
  NOTES_MODULE_SOURCE,
} from "./fixture-project.js";

let projectDir: string;
let facts: ProjectFacts;

beforeEach(async () => {
  projectDir = await makeFixtureProject();
  facts = await readProjectFacts(projectDir);
});

afterAll(async () => {
  await removeTempDirs();
});

const EDITED_MODULE = 'export default { key: "notes", commands: [] };\n';

function plan(overrides: Partial<ScaffoldPlan>): ScaffoldPlan {
  return {
    creates: [],
    edits: [],
    problems: [],
    skipped: [],
    toTranslate: [],
    nextSteps: [],
    tests: [],
    generate: true,
    ...overrides,
  };
}

describe("applyPlan", () => {
  it("writes creates and edits and reports no problem", async () => {
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [
          {
            path: "src/features/notes/services/queries/a.ts",
            content: "export const a = 1;\n",
          },
        ],
        edits: [
          {
            path: "src/features/notes/module.ts",
            previous: NOTES_MODULE_SOURCE,
            next: EDITED_MODULE,
          },
        ],
      }),
      { dryRun: false },
    );
    expect(outcome).toEqual({ problems: [] });
    expect(
      await readFile(
        join(projectDir, "src/features/notes/services/queries/a.ts"),
        "utf8",
      ),
    ).toBe("export const a = 1;\n");
    expect(
      await readFile(join(projectDir, "src/features/notes/module.ts"), "utf8"),
    ).toBe(EDITED_MODULE);
  });

  it("refuses an existing create target and leaves every file untouched", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [
          { path: "src/features/notes/fresh.ts", content: "export {};\n" },
          { path: "src/features/notes/module.ts", content: "export {};\n" },
        ],
        edits: [
          {
            path: ".gato/state.json",
            previous: await readFile(
              join(projectDir, ".gato/state.json"),
              "utf8",
            ),
            next: "{}\n",
          },
        ],
      }),
      { dryRun: false },
    );
    expect(outcome).toEqual({
      problems: ["File exists: src/features/notes/module.ts"],
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses an edit whose previous content no longer matches the file", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [
          { path: "src/features/notes/fresh.ts", content: "export {};\n" },
        ],
        edits: [
          {
            path: "src/features/notes/module.ts",
            previous: "export default {};\n",
            next: EDITED_MODULE,
          },
        ],
      }),
      { dryRun: false },
    );
    expect(outcome).toEqual({
      problems: [
        "File changed since the plan was made: src/features/notes/module.ts",
      ],
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses an edit of a file that does not exist", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      facts,
      plan({
        edits: [
          {
            path: "src/features/notes/missing.ts",
            previous: "export {};\n",
            next: "export const x = 1;\n",
          },
        ],
      }),
      { dryRun: false },
    );
    expect(outcome).toEqual({
      problems: ["File to update is missing: src/features/notes/missing.ts"],
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses a test path among valid creates and writes none of them", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [
          { path: "src/features/notes/fresh.ts", content: "export {};\n" },
          {
            path: "src/features/notes/__tests__/fresh.test.ts",
            content: "export {};\n",
          },
        ],
      }),
      { dryRun: false },
    );
    expect(outcome).toEqual({
      problems: [
        "Refusing to write a test file: src/features/notes/__tests__/fresh.test.ts (tests are written by the test-writer)",
      ],
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses a create outside the project and a GatoJS edit, naming both", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [{ path: "../escape.ts", content: "export {};\n" }],
        edits: [
          {
            path: "src/features/dashboard/module.ts",
            previous: "",
            next: "export {};\n",
          },
        ],
      }),
      { dryRun: false },
    );
    expect(outcome.problems).toHaveLength(2);
    expect(outcome.problems).toContain(
      "Refusing to write outside the project: ../escape.ts",
    );
    expect(outcome.problems).toContain(
      "Refusing to write a GatoJS file: src/features/dashboard/module.ts (owned by core)",
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("writes nothing on a dry run of a valid plan", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [
          { path: "src/features/notes/deep/fresh.ts", content: "export {};\n" },
        ],
        edits: [
          {
            path: "src/features/notes/module.ts",
            previous: NOTES_MODULE_SOURCE,
            next: EDITED_MODULE,
          },
        ],
      }),
      { dryRun: true },
    );
    expect(outcome).toEqual({ problems: [] });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(existsSync(join(projectDir, "src/features/notes/deep"))).toBe(false);
  });

  it("reports the same conflict on a dry run", async () => {
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [
          { path: "src/features/notes/module.ts", content: "export {};\n" },
        ],
      }),
      { dryRun: true },
    );
    expect(outcome).toEqual({
      problems: ["File exists: src/features/notes/module.ts"],
    });
  });

  it("rolls back created files, made folders and edits when a write fails", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      facts,
      plan({
        edits: [
          {
            path: "src/features/notes/module.ts",
            previous: NOTES_MODULE_SOURCE,
            next: EDITED_MODULE,
          },
        ],
        creates: [
          {
            path: "src/features/notes/deep/er/a.ts",
            content: "export const a = 1;\n",
          },
          {
            path: "src/features/notes/deep/er/b.ts",
            content: "export const b = 1;\n",
          },
        ],
      }),
      {
        dryRun: false,
        fs: fsFailingWriteOf("src/features/notes/deep/er/b.ts"),
      },
    );
    expect(outcome).toEqual({
      problems: [
        "Could not write src/features/notes/deep/er/b.ts: no space left on device; the run was rolled back",
      ],
      writeFailed: true,
    });
    expect(existsSync(join(projectDir, "src/features/notes/deep"))).toBe(false);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("restores an edit written before the failing write", async () => {
    const outcome = await applyPlan(
      facts,
      plan({
        edits: [
          {
            path: "src/features/notes/module.ts",
            previous: NOTES_MODULE_SOURCE,
            next: EDITED_MODULE,
          },
          {
            path: ".gato/state.json",
            previous: await readFile(
              join(projectDir, ".gato/state.json"),
              "utf8",
            ),
            next: "{}\n",
          },
        ],
        creates: [
          { path: "src/features/notes/a.ts", content: "export const a = 1;\n" },
        ],
      }),
      {
        dryRun: false,
        fs: fsFailingWriteOf(".gato/state.json", { once: true }),
      },
    );
    expect(outcome.problems).toEqual([
      "Could not write .gato/state.json: no space left on device; the run was rolled back",
    ]);
    expect(
      await readFile(join(projectDir, "src/features/notes/module.ts"), "utf8"),
    ).toBe(NOTES_MODULE_SOURCE);
    expect(existsSync(join(projectDir, "src/features/notes/a.ts"))).toBe(false);
  });

  it("refuses an edit of a GatoJS file with only the path problem", async () => {
    const outcome = await applyPlan(
      facts,
      plan({
        edits: [
          {
            path: "src/features/dashboard/module.ts",
            previous: "export {};\n",
            next: "export const changed = 1;\n",
          },
        ],
      }),
      { dryRun: false },
    );
    expect(outcome).toEqual({
      problems: [
        "Refusing to write a GatoJS file: src/features/dashboard/module.ts (owned by core)",
      ],
    });
  });

  it("lists every path it could not remove, comma separated", async () => {
    const outcome = await applyPlan(
      facts,
      plan({
        creates: [
          { path: "src/features/notes/a.ts", content: "export const a = 1;\n" },
          { path: "src/features/notes/b.ts", content: "export const b = 1;\n" },
          { path: "src/features/notes/c.ts", content: "export const c = 1;\n" },
        ],
      }),
      {
        dryRun: false,
        fs: fsFailingWriteOf("src/features/notes/c.ts", { failingRm: true }),
      },
    );
    expect(outcome).toEqual({
      problems: [
        "Could not write src/features/notes/c.ts: no space left on device; Rollback failed; restore these paths by hand: src/features/notes/a.ts, src/features/notes/b.ts",
      ],
      writeFailed: true,
    });
  });
});
