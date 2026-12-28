import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { applyPlan } from "../apply.js";
import { runNew } from "../index.js";
import { targetProblems } from "../paths.js";
import { readProjectFacts } from "../project.js";
import type {
  ProjectFacts,
  ScaffoldKind,
  ScaffoldKindName,
  ScaffoldPlan,
} from "../types.js";
import { writeProjectFile } from "./fixture-project.js";
import { makeWorkflowProject } from "./workflow-project.js";

const WIRING_TEST = "src/features/invoices/__tests__/invoice-workflow.test.ts";
const REFUSED_WIRING_TEST =
  "Refusing to write a test file: src/features/invoices/__tests__/invoice-workflow.test.ts (tests are written by the test-writer)";

let facts: ProjectFacts;

beforeAll(async () => {
  facts = await readProjectFacts(await makeWorkflowProject());
});

afterAll(async () => {
  await removeTempDirs();
});

function planOf(plan: Partial<ScaffoldPlan>): ScaffoldPlan {
  return {
    creates: [],
    edits: [],
    problems: [],
    skipped: [],
    toTranslate: [],
    nextSteps: [],
    tests: [],
    generate: false,
    ...plan,
  };
}

describe("targetProblems with a wiring test", () => {
  it("accepts the one test file the plan marks", async () => {
    expect(
      await targetProblems(facts, WIRING_TEST, { wiringTest: WIRING_TEST }),
    ).toEqual([]);
  });

  it.each([undefined, {}, { wiringTest: undefined }])(
    "refuses the same file with the options %j",
    async (options) => {
      expect(await targetProblems(facts, WIRING_TEST, options)).toEqual([
        REFUSED_WIRING_TEST,
      ]);
    },
  );

  it.each([
    "src/features/invoices/__tests__/credit-note-workflow.test.ts",
    "src/features/invoices/__tests__/invoice.test.ts",
    "src/features/billing/__tests__/invoice-workflow.test.ts",
    "e2e/invoice.spec.ts",
  ])("refuses the other test file %s of the same plan", async (path) => {
    expect(
      await targetProblems(facts, path, { wiringTest: WIRING_TEST }),
    ).toEqual([
      `Refusing to write a test file: ${path} (tests are written by the test-writer)`,
    ]);
  });

  it.each([
    "src/features/invoices/__tests__/invoice.test.ts",
    "src/features/invoices/__tests__/workflow.test.ts",
    "src/features/invoices/__tests__/-workflow.test.ts",
    "src/features/invoices/__tests__/invoice-workflow.test.tsx",
    "src/features/invoices/__tests__/invoice-workflow.spec.ts",
    "src/features/invoices/__tests__/invoice-workflow.integration.test.ts",
    "src/features/invoices/__tests__/invoice-workflow-fixture.ts",
    "src/features/invoices/__tests__/nested/invoice-workflow.test.ts",
    "src/features/invoices/services/__tests__/invoice-workflow.test.ts",
    "src/features/invoices/invoice-workflow.test.ts",
    "src/features/__tests__/invoice-workflow.test.ts",
    "src/shared/invoices/__tests__/invoice-workflow.test.ts",
    "packages/src/features/invoices/__tests__/invoice-workflow.test.ts",
    "e2e/invoice-workflow.test.ts",
  ])("refuses %s although a plan marks it", async (path) => {
    expect(await targetProblems(facts, path, { wiringTest: path })).toEqual([
      `Refusing to write a test file: ${path} (tests are written by the test-writer)`,
    ]);
  });

  it("refuses a marked file that belongs to GatoJS", async () => {
    const owned = {
      ...facts,
      gatoFiles: new Map([[WIRING_TEST, "workflows"]]),
    };

    expect(
      await targetProblems(owned, WIRING_TEST, { wiringTest: WIRING_TEST }),
    ).toEqual([
      `Refusing to write a GatoJS file: ${WIRING_TEST} (owned by workflows)`,
    ]);
  });

  it("refuses a marked file whose folder is a link to the tests of another feature", async () => {
    const projectDir = await makeWorkflowProject();
    await mkdir(join(projectDir, "src/features/billing/__tests__"), {
      recursive: true,
    });
    await symlink(
      join(projectDir, "src/features/billing/__tests__"),
      join(projectDir, "src/features/invoices/__tests__"),
      "dir",
    );

    expect(
      await targetProblems(await readProjectFacts(projectDir), WIRING_TEST, {
        wiringTest: WIRING_TEST,
      }),
    ).toEqual([REFUSED_WIRING_TEST]);
  });

  test.prop([
    fc.stringMatching(/^[a-z][a-z0-9]{0,8}$/),
    fc.stringMatching(/^[a-z][a-z0-9]{0,8}(-[a-z0-9]{1,5})?$/),
  ])(
    "without the mark every test of a workflow is refused",
    async (feature, name) => {
      const path = `src/features/${feature}/__tests__/${name}-workflow.test.ts`;

      expect(await targetProblems(facts, path)).toEqual([
        `Refusing to write a test file: ${path} (tests are written by the test-writer)`,
      ]);
    },
  );
});

describe("applyPlan with a wiring test", () => {
  it("writes the marked file", async () => {
    const projectDir = await makeWorkflowProject();
    const outcome = await applyPlan(
      await readProjectFacts(projectDir),
      planOf({
        creates: [{ path: WIRING_TEST, content: "export {};\n" }],
        wiringTest: WIRING_TEST,
      }),
      { dryRun: false },
    );

    expect(outcome).toEqual({ problems: [] });
    expect(await snapshotDir(projectDir, [])).toMatchObject({
      [WIRING_TEST]: "export {};\n",
    });
  });

  it("writes nothing when a second test file is next to the marked one", async () => {
    const projectDir = await makeWorkflowProject();
    const before = await snapshotDir(projectDir, []);
    const other = "src/features/invoices/__tests__/module.test.ts";
    const outcome = await applyPlan(
      await readProjectFacts(projectDir),
      planOf({
        creates: [
          { path: WIRING_TEST, content: "export {};\n" },
          { path: other, content: "export {};\n" },
        ],
        wiringTest: WIRING_TEST,
      }),
      { dryRun: false },
    );

    expect(outcome.problems).toEqual([
      `Refusing to write a test file: ${other} (tests are written by the test-writer)`,
    ]);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("does not replace a marked file that exists", async () => {
    const projectDir = await makeWorkflowProject({
      files: { [WIRING_TEST]: "export const mine = 1;\n" },
    });
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      await readProjectFacts(projectDir),
      planOf({
        creates: [{ path: WIRING_TEST, content: "export {};\n" }],
        wiringTest: WIRING_TEST,
      }),
      { dryRun: false },
    );

    expect(outcome.problems).toEqual([`File exists: ${WIRING_TEST}`]);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("does not edit a test file, also a marked one", async () => {
    const projectDir = await makeWorkflowProject();
    await writeProjectFile(projectDir, WIRING_TEST, "export const mine = 1;\n");
    const before = await snapshotDir(projectDir, []);
    const outcome = await applyPlan(
      await readProjectFacts(projectDir),
      planOf({
        edits: [
          {
            path: WIRING_TEST,
            previous: "export const mine = 1;\n",
            next: "export {};\n",
          },
        ],
        wiringTest: WIRING_TEST,
      }),
      { dryRun: false },
    );

    expect(outcome.problems).toEqual([REFUSED_WIRING_TEST]);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });
});

describe("gato new with a kind that plans a test file without the mark", () => {
  const KIND_NAMES: ScaffoldKindName[] = [
    "feature",
    "model",
    "query",
    "command",
    "page",
    "mcp-tool",
    "workflow",
  ];

  it.each(
    KIND_NAMES.flatMap((name) => [
      [name, WIRING_TEST],
      [name, "src/features/invoices/__tests__/module.test.ts"],
    ]),
  )("%s cannot write %s", async (name, path) => {
    const projectDir = await makeWorkflowProject();
    const before = await snapshotDir(projectDir, []);
    const runGenerate = vi.fn(async () => {});
    const kind: ScaffoldKind = {
      name: name as ScaffoldKindName,
      usage: name,
      positionals: [],
      options: {},
      plan: async () =>
        planOf({
          creates: [
            { path: "src/features/invoices/a.ts", content: "export {};\n" },
            { path, content: "export {};\n" },
          ],
          generate: true,
        }),
    };

    expect(
      await runNew({ argv: [name], projectDir, kinds: [kind], runGenerate }),
    ).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: `Nothing was written:\n- Refusing to write a test file: ${path} (tests are written by the test-writer)\n`,
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });
});
