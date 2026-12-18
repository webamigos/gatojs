import { existsSync } from "node:fs";
import { cp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import type { ScaffoldFs } from "../apply.js";
import type { ScaffoldKind, ScaffoldKindName, ScaffoldPlan } from "../types.js";
import {
  fsFailingWriteOf,
  makeFixtureProject,
  NOTES_MODULE_SOURCE,
  writeProjectFile,
} from "./fixture-project.js";

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(async () => {
  projectDir = await makeFixtureProject();
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

const THING: string = "thing";
const PAIR: string = "pair";

async function stateEdit(dir: string) {
  const previous = await readFile(join(dir, ".gato/state.json"), "utf8");
  return {
    path: ".gato/state.json",
    previous,
    next: previous.replace(
      '"description": "Notes"',
      '"description": "Notes and things"',
    ),
  };
}

function emptyPlan(): ScaffoldPlan {
  return {
    creates: [],
    edits: [],
    problems: [],
    skipped: [],
    toTranslate: [],
    nextSteps: [],
    tests: [],
    generate: true,
  };
}

function thingKind(
  options: { problems?: string[]; generate?: boolean } = {},
): ScaffoldKind {
  return {
    name: THING as ScaffoldKindName,
    usage: "thing <feature> [--label <text>]",
    positionals: ["feature"],
    options: { label: { type: "string" } },
    async plan({ facts, positionals, values }) {
      const label = typeof values.label === "string" ? values.label : null;
      return {
        ...emptyPlan(),
        creates: [
          {
            path: `src/features/${positionals[0]}/thing.ts`,
            content:
              label === null
                ? "export const thing = 1;\n"
                : `export const thing = "${label}";\n`,
          },
        ],
        edits: [await stateEdit(facts.projectDir)],
        problems: options.problems ?? [],
        generate: options.generate ?? true,
      };
    },
  };
}

function pairKind(): ScaffoldKind {
  return {
    name: PAIR as ScaffoldKindName,
    usage: "pair <feature>",
    positionals: ["feature"],
    options: {},
    async plan({ facts }) {
      return {
        ...emptyPlan(),
        edits: [await stateEdit(facts.projectDir)],
        creates: [
          { path: "src/features/notes/a.ts", content: "export const a = 1;\n" },
          { path: "src/features/notes/b.ts", content: "export const b = 1;\n" },
        ],
      };
    },
  };
}

async function run(
  argv: string[],
  options: {
    kinds?: readonly ScaffoldKind[];
    fs?: ScaffoldFs;
    dir?: string;
  } = {},
) {
  return runNew({
    argv,
    projectDir: options.dir ?? projectDir,
    distribution: "bundle",
    kinds: options.kinds ?? [thingKind()],
    runGenerate,
    fs: options.fs,
  });
}

describe("runNew writing a plan", () => {
  it("creates the file, updates the state, lists both and runs generate once", async () => {
    const outcome = await run(["thing", "notes"]);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stderr).toBe("");
    expect(
      await readFile(join(projectDir, "src/features/notes/thing.ts"), "utf8"),
    ).toBe("export const thing = 1;\n");
    expect(
      await readFile(join(projectDir, ".gato/state.json"), "utf8"),
    ).toContain('"description": "Notes and things"');
    expect(
      outcome.stdout.startsWith(
        "created src/features/notes/thing.ts\nupdated .gato/state.json\n",
      ),
    ).toBe(true);
    expect(runGenerate).toHaveBeenCalledTimes(1);
    expect(runGenerate).toHaveBeenCalledWith(projectDir);
  });

  it("passes kind options to the plan", async () => {
    const outcome = await run(["thing", "notes", "--label", "hello"]);
    expect(outcome.exitCode).toBe(0);
    expect(
      await readFile(join(projectDir, "src/features/notes/thing.ts"), "utf8"),
    ).toBe('export const thing = "hello";\n');
  });

  it("refuses the second identical run, changes nothing and skips generate", async () => {
    await run(["thing", "notes"]);
    runGenerate.mockClear();
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["thing", "notes"]);
    expect(outcome).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "Nothing was written:\n- File exists: src/features/notes/thing.ts\n",
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses a plan with problems and lists every one without writing", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["thing", "notes"], {
      kinds: [thingKind({ problems: ["a", "b"] })],
    });
    expect(outcome).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Nothing was written:\n- a\n- b\n",
    });
    expect(existsSync(join(projectDir, "src/features/notes/thing.ts"))).toBe(
      false,
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses a plan that targets a test path without writing anything", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["thing", "notes/__tests__"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      "Nothing was written:\n- Refusing to write a test file: src/features/notes/__tests__/thing.ts (tests are written by the test-writer)\n",
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });
});

describe("runNew when a write fails", () => {
  it("rolls back the created file and the edit and names the failing path", async () => {
    const stateBefore = await readFile(
      join(projectDir, ".gato/state.json"),
      "utf8",
    );
    const outcome = await run(["pair", "notes"], {
      kinds: [pairKind()],
      fs: fsFailingWriteOf("src/features/notes/b.ts"),
    });
    expect(outcome.exitCode).toBe(1);
    expect(
      outcome.stderr.startsWith("Could not write src/features/notes/b.ts: "),
    ).toBe(true);
    expect(outcome.stderr.endsWith("; the run was rolled back\n")).toBe(true);
    expect(existsSync(join(projectDir, "src/features/notes/a.ts"))).toBe(false);
    expect(existsSync(join(projectDir, "src/features/notes/b.ts"))).toBe(false);
    expect(await readFile(join(projectDir, ".gato/state.json"), "utf8")).toBe(
      stateBefore,
    );
    expect(
      await readFile(join(projectDir, "src/features/notes/module.ts"), "utf8"),
    ).toBe(NOTES_MODULE_SOURCE);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("lists the paths it could not restore when the rollback fails too", async () => {
    const outcome = await run(["pair", "notes"], {
      kinds: [pairKind()],
      fs: fsFailingWriteOf("src/features/notes/b.ts", { failingRm: true }),
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toContain(
      "Rollback failed; restore these paths by hand: src/features/notes/a.ts",
    );
    expect(runGenerate).not.toHaveBeenCalled();
  });
});

describe("runNew --dry-run", () => {
  it("prints the plan, writes nothing and skips generate", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["thing", "notes", "--dry-run"]);
    expect(outcome.exitCode).toBe(0);
    expect(
      outcome.stdout.startsWith(
        "would create src/features/notes/thing.ts\nwould update .gato/state.json\n",
      ),
    ).toBe(true);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses a conflicting plan like a real run", async () => {
    await run(["thing", "notes"]);
    runGenerate.mockClear();
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["thing", "notes", "--dry-run"]);
    expect(outcome).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "Nothing was written:\n- File exists: src/features/notes/thing.ts\n",
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("reports dryRun true in JSON", async () => {
    const outcome = await run(["thing", "notes", "--dry-run", "--json"]);
    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: true,
      dryRun: true,
      created: ["src/features/notes/thing.ts"],
      updated: [".gato/state.json"],
      skipped: [],
      toTranslate: [],
      nextSteps: [],
      tests: [],
    });
    expect(existsSync(join(projectDir, "src/features/notes/thing.ts"))).toBe(
      false,
    );
  });
});

describe("runNew --json", () => {
  it("prints exactly one JSON line on stdout", async () => {
    const outcome = await run(["thing", "notes", "--json"]);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout.trimEnd().split("\n")).toHaveLength(1);
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: true,
      dryRun: false,
      created: ["src/features/notes/thing.ts"],
      updated: [".gato/state.json"],
      skipped: [],
      toTranslate: [],
      nextSteps: [],
      tests: [],
    });
  });

  it("prints a refusal as JSON on stdout with an empty stderr", async () => {
    await run(["thing", "notes"]);
    const outcome = await run(["thing", "notes", "--json"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    expect(outcome.stdout.trimEnd().split("\n")).toHaveLength(1);
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: false,
      problems: ["File exists: src/features/notes/thing.ts"],
    });
  });
});

describe("runNew and gato generate", () => {
  it("--no-generate skips generate and makes it the first next step", async () => {
    const outcome = await run(["thing", "notes", "--no-generate", "--json"]);
    expect(outcome.exitCode).toBe(0);
    expect(runGenerate).not.toHaveBeenCalled();
    expect(JSON.parse(outcome.stdout).nextSteps).toEqual([
      "npm run gato -- generate",
    ]);
  });

  it("--no-generate prints the generate step in the human report", async () => {
    const outcome = await run(["thing", "notes", "--no-generate"]);
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain("npm run gato -- generate");
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("a plan without generate neither runs it nor lists it", async () => {
    const outcome = await run(["thing", "notes", "--json"], {
      kinds: [thingKind({ generate: false })],
    });
    expect(outcome.exitCode).toBe(0);
    expect(runGenerate).not.toHaveBeenCalled();
    expect(JSON.parse(outcome.stdout).nextSteps).toEqual([]);
  });

  it("keeps the files when generate fails and says how to finish", async () => {
    runGenerate.mockRejectedValueOnce(new Error("boom"));
    const outcome = await run(["thing", "notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      "Files written; gato generate failed: boom. Fix it and run npm run gato -- generate\n",
    );
    expect(
      await readFile(join(projectDir, "src/features/notes/thing.ts"), "utf8"),
    ).toBe("export const thing = 1;\n");
  });
});

describe("runNew outside a project", () => {
  it("refuses in the GatoJS repository", async () => {
    const repoDir = await makeTempDir("gato-repo-");
    await cp(projectDir, repoDir, { recursive: true });
    await writeProjectFile(
      repoDir,
      "gato/gato.json",
      '{ "version": "0.119.0" }\n',
    );
    const before = await snapshotDir(repoDir, []);
    const outcome = await run(["thing", "notes"], { dir: repoDir });
    expect(outcome).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "Nothing was written:\n- gato new creates project features; in the GatoJS repository write a GatoJS module by hand: https://docs.gatojs.com/contributing/new-kit-module\n",
    });
    expect(await snapshotDir(repoDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("refuses in a directory without .gato/state.json", async () => {
    const emptyDir = await makeTempDir("gato-empty-");
    const outcome = await run(["thing", "notes"], { dir: emptyDir });
    expect(outcome).toEqual({
      exitCode: 1,
      stdout: "",
      stderr:
        "Nothing was written:\n- No .gato/state.json here: run gato new inside a GatoJS project\n",
    });
    expect(await snapshotDir(emptyDir, [])).toEqual({});
  });
});

describe("runNew arguments", () => {
  it("asks for a kind and lists the registered ones", async () => {
    expect(await run([])).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Specify what to create: thing\n",
    });
  });

  it("refuses an unknown kind and lists the registered ones", async () => {
    expect(await run(["widget"])).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Unknown kind: widget. Kinds: thing\n",
    });
  });

  it("refuses an unknown option", async () => {
    const before = await snapshotDir(projectDir, []);
    expect(await run(["thing", "notes", "--force"])).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Unknown option: --force\n",
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("asks for the kind's first positional", async () => {
    expect(await run(["thing"])).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Specify the feature\n",
    });
  });

  it("refuses an extra positional", async () => {
    expect(await run(["thing", "notes", "extra"])).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Unexpected argument: extra\n",
    });
  });
});

describe("runNew --json on failures", () => {
  it("prints a write failure as JSON with an empty stderr", async () => {
    const outcome = await run(["pair", "notes", "--json"], {
      kinds: [pairKind()],
      fs: fsFailingWriteOf("src/features/notes/b.ts"),
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    const report = JSON.parse(outcome.stdout);
    expect(report.ok).toBe(false);
    expect(Object.keys(report).sort()).toEqual(["ok", "problems"]);
    expect(report.problems).toHaveLength(1);
    expect(
      report.problems[0].startsWith(
        "Could not write src/features/notes/b.ts: ",
      ),
    ).toBe(true);
  });

  it("prints a generate failure as JSON with an empty stderr", async () => {
    runGenerate.mockRejectedValueOnce(new Error("boom"));
    const outcome = await run(["thing", "notes", "--json"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: false,
      problems: [
        "Files written; gato generate failed: boom. Fix it and run npm run gato -- generate",
      ],
    });
  });

  it("prints a missing state as JSON with an empty stderr", async () => {
    const emptyDir = await makeTempDir("gato-empty-");
    const outcome = await run(["thing", "notes", "--json"], { dir: emptyDir });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: false,
      problems: [
        "No .gato/state.json here: run gato new inside a GatoJS project",
      ],
    });
  });
});

describe("runNew kind list and repository detection", () => {
  it("lists every registered kind, comma separated", async () => {
    expect(await run([], { kinds: [thingKind(), pairKind()] })).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "Specify what to create: thing, pair\n",
    });
  });

  it("does not take a project with a gato folder but no gato.json for the GatoJS repository", async () => {
    await writeProjectFile(projectDir, "gato/notes.md", "notes\n");
    const outcome = await run(["thing", "notes"]);
    expect(outcome.exitCode).toBe(0);
    expect(
      await readFile(join(projectDir, "src/features/notes/thing.ts"), "utf8"),
    ).toBe("export const thing = 1;\n");
  });
});
