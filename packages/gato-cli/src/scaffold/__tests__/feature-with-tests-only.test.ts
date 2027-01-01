import { existsSync } from "node:fs";
import { mkdir, readFile, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { readState } from "../../manifest/state.js";
import type { ScaffoldFs } from "../apply.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import {
  FIXTURE_STATE,
  fsFailingWriteOf,
  writeProjectFile,
} from "./fixture-project.js";

const TEST_SOURCE = 'import { it } from "vitest";\n\nit.todo("lists notes");\n';
const PAGE = "export default function Page() {\n  return null;\n}\n";

const FEATURE_TEST = "src/features/notes/__tests__/a.test.ts";
const DEEP_FEATURE_TEST =
  "src/features/notes/services/queries/__tests__/b.integration.test.ts";
const ROUTE_TEST = "src/app/[locale]/(app)/notes/__tests__/page.test.tsx";

const FOLDER_EXISTS =
  "Nothing was written:\n- Folder src/features/notes already exists\n";
const APP_ROUTE_EXISTS =
  "Nothing was written:\n- Route /notes already exists: src/app/[locale]/(app)/notes\n";

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(async () => {
  projectDir = await makeTempDir("gato-tests-only-");
  await writeProjectFile(
    projectDir,
    ".gato/state.json",
    `${JSON.stringify({ ...FIXTURE_STATE, projectModules: {} }, null, 2)}\n`,
  );
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

function newNotes(options: { fs?: ScaffoldFs; flags?: string[] } = {}) {
  return runNew({
    argv: ["feature", "notes", ...(options.flags ?? [])],
    projectDir,
    kinds: SCAFFOLD_KINDS,
    runGenerate,
    fs: options.fs,
  });
}

function read(path: string): Promise<string> {
  return readFile(join(projectDir, path), "utf8");
}

async function expectWritten(): Promise<void> {
  const outcome = await newNotes({ flags: ["--json"] });
  const report = JSON.parse(outcome.stdout);
  expect(report.problems).toBeUndefined();
  expect(outcome.exitCode).toBe(0);
  expect([...report.created].sort()).toEqual([
    "src/app/[locale]/(app)/notes/page.tsx",
    "src/features/notes/extension-points.json",
    "src/features/notes/i18n/en.json",
    "src/features/notes/i18n/pl.json",
    "src/features/notes/module.ts",
  ]);
  expect(report.updated).toEqual([".gato/state.json"]);
  expect(await read("src/features/notes/module.ts")).toContain('key: "notes"');
  expect(await read("src/app/[locale]/(app)/notes/page.tsx")).toContain(
    "NotesPage",
  );
  const state = await readState(projectDir);
  expect(state?.projectModules?.notes?.manifest.files).toEqual([
    "src/features/notes/**",
    "src/app/[locale]/(app)/notes/**",
  ]);
  expect(runGenerate).toHaveBeenCalledTimes(1);
}

async function expectRefused(stderr: string): Promise<void> {
  const before = await snapshotDir(projectDir, []);
  const outcome = await newNotes();
  expect(outcome).toEqual({ exitCode: 1, stdout: "", stderr });
  expect(await snapshotDir(projectDir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new feature: folders that hold only tests", () => {
  it.each([
    ["a unit test of the feature", [FEATURE_TEST]],
    ["a deep integration test of the feature", [DEEP_FEATURE_TEST]],
    ["a test next to the code", ["src/features/notes/notes.test.ts"]],
    [
      "a test and its helper in __tests__",
      [FEATURE_TEST, "src/features/notes/__tests__/fixtures.ts"],
    ],
    ["a test of the page", [ROUTE_TEST]],
    [
      "tests of the feature and of the page",
      [FEATURE_TEST, DEEP_FEATURE_TEST, ROUTE_TEST],
    ],
  ])("writes the feature next to %s and keeps it", async (_label, tests) => {
    for (const path of tests) {
      await writeProjectFile(projectDir, path, TEST_SOURCE);
    }
    await expectWritten();
    for (const path of tests) {
      expect(await read(path)).toBe(TEST_SOURCE);
    }
  });

  it("plans the same files with --dry-run and writes nothing", async () => {
    await writeProjectFile(projectDir, FEATURE_TEST, TEST_SOURCE);
    await writeProjectFile(projectDir, ROUTE_TEST, TEST_SOURCE);
    const before = await snapshotDir(projectDir, []);
    const outcome = await newNotes({ flags: ["--dry-run"] });
    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout).toContain(
      "would create src/features/notes/module.ts\n",
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });
});

describe("gato new feature: tests next to other files", () => {
  it("still refuses an empty feature folder", async () => {
    await mkdir(join(projectDir, "src/features/notes"), { recursive: true });
    await expectRefused(FOLDER_EXISTS);
  });

  it.each([
    "src/features/notes/notes.md",
    "src/features/notes/README.md",
    "src/features/notes/.gitkeep",
    "src/features/notes/services/queries/list-notes-query.ts",
    "src/features/notes/e2e/open-notes.ts",
  ])("refuses a feature folder with tests and %s", async (path) => {
    await writeProjectFile(projectDir, FEATURE_TEST, TEST_SOURCE);
    await writeProjectFile(projectDir, DEEP_FEATURE_TEST, TEST_SOURCE);
    await writeProjectFile(projectDir, path, "mine\n");
    await expectRefused(FOLDER_EXISTS);
  });

  it.each([
    "src/app/[locale]/(app)/notes/page.tsx",
    "src/app/[locale]/(app)/notes/[id]/page.tsx",
  ])("refuses a route folder with a test and %s", async (path) => {
    await writeProjectFile(projectDir, ROUTE_TEST, TEST_SOURCE);
    await writeProjectFile(projectDir, path, PAGE);
    await expectRefused(APP_ROUTE_EXISTS);
  });

  it("refuses when only the feature folder holds tests only and the route has a page", async () => {
    await writeProjectFile(projectDir, FEATURE_TEST, TEST_SOURCE);
    await writeProjectFile(
      projectDir,
      "src/app/[locale]/(app)/notes/page.tsx",
      PAGE,
    );
    await expectRefused(APP_ROUTE_EXISTS);
  });

  it.each([
    ["(app)", "src/app/[locale]/(auth)/notes"],
    ["(app)", "src/app/[locale]/notes"],
    ["(auth)", "src/app/[locale]/(app)/notes"],
  ])(
    "refuses when %s/notes holds only tests and %s has a page",
    async (group, route) => {
      await writeProjectFile(
        projectDir,
        `src/app/[locale]/${group}/notes/__tests__/page.test.tsx`,
        TEST_SOURCE,
      );
      await writeProjectFile(projectDir, `${route}/page.tsx`, PAGE);
      await expectRefused(
        `Nothing was written:\n- Route /notes already exists: ${route}\n`,
      );
    },
  );

  it("still refuses a feature of projectModules whose folder holds only tests", async () => {
    await writeProjectFile(
      projectDir,
      ".gato/state.json",
      `${JSON.stringify(FIXTURE_STATE, null, 2)}\n`,
    );
    await writeProjectFile(projectDir, FEATURE_TEST, TEST_SOURCE);
    await expectRefused(
      "Nothing was written:\n- Feature notes already exists in projectModules\n",
    );
  });
});

describe("gato new feature: symbolic links", () => {
  it.each([
    [
      "a test that is a link to a file",
      "src/features/notes/__tests__/linked.test.ts",
      "outside/linked.test.ts",
      FOLDER_EXISTS,
    ],
    [
      "a __tests__ folder that is a link",
      "src/features/notes/__tests__",
      "outside",
      FOLDER_EXISTS,
    ],
    [
      "a link that leads nowhere",
      "src/features/notes/__tests__/gone.test.ts",
      "outside/gone.test.ts",
      FOLDER_EXISTS,
    ],
    [
      "a feature folder that is a link",
      "src/features/notes",
      "outside",
      FOLDER_EXISTS,
    ],
    [
      "a page test that is a link to a file",
      "src/app/[locale]/(app)/notes/__tests__/page.test.tsx",
      "outside/linked.test.ts",
      APP_ROUTE_EXISTS,
    ],
  ])("refuses %s", async (_label, link, target, stderr) => {
    await writeProjectFile(projectDir, "outside/linked.test.ts", TEST_SOURCE);
    await mkdir(dirname(join(projectDir, link)), { recursive: true });
    await symlink(join(projectDir, target), join(projectDir, link));
    const stateBefore = await read(".gato/state.json");
    const outcome = await newNotes();
    expect(outcome).toEqual({ exitCode: 1, stdout: "", stderr });
    expect(await read(".gato/state.json")).toBe(stateBefore);
    expect(existsSync(join(projectDir, "src/features/notes/module.ts"))).toBe(
      false,
    );
    expect(
      existsSync(join(projectDir, "src/app/[locale]/(app)/notes/page.tsx")),
    ).toBe(false);
    expect(runGenerate).not.toHaveBeenCalled();
  });
});

describe("gato new feature: a failed write next to tests", () => {
  it.each([
    "src/features/notes/module.ts",
    "src/app/[locale]/(app)/notes/page.tsx",
    ".gato/state.json",
  ])("keeps the tests when writing %s fails", async (failing) => {
    await writeProjectFile(projectDir, FEATURE_TEST, TEST_SOURCE);
    await writeProjectFile(projectDir, DEEP_FEATURE_TEST, TEST_SOURCE);
    await writeProjectFile(projectDir, ROUTE_TEST, TEST_SOURCE);
    const before = await snapshotDir(projectDir, []);
    const outcome = await newNotes({
      fs: fsFailingWriteOf(failing, { once: true }),
    });
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toContain(`Could not write ${failing}: `);
    expect(outcome.stderr).toContain("; the run was rolled back\n");
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });
});
