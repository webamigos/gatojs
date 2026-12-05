import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { isTestPath } from "../../../.claude/hooks/protect-tests.mjs";
import { classifyChangedFiles } from "../task-guard";

const pathSegment = fc.constantFrom(
  "src",
  "a",
  "__tests__",
  "e2e",
  "x.test.ts",
  "y.spec.tsx",
  "z.ts",
  "test",
  ".claude",
  "vitest.config.ts",
  "contest.ts",
  "stryker.config.json",
);

const likelyPath = fc
  .array(pathSegment, { minLength: 1, maxLength: 5 })
  .chain((segments) =>
    fc.constantFrom(segments.join("/"), segments.join("\\")),
  );

describe("classifyChangedFiles", () => {
  it("separates a test file from a production file", () => {
    expect(
      classifyChangedFiles(["src/a/__tests__/x.test.ts", "src/a/x.ts"]),
    ).toEqual({ tests: ["src/a/__tests__/x.test.ts"], lockAdjacent: [] });
  });

  it("treats a file under e2e/ as a test", () => {
    expect(classifyChangedFiles(["e2e/login.spec.ts"]).tests).toEqual([
      "e2e/login.spec.ts",
    ]);
  });

  it("treats a .spec. file outside e2e/ as a test", () => {
    expect(classifyChangedFiles(["src/a/x.spec.tsx"]).tests).toEqual([
      "src/a/x.spec.tsx",
    ]);
  });

  it("reports test helpers and test configuration as lock-adjacent, not as tests", () => {
    expect(
      classifyChangedFiles([
        "src/test/fake-prisma.ts",
        "vitest.config.ts",
        "mutation-gate.project.json",
        ".claude/settings.json",
      ]),
    ).toEqual({
      tests: [],
      lockAdjacent: [
        "src/test/fake-prisma.ts",
        "vitest.config.ts",
        "mutation-gate.project.json",
        ".claude/settings.json",
      ],
    });
  });

  it("reports playwright and stryker configuration as lock-adjacent", () => {
    expect(
      classifyChangedFiles([
        "playwright.config.ts",
        "stryker.config.json",
        "vitest.integration.config.ts",
        "mutation-gate.json",
      ]).lockAdjacent,
    ).toEqual([
      "playwright.config.ts",
      "stryker.config.json",
      "vitest.integration.config.ts",
      "mutation-gate.json",
    ]);
  });

  it("recognises a test path with Windows separators", () => {
    expect(
      classifyChangedFiles(["src\\a\\__tests__\\x.test.ts"]).tests,
    ).toEqual(["src\\a\\__tests__\\x.test.ts"]);
  });

  it("recognises lock-adjacent paths with Windows separators", () => {
    expect(
      classifyChangedFiles(["src\\test\\fake-prisma.ts"]).lockAdjacent,
    ).toEqual(["src\\test\\fake-prisma.ts"]);
  });

  it("returns empty lists for no changed files", () => {
    expect(classifyChangedFiles([])).toEqual({ tests: [], lockAdjacent: [] });
  });

  it("does not treat names that merely contain test as tests", () => {
    expect(classifyChangedFiles(["src/contest.ts", "src/latest.tsx"])).toEqual({
      tests: [],
      lockAdjacent: [],
    });
  });

  it("reports nested lock-adjacent files", () => {
    expect(
      classifyChangedFiles(["packages/app/vitest.config.ts"]).lockAdjacent,
    ).toEqual(["packages/app/vitest.config.ts"]);
    expect(
      classifyChangedFiles(["packages\\app\\stryker.config.json"]).lockAdjacent,
    ).toEqual(["packages\\app\\stryker.config.json"]);
  });

  it("reports vitest.integration.config.ts as lock-adjacent", () => {
    expect(
      classifyChangedFiles(["vitest.integration.config.ts"]).lockAdjacent,
    ).toEqual(["vitest.integration.config.ts"]);
  });

  it.each([
    "src/my-vitest.ts",
    "src/not-stryker.json",
    "src/x-playwright.config.ts",
    "vitest.config.tsx",
    "stryker.config.json.bak",
    "playwright.config.ts.orig",
  ])("does not treat %s as lock-adjacent", (file) => {
    expect(classifyChangedFiles([file]).lockAdjacent).toEqual([]);
  });

  it("does not treat a nested directory merely named like test as lock-adjacent", () => {
    expect(
      classifyChangedFiles(["src/features/test/a.ts"]).lockAdjacent,
    ).toEqual([]);
  });

  test.prop([fc.array(fc.oneof(fc.string(), likelyPath), { maxLength: 12 })])(
    "every classified test satisfies isTestPath and no path is in both lists",
    (paths) => {
      const { tests, lockAdjacent } = classifyChangedFiles(paths);
      expect(tests.every((path) => isTestPath(path))).toBe(true);
      expect(tests.filter((path) => lockAdjacent.includes(path))).toEqual([]);
    },
  );

  test.prop([fc.array(likelyPath, { maxLength: 12 })])(
    "every path matched by isTestPath is classified as a test",
    (paths) => {
      const { tests } = classifyChangedFiles(paths);
      expect(tests).toEqual(paths.filter((path) => isTestPath(path)));
    },
  );
});
