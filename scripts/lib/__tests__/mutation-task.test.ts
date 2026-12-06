import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  filterRelatedTests,
  mutateSpecs,
  parseDiffRanges,
  relatedVitestConfigSource,
  splitIntoGroups,
  taskStrykerConfig,
} from "../mutation-task";

function diffOf(path: string, ...hunks: string[]) {
  return [
    `diff --git a/${path} b/${path}`,
    "index 1111111..2222222 100644",
    `--- a/${path}`,
    `+++ b/${path}`,
    ...hunks,
  ].join("\n");
}

describe("parseDiffRanges", () => {
  it("turns added and changed hunks into inclusive line ranges", () => {
    const diff = diffOf(
      "src/a.ts",
      "@@ -10,0 +11,3 @@",
      "+a",
      "+b",
      "+c",
      "@@ -40 +43 @@",
      "-x",
      "+y",
    );
    expect(parseDiffRanges(diff)).toEqual(
      new Map([
        [
          "src/a.ts",
          [
            { start: 11, end: 13 },
            { start: 43, end: 43 },
          ],
        ],
      ]),
    );
  });

  it("gives a hunk of two added lines the range start..start+1", () => {
    const diff = diffOf("src/a.ts", "@@ -1 +7,2 @@", "-x", "+a", "+b");
    expect(parseDiffRanges(diff).get("src/a.ts")).toEqual([
      { start: 7, end: 8 },
    ]);
  });

  it("reads a multi-digit new start and count", () => {
    const diff = diffOf("src/a.ts", "@@ -120,3 +125,12 @@", "+a");
    expect(parseDiffRanges(diff).get("src/a.ts")).toEqual([
      { start: 125, end: 136 },
    ]);
  });

  it("produces a range for a hunk replacing one line with several", () => {
    const diff = diffOf("src/a.ts", "@@ -4,2 +4,3 @@", "+a");
    expect(parseDiffRanges(diff).get("src/a.ts")).toEqual([
      { start: 4, end: 6 },
    ]);
  });

  it("produces no range for a pure deletion", () => {
    const diff = diffOf("src/a.ts", "@@ -5,2 +4,0 @@", "-a", "-b");
    expect(parseDiffRanges(diff).get("src/a.ts") ?? []).toEqual([]);
  });

  it("keeps ranges of a renamed file under its new path", () => {
    const diff = [
      "diff --git a/src/old.ts b/src/new.ts",
      "similarity index 80%",
      "rename from src/old.ts",
      "rename to src/new.ts",
      "index 1111111..2222222 100644",
      "--- a/src/old.ts",
      "+++ b/src/new.ts",
      "@@ -3 +3,2 @@",
      "-x",
      "+a",
      "+b",
    ].join("\n");
    const ranges = parseDiffRanges(diff);
    expect(ranges.get("src/new.ts")).toEqual([{ start: 3, end: 4 }]);
    expect(ranges.has("src/old.ts")).toBe(false);
  });

  it("treats a file created from /dev/null as ranges under its path", () => {
    const diff = [
      "diff --git a/src/n.ts b/src/n.ts",
      "new file mode 100644",
      "index 0000000..2222222",
      "--- /dev/null",
      "+++ b/src/n.ts",
      "@@ -0,0 +1,4 @@",
      "+a",
      "+b",
      "+c",
      "+d",
    ].join("\n");
    expect(parseDiffRanges(diff).get("src/n.ts")).toEqual([
      { start: 1, end: 4 },
    ]);
  });

  it("collects ranges of several files separately", () => {
    const diff = `${diffOf("src/a.ts", "@@ -1 +1 @@", "-x", "+y")}\n${diffOf("src/b.ts", "@@ -9,0 +10,2 @@", "+p", "+q")}`;
    const ranges = parseDiffRanges(diff);
    expect(ranges.get("src/a.ts")).toEqual([{ start: 1, end: 1 }]);
    expect(ranges.get("src/b.ts")).toEqual([{ start: 10, end: 11 }]);
  });

  it("returns an empty map for an empty diff", () => {
    expect(parseDiffRanges("")).toEqual(new Map());
  });
});

describe("mutateSpecs", () => {
  const ranges = new Map([
    [
      "src/a.ts",
      [
        { start: 11, end: 13 },
        { start: 43, end: 43 },
      ],
    ],
    ["src/gone.ts", []],
  ]);

  it("emits one file:start-end spec per changed range", () => {
    expect(mutateSpecs(["src/a.ts"], ranges, { allLines: false })).toEqual([
      "src/a.ts:11-13",
      "src/a.ts:43-43",
    ]);
  });

  it("mutates a file without a diff as a whole file", () => {
    expect(mutateSpecs(["src/b.ts"], ranges, { allLines: false })).toEqual([
      "src/b.ts",
    ]);
  });

  it("mutates whole files when allLines is set", () => {
    expect(mutateSpecs(["src/a.ts"], ranges, { allLines: true })).toEqual([
      "src/a.ts",
    ]);
  });

  it("mutates nothing for a file with only deletions", () => {
    expect(mutateSpecs(["src/gone.ts"], ranges, { allLines: false })).toEqual(
      [],
    );
  });

  it("keeps the order of the requested files", () => {
    expect(
      mutateSpecs(["src/b.ts", "src/a.ts"], ranges, { allLines: false }),
    ).toEqual(["src/b.ts", "src/a.ts:11-13", "src/a.ts:43-43"]);
  });
});

describe("taskStrykerConfig", () => {
  const base = {
    testRunner: "vitest",
    vitest: { pool: "forks" },
    checkers: ["typescript"],
    incremental: true,
    incrementalFile: "reports/stryker-incremental.json",
    mutate: ["src/**/*.ts"],
    ignorePatterns: ["volumes", "reports"],
    timeoutMS: 15000,
    reporters: ["html", "json"],
  };
  const options = {
    mutate: ["src/a.ts:11-13"],
    testFiles: ["src/__tests__/a.test.ts"],
    checkers: [] as string[],
    concurrency: 2,
    reportDir: "reports/mutation-task",
  };

  it("builds the scoped config with incremental off and no checkers", () => {
    expect(taskStrykerConfig(base, options)).toMatchObject({
      testRunner: "vitest",
      incremental: false,
      force: true,
      dryRunTimeoutMinutes: 30,
      checkers: [],
      mutate: ["src/a.ts:11-13"],
      concurrency: 2,
      ignorePatterns: [
        "volumes",
        "reports",
        "!/reports/mutation-task/vitest.related.config.ts",
      ],
      timeoutMS: 15000,
      vitest: {
        pool: "forks",
        configFile: "reports/mutation-task/vitest.related.config.ts",
        related: false,
      },
      jsonReporter: { fileName: "reports/mutation-task/mutation.json" },
    });
  });

  it("keeps the typescript checker only when asked for", () => {
    expect(
      taskStrykerConfig(base, { ...options, checkers: ["typescript"] })
        .checkers,
    ).toEqual(["typescript"]);
  });

  it("re-includes the generated vitest config after the ignored patterns", () => {
    const { ignorePatterns } = taskStrykerConfig(base, options) as {
      ignorePatterns: string[];
    };
    expect(ignorePatterns).toEqual([
      "volumes",
      "reports",
      "!/reports/mutation-task/vitest.related.config.ts",
    ]);
  });

  it("does not mutate the base config object", () => {
    const snapshot = JSON.stringify(base);
    taskStrykerConfig(base, options);
    expect(JSON.stringify(base)).toBe(snapshot);
  });
});

describe("splitIntoGroups", () => {
  it("keeps the remainder as the last group", () => {
    expect(splitIntoGroups(["a", "b", "c", "d", "e"], 2)).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e"],
    ]);
  });

  it("returns one group when size exceeds the length", () => {
    expect(splitIntoGroups(["a", "b"], 5)).toEqual([["a", "b"]]);
  });

  it("returns no groups for no files", () => {
    expect(splitIntoGroups([], 3)).toEqual([]);
  });

  it.each([0, -1])("rejects size %s", (size) => {
    expect(() => splitIntoGroups(["a"], size)).toThrow(
      "--split needs a positive number",
    );
  });

  test.prop([
    fc.array(fc.string(), { maxLength: 40 }),
    fc.integer({ min: 1, max: 10 }),
  ])(
    "concatenated groups equal the input and none exceeds size",
    (files, size) => {
      const groups = splitIntoGroups(files, size);
      expect(groups.flat()).toEqual(files);
      expect(
        groups.every((group) => group.length >= 1 && group.length <= size),
      ).toBe(true);
    },
  );
});

describe("filterRelatedTests", () => {
  const related = [
    "src/commands/__tests__/remove.test.ts",
    "src/commands/__tests__/update.test.ts",
    "src/generate/__tests__/generate.test.ts",
  ];

  it("drops excluded tests", () => {
    expect(
      filterRelatedTests(
        related,
        ["src/generate/index.ts"],
        ["src/commands/__tests__/*.ts"],
      ),
    ).toEqual(["src/generate/__tests__/generate.test.ts"]);
  });

  it("keeps an excluded test named after a mutated file", () => {
    expect(
      filterRelatedTests(
        related,
        ["src/commands/remove.ts"],
        ["src/commands/__tests__/*.ts"],
      ),
    ).toEqual([
      "src/commands/__tests__/remove.test.ts",
      "src/generate/__tests__/generate.test.ts",
    ]);
  });

  it("keeps everything without exclude patterns", () => {
    expect(filterRelatedTests(related, ["src/a.ts"], [])).toEqual(related);
  });
});

describe("relatedVitestConfigSource", () => {
  it("keeps one project with an empty include when no test is selected", () => {
    const source = relatedVitestConfigSource("./base", []);
    expect(source).toContain("index === 0 && all.every");
    expect(source).toContain("const include = [];");
  });

  it("sets the top-level include only when the base has no projects", () => {
    const source = relatedVitestConfigSource(undefined, ["a.test.ts"]);
    expect(source).toContain('const include = ["a.test.ts"];');
    expect(source).toContain("projects ? { projects } : { include }");
  });
});
