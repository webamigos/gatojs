import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import type { ScaffoldKind, ScaffoldKindName, ScaffoldPlan } from "../types.js";
import { makeDataProject } from "./data-project.js";
import { makeFixtureProject } from "./fixture-project.js";

const THING: string = "thing";

function thingKind(): ScaffoldKind {
  const plan: ScaffoldPlan = {
    creates: [],
    edits: [],
    problems: [],
    skipped: [],
    toTranslate: [],
    nextSteps: [],
    tests: [],
    generate: false,
  };
  return {
    name: THING as ScaffoldKindName,
    usage: "thing <feature>",
    positionals: ["feature"],
    options: {},
    async plan() {
      return plan;
    },
  };
}

let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(() => {
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function runWith(
  dir: string,
  argv: string[],
  kinds: readonly ScaffoldKind[],
) {
  return runNew({
    argv,
    projectDir: dir,
    distribution: "bundle",
    kinds,
    runGenerate,
  });
}

describe("gato new --json prints JSON for argument errors", () => {
  it.each([
    [["widget", "--json"], "Unknown kind: widget. Kinds: thing"],
    [["--json"], "Specify what to create: thing"],
    [["thing", "--json"], "Specify the feature"],
    [["thing", "notes", "--force", "--json"], "Unknown option: --force"],
  ])(
    "%j gives the problem %j on stdout and nothing on stderr",
    async (argv, problem) => {
      const dir = await makeFixtureProject();
      const outcome = await runWith(dir, argv, [thingKind()]);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.stderr).toBe("");
      expect(JSON.parse(outcome.stdout)).toEqual({
        ok: false,
        problems: [problem],
      });
    },
  );

  it("prints an extra positional as JSON too", async () => {
    const dir = await makeFixtureProject();
    const outcome = await runWith(
      dir,
      ["thing", "notes", "extra", "--json"],
      [thingKind()],
    );
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    const report = JSON.parse(outcome.stdout);
    expect(report.ok).toBe(false);
    expect(report.problems).toHaveLength(1);
  });

  it("keeps the plain text on stderr without --json", async () => {
    const dir = await makeFixtureProject();
    const outcome = await runWith(dir, ["widget"], [thingKind()]);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toBe("Unknown kind: widget. Kinds: thing\n");
  });
});

describe("gato new: an unreadable JSON file is a refusal that names the file", () => {
  it.each([
    ["src/features/notes/i18n/en.json", "{not json"],
    ["src/features/notes/i18n/pl.json", ""],
    ["src/features/notes/extension-points.json", '{"commands": '],
  ])("%s", async (file, content) => {
    const dir = await makeDataProject({ files: { [file]: content } });
    const before = await snapshotDir(dir, []);
    const outcome = await runWith(
      dir,
      ["command", "notes", "create-note"],
      SCAFFOLD_KINDS,
    );
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stdout).toBe("");
    expect(outcome.stderr).toBe(
      `Nothing was written:\n- Cannot read ${file}: invalid JSON\n`,
    );
    expect(outcome.stderr).not.toContain("SyntaxError");
    expect(outcome.stderr).not.toMatch(/\n\s+at /);
    expect(await snapshotDir(dir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("prints it as JSON with --json", async () => {
    const dir = await makeDataProject({
      files: { "src/features/notes/i18n/en.json": "{not json" },
    });
    const outcome = await runWith(
      dir,
      ["command", "notes", "create-note", "--json"],
      SCAFFOLD_KINDS,
    );
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: false,
      problems: ["Cannot read src/features/notes/i18n/en.json: invalid JSON"],
    });
  });
});
