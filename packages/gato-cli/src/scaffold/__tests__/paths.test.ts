import { mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { isTestPath, targetProblems } from "../paths.js";
import { readProjectFacts } from "../project.js";
import type { ProjectFacts } from "../types.js";
import { makeFixtureProject } from "./fixture-project.js";

let facts: ProjectFacts;

beforeAll(async () => {
  facts = await readProjectFacts(await makeFixtureProject());
});

afterAll(async () => {
  await removeTempDirs();
});

const segment = fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/);

describe("isTestPath", () => {
  it.each([
    "src/features/notes/__tests__/a.ts",
    "src/x.test.ts",
    "src/x.spec.tsx",
    "e2e/notes.ts",
    "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
    "src/features/notes/components/list.test.tsx",
  ])("%s is a test path", (path) => {
    expect(isTestPath(path)).toBe(true);
  });

  it.each([
    "src/features/notes/testing.ts",
    "src/features/notes/tests.ts",
    "src/features/notes/latest.ts",
    "src/features/e2e-reports/module.ts",
    "src/features/notes/contest.tsx",
  ])("%s is not a test path", (path) => {
    expect(isTestPath(path)).toBe(false);
  });

  test.prop([
    fc.array(segment, { maxLength: 3 }),
    fc.array(segment, { maxLength: 3 }),
    segment,
  ])(
    "any path with a __tests__ folder is a test path",
    (before, after, name) => {
      expect(
        isTestPath([...before, "__tests__", ...after, `${name}.ts`].join("/")),
      ).toBe(true);
    },
  );

  test.prop([
    fc.array(segment, { minLength: 1, maxLength: 3 }),
    fc.constantFrom(".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx"),
  ])("any *.test.* or *.spec.* file is a test path", (segments, suffix) => {
    expect(isTestPath(`src/${segments.join("/")}${suffix}`)).toBe(true);
  });

  test.prop([fc.array(segment, { minLength: 1, maxLength: 3 })])(
    "any path under e2e/ is a test path",
    (segments) => {
      expect(isTestPath(`e2e/${segments.join("/")}.ts`)).toBe(true);
    },
  );
});

describe("targetProblems", () => {
  it("accepts a new file inside a project feature", async () => {
    expect(await targetProblems(facts, "src/features/notes/thing.ts")).toEqual(
      [],
    );
  });

  it("accepts a new file in a folder that does not exist yet", async () => {
    expect(
      await targetProblems(
        facts,
        "src/features/notes/services/queries/list-notes-query.ts",
      ),
    ).toEqual([]);
  });

  it("refuses a path that leaves the project with ..", async () => {
    expect(await targetProblems(facts, "../outside.ts")).toEqual([
      "Refusing to write outside the project: ../outside.ts",
    ]);
  });

  it("refuses a path that climbs out through a feature folder", async () => {
    expect(
      await targetProblems(facts, "src/features/../../../outside.ts"),
    ).toEqual([
      "Refusing to write outside the project: src/features/../../../outside.ts",
    ]);
  });

  it("refuses a GatoJS file and names its owner", async () => {
    expect(
      await targetProblems(facts, "src/features/dashboard/module.ts"),
    ).toEqual([
      "Refusing to write a GatoJS file: src/features/dashboard/module.ts (owned by core)",
    ]);
  });

  it("refuses a GatoJS file of another module", async () => {
    expect(
      await targetProblems(facts, "src/features/api-keys/module.ts"),
    ).toEqual([
      "Refusing to write a GatoJS file: src/features/api-keys/module.ts (owned by api-keys)",
    ]);
  });

  it.each([
    "src/modules.generated.ts",
    "src/modules.client.generated.ts",
    "src/modules.data.generated.ts",
    "src/server-registry.generated.ts",
    "src/i18n/locales.generated.ts",
  ])("refuses the generated file %s", async (path) => {
    expect(await targetProblems(facts, path)).toEqual([
      `Refusing to write a generated file: ${path} (run npx gato generate instead)`,
    ]);
  });

  it.each([
    "docker-compose.yml",
    ".env.example",
    "prisma/schema/organizations.prisma",
  ])("refuses the file with gato regions %s", async (path) => {
    expect(await targetProblems(facts, path)).toEqual([
      `Refusing to write a file with GatoJS regions: ${path} (run npx gato generate instead)`,
    ]);
  });

  it("refuses a test file", async () => {
    expect(
      await targetProblems(facts, "src/features/notes/__tests__/a.test.ts"),
    ).toEqual([
      "Refusing to write a test file: src/features/notes/__tests__/a.test.ts (tests are written by the test-writer)",
    ]);
  });

  it("refuses an e2e file", async () => {
    expect(await targetProblems(facts, "e2e/notes.spec.ts")).toEqual([
      "Refusing to write a test file: e2e/notes.spec.ts (tests are written by the test-writer)",
    ]);
  });

  test.prop([
    fc.array(
      segment.filter((name) => name !== "e2e"),
      { minLength: 1, maxLength: 4 },
    ),
    segment,
  ])(
    "any new file under a project feature folder is accepted",
    async (folders, name) => {
      const path = `src/features/notes/${folders.join("/")}/${name}.ts`;
      expect(await targetProblems(facts, path)).toEqual([]);
    },
  );

  test.prop([
    fc.array(segment, { maxLength: 4 }),
    fc.integer({ min: 1, max: 3 }),
    segment,
  ])(
    "climbing more .. segments than folders leaves the project and is refused",
    async (folders, extra, name) => {
      const climb = Array.from({ length: folders.length + extra }, () => "..");
      const path = [...folders, ...climb, `${name}.ts`].join("/");
      expect(await targetProblems(facts, path)).toEqual([
        `Refusing to write outside the project: ${path}`,
      ]);
    },
  );

  test.prop([fc.array(segment, { minLength: 1, maxLength: 4 })])(
    "an absolute path outside the project is refused",
    async (segments) => {
      const path = `/zz-gato-outside/${segments.join("/")}.ts`;
      const problems = await targetProblems(facts, path);
      expect(problems.length).toBeGreaterThan(0);
      expect(
        problems[0].startsWith("Refusing to write outside the project: "),
      ).toBe(true);
    },
  );
});

describe("targetProblems with symbolic links", () => {
  it("refuses a target whose folder is a link to a directory outside the project", async () => {
    const projectDir = await makeFixtureProject();
    const outside = await makeTempDir("gato-outside-");
    await mkdir(join(outside, "notes"), { recursive: true });
    await rm(join(projectDir, "src/features"), { recursive: true });
    await symlink(outside, join(projectDir, "src/features"), "dir");
    const linkedFacts = await readProjectFacts(projectDir);
    const outsideReal = await realpath(outside);
    expect(
      await targetProblems(linkedFacts, "src/features/notes/thing.ts"),
    ).toEqual([
      `Refusing to write outside the project: src/features/notes/thing.ts resolves to ${outsideReal}/notes/thing.ts`,
    ]);
  });

  it("refuses a target below a missing folder of a linked directory", async () => {
    const projectDir = await makeFixtureProject();
    const outside = await makeTempDir("gato-outside-");
    await rm(join(projectDir, "src/features/notes"), { recursive: true });
    await symlink(outside, join(projectDir, "src/features/notes"), "dir");
    const linkedFacts = await readProjectFacts(projectDir);
    const outsideReal = await realpath(outside);
    expect(
      await targetProblems(
        linkedFacts,
        "src/features/notes/services/queries/a.ts",
      ),
    ).toEqual([
      `Refusing to write outside the project: src/features/notes/services/queries/a.ts resolves to ${outsideReal}/services/queries/a.ts`,
    ]);
  });

  it("refuses a target that is itself a link to a file outside the project", async () => {
    const projectDir = await makeFixtureProject();
    const outside = await makeTempDir("gato-outside-");
    await writeFile(join(outside, "secret.ts"), "export const secret = 1;\n");
    await symlink(
      join(outside, "secret.ts"),
      join(projectDir, "src/features/notes/thing.ts"),
      "file",
    );
    const linkedFacts = await readProjectFacts(projectDir);
    const outsideReal = await realpath(outside);
    expect(
      await targetProblems(linkedFacts, "src/features/notes/thing.ts"),
    ).toEqual([
      `Refusing to write outside the project: src/features/notes/thing.ts resolves to ${outsideReal}/secret.ts`,
    ]);
  });

  it("accepts a target behind a link that stays inside the project", async () => {
    const projectDir = await makeFixtureProject();
    await mkdir(join(projectDir, "src/shared-notes"), { recursive: true });
    await symlink(
      join(projectDir, "src/shared-notes"),
      join(projectDir, "src/features/notes/shared"),
      "dir",
    );
    const linkedFacts = await readProjectFacts(projectDir);
    expect(
      await targetProblems(linkedFacts, "src/features/notes/shared/thing.ts"),
    ).toEqual([]);
  });
});

describe("targetProblems with a broken link", () => {
  it("refuses a target that is a link to a missing file outside the project", async () => {
    const projectDir = await makeFixtureProject();
    const outside = await makeTempDir("gato-outside-");
    await symlink(
      join(outside, "missing.ts"),
      join(projectDir, "src/features/notes/thing.ts"),
      "file",
    );
    const linkedFacts = await readProjectFacts(projectDir);
    expect(
      await targetProblems(linkedFacts, "src/features/notes/thing.ts"),
    ).toEqual([
      "Refusing to write through a broken symbolic link: src/features/notes/thing.ts",
    ]);
  });
});

describe("isTestPath with Windows separators", () => {
  it("treats a backslash __tests__ path as a test path", () => {
    expect(isTestPath("src\\features\\__tests__\\a.ts")).toBe(true);
  });
});
