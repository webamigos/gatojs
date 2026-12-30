import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadConfigFromFile } from "vite";
import { afterEach, describe, expect, it } from "vitest";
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

describe("parseDiffRanges with a package path prefix", () => {
  it("keys the ranges of a repository-root path by its package-relative path", () => {
    const diff = diffOf(
      "packages/gato-cli/src/manifest/schema.ts",
      "@@ -3,2 +3,2 @@",
      "-x",
      "-y",
      "+a",
      "+b",
    );
    expect(parseDiffRanges(diff, "packages/gato-cli/")).toEqual(
      new Map([["src/manifest/schema.ts", [{ start: 3, end: 4 }]]]),
    );
  });

  it("keeps a pure deletion under the package-relative path with no ranges", () => {
    const diff = diffOf(
      "packages/gato-cli/src/a.ts",
      "@@ -5,2 +4,0 @@",
      "-a",
      "-b",
    );
    const ranges = parseDiffRanges(diff, "packages/gato-cli/");
    expect(ranges.has("packages/gato-cli/src/a.ts")).toBe(false);
    expect(ranges.get("src/a.ts") ?? []).toEqual([]);
  });

  it("strips the prefix from a renamed file's new path", () => {
    const diff = [
      "diff --git a/packages/p/src/old.ts b/packages/p/src/new.ts",
      "similarity index 80%",
      "rename from packages/p/src/old.ts",
      "rename to packages/p/src/new.ts",
      "index 1111111..2222222 100644",
      "--- a/packages/p/src/old.ts",
      "+++ b/packages/p/src/new.ts",
      "@@ -3 +3,2 @@",
      "-x",
      "+a",
      "+b",
    ].join("\n");
    expect(parseDiffRanges(diff, "packages/p/")).toEqual(
      new Map([["src/new.ts", [{ start: 3, end: 4 }]]]),
    );
  });

  it("drops files outside the package, including a sibling sharing the name start", () => {
    const diff = [
      diffOf("packages/p/src/a.ts", "@@ -1 +1 @@", "-x", "+y"),
      diffOf("packages/p-other/src/a.ts", "@@ -2 +2 @@", "-x", "+y"),
      diffOf("src/a.ts", "@@ -7 +7 @@", "-x", "+y"),
    ].join("\n");
    expect(parseDiffRanges(diff, "packages/p/")).toEqual(
      new Map([["src/a.ts", [{ start: 1, end: 1 }]]]),
    );
  });

  it("leaves paths untouched with an empty prefix", () => {
    const diff = diffOf("src/a.ts", "@@ -1 +1,2 @@", "-x", "+y", "+z");
    expect(parseDiffRanges(diff, "")).toEqual(
      new Map([["src/a.ts", [{ start: 1, end: 2 }]]]),
    );
  });

  const segment = fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/);

  test.prop([
    fc.array(segment, { minLength: 1, maxLength: 3 }),
    fc.array(segment, { minLength: 1, maxLength: 3 }),
    fc.integer({ min: 1, max: 500 }),
    fc.integer({ min: 1, max: 50 }),
  ])(
    "maps prefix + file to file with the hunk's range",
    (prefixParts, fileParts, start, count) => {
      const prefix = `${prefixParts.join("/")}/`;
      const file = `${fileParts.join("/")}.ts`;
      const diff = diffOf(
        `${prefix}${file}`,
        `@@ -${start},0 +${start},${count} @@`,
        "+a",
      );
      expect(parseDiffRanges(diff, prefix)).toEqual(
        new Map([[file, [{ start, end: start + count - 1 }]]]),
      );
    },
  );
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

  const localeRanges = new Map([
    ["src/app/[locale]/page.tsx", [{ start: 2, end: 3 }]],
  ]);

  it("escapes glob brackets in a ranged spec as character classes", () => {
    expect(
      mutateSpecs(["src/app/[locale]/page.tsx"], localeRanges, {
        allLines: false,
      }),
    ).toEqual(["src/app/[[]locale[]]/page.tsx:2-3"]);
  });

  it("escapes glob brackets in a whole-file spec with allLines", () => {
    expect(
      mutateSpecs(["src/app/[locale]/page.tsx"], localeRanges, {
        allLines: true,
      }),
    ).toEqual(["src/app/[[]locale[]]/page.tsx"]);
  });

  it("escapes glob brackets in a whole-file spec for a file without a diff", () => {
    expect(
      mutateSpecs(["src/app/[locale]/layout.tsx"], localeRanges, {
        allLines: false,
      }),
    ).toEqual(["src/app/[[]locale[]]/layout.tsx"]);
  });

  it("escapes a catch-all segment, a star, a question mark and braces", () => {
    expect(
      mutateSpecs(
        ["src/app/[...slug]/page.tsx", "src/a*b?.ts", "src/{x}.ts"],
        new Map(),
        { allLines: false },
      ),
    ).toEqual([
      "src/app/[[]...slug[]]/page.tsx",
      "src/a[*]b[?].ts",
      "src/[{]x[}].ts",
    ]);
  });

  const strykerRequire = createRequire(
    join(
      import.meta.dirname,
      "../../../node_modules/@stryker-mutator/core/package.json",
    ),
  );
  const strykerMinimatch = strykerRequire("minimatch") as {
    Minimatch: new (pattern: string) => { hasMagic(): boolean };
    minimatch: (
      file: string,
      pattern: string,
      options: { dot: boolean },
    ) => boolean;
  };
  const STRYKER_MUTATION_RANGE = /(.*?):((\d+)(?::(\d+))?-(\d+)(?::(\d+))?)$/;
  const strykerPath = (file: string) => resolve(file).replaceAll("\\", "/");
  const strykerSeesGlob = (spec: string) =>
    new strykerMinimatch.Minimatch(spec).hasMagic();
  const strykerMatches = (pattern: string, file: string) =>
    strykerMinimatch.minimatch(strykerPath(file), strykerPath(pattern), {
      dot: false,
    });

  const globbySegment = fc.string({
    unit: fc.constantFrom(..."az09-_[]*?{}()+@"),
    minLength: 1,
    maxLength: 8,
  });
  const plainSegment = fc.stringMatching(/^[a-z][a-z0-9_-]{0,8}$/);

  test.prop([
    fc.array(globbySegment, { minLength: 1, maxLength: 3 }),
    fc.integer({ min: 1, max: 500 }),
    fc.integer({ min: 0, max: 50 }),
  ])(
    "a ranged spec passes Stryker's range validation and matches only the original file",
    (segments, start, length) => {
      const file = `${segments.join("/")}.ts`;
      const [spec] = mutateSpecs(
        [file],
        new Map([[file, [{ start, end: start + length }]]]),
        { allLines: false },
      );
      const match = STRYKER_MUTATION_RANGE.exec(spec);
      expect(match?.[2]).toBe(`${start}-${start + length}`);
      expect(strykerSeesGlob(spec)).toBe(false);
      expect(strykerMatches(match?.[1] ?? "", file)).toBe(true);
    },
  );

  test.prop([fc.array(globbySegment, { minLength: 1, maxLength: 3 })])(
    "a whole-file spec is a literal pattern that matches only the original file",
    (segments) => {
      const file = `${segments.join("/")}.ts`;
      const [spec] = mutateSpecs([file], new Map(), { allLines: true });
      expect(strykerSeesGlob(spec)).toBe(false);
      expect(strykerMatches(spec, file)).toBe(true);
    },
  );

  test.prop([
    fc.array(plainSegment, { minLength: 1, maxLength: 3 }),
    fc.integer({ min: 1, max: 500 }),
  ])("leaves a path without glob characters unchanged", (segments, line) => {
    const file = `${segments.join("/")}.ts`;
    expect(
      mutateSpecs([file], new Map([[file, [{ start: line, end: line }]]]), {
        allLines: false,
      }),
    ).toEqual([`${file}:${line}-${line}`]);
    expect(mutateSpecs([file], new Map(), { allLines: false })).toEqual([file]);
  });

  describe.each([
    "src/{a,b}.ts",
    "src/{a..b}.ts",
    "src/{ab,cd}.ts",
    "src/{,b}.ts",
    "src/{a,}.ts",
    "src/{a}{b,c}.ts",
    "src/{x}a,b}.ts",
  ])("for the unescapable brace path %s", (file) => {
    const message = `cannot mutate ${file}: braces with "," or ".." cannot be escaped for Stryker`;

    it("throws a clear error for a ranged spec", () => {
      expect(() =>
        mutateSpecs([file], new Map([[file, [{ start: 2, end: 3 }]]]), {
          allLines: false,
        }),
      ).toThrow(new Error(message));
    });

    it("throws a clear error for an all-lines spec", () => {
      expect(() => mutateSpecs([file], new Map(), { allLines: true })).toThrow(
        new Error(message),
      );
    });
  });

  it.each([
    ["src/{x}.ts", "src/[{]x[}].ts"],
    ["src/a,b.ts", "src/a,b.ts"],
    ["src/a..b.ts", "src/a..b.ts"],
    ["src/a,b}.ts", "src/a,b[}].ts"],
    ["src/{a,b.ts", "src/[{]a,b.ts"],
    ["src/{a.b}.ts", "src/[{]a.b[}].ts"],
  ])("escapes %s without throwing as %s", (file, expected) => {
    expect(
      mutateSpecs([file], new Map([[file, [{ start: 2, end: 3 }]]]), {
        allLines: false,
      }),
    ).toEqual([`${expected}:2-3`]);
    expect(mutateSpecs([file], new Map(), { allLines: true })).toEqual([
      expected,
    ]);
  });

  const segmentWithSeparators = fc.string({
    unit: fc.constantFrom(..."ab,.{}[]"),
    minLength: 1,
    maxLength: 8,
  });

  test.prop([fc.array(segmentWithSeparators, { minLength: 1, maxLength: 3 })])(
    "either refuses the path with the brace error or gives Stryker a literal pattern for it",
    (segments) => {
      const file = `${segments.join("/")}.ts`;
      let spec: string | undefined;
      try {
        [spec] = mutateSpecs([file], new Map(), { allLines: true });
      } catch (error) {
        expect(error).toEqual(
          new Error(
            `cannot mutate ${file}: braces with "," or ".." cannot be escaped for Stryker`,
          ),
        );
        return;
      }
      expect(strykerSeesGlob(`${spec}:2-3`)).toBe(false);
      expect(strykerMatches(spec, file)).toBe(true);
    },
  );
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
      htmlReporter: { fileName: "reports/mutation-task/mutation.html" },
    });
  });

  it("writes the HTML report of a group into the folder of that group", () => {
    expect(
      taskStrykerConfig(base, {
        ...options,
        reportDir: "reports/mutation-task/2",
      }).htmlReporter,
    ).toEqual({ fileName: "reports/mutation-task/2/mutation.html" });
  });

  it("does not keep the HTML report path of the base config", () => {
    expect(
      taskStrykerConfig(
        {
          ...base,
          htmlReporter: { fileName: "reports/mutation/mutation.html" },
        },
        { ...options, reportDir: "reports/mutation-task/2" },
      ).htmlReporter,
    ).toEqual({ fileName: "reports/mutation-task/2/mutation.html" });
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

describe.each([
  ["a project without a package type", '{ "name": "tmp" }'],
  ["an ES module project", '{ "name": "tmp", "type": "module" }'],
])("the related Vitest config loaded by Vite in %s", (_name, packageJson) => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  async function load(baseSource: string, testFiles: string[] = ["b.test.ts"]) {
    const directory = mkdtempSync(join(tmpdir(), "related-config-"));
    directories.push(directory);
    const configFile = join(directory, "vitest.related.config.ts");
    writeFileSync(join(directory, "package.json"), packageJson);
    writeFileSync(join(directory, "base.config.ts"), baseSource);
    writeFileSync(
      configFile,
      relatedVitestConfigSource("./base.config", testFiles),
    );
    const loaded = await loadConfigFromFile(
      { command: "serve", mode: "test" },
      configFile,
      directory,
      "silent",
    );
    return loaded?.config as Record<string, unknown> | undefined;
  }

  it.each([
    ["an object", "export default CONFIG;"],
    ["a promise", "export default Promise.resolve(CONFIG);"],
    ["a function", "export default () => CONFIG;"],
    ["an async function", "export default async () => CONFIG;"],
  ])("keeps the options of a base that exports %s", async (_kind, source) => {
    const config =
      '({ resolve: { alias: { "@": "/src" } }, test: { setupFiles: ["a.ts"], include: ["x"] } })';
    expect(await load(source.replace("CONFIG", config))).toEqual({
      resolve: { alias: { "@": "/src" } },
      test: { setupFiles: ["a.ts"], include: ["b.test.ts"] },
    });
  });

  it.each([
    ["a function", "export default (env) => ({ test: { received: env } });"],
    [
      "an async function",
      "export default async (env) => ({ test: { received: env } });",
    ],
  ])(
    "calls %s with the config environment of Vitest",
    async (_kind, source) => {
      expect(await load(source)).toEqual({
        test: {
          received: { command: "serve", mode: "test" },
          include: ["b.test.ts"],
        },
      });
    },
  );

  it.each([
    ["an object", "export default CONFIG;"],
    ["an async function", "export default async () => CONFIG;"],
  ])(
    "gives each project of %s only its own tests and drops the others",
    async (_kind, source) => {
      const config =
        '({ test: { projects: [{ test: { name: "app", include: ["src/**/*.test.ts"] } }, { test: { name: "node", include: ["scripts/**/*.test.ts"], setupFiles: ["a.ts"] } }] } })';
      expect(
        await load(source.replace("CONFIG", config), ["scripts/a.test.ts"]),
      ).toEqual({
        test: {
          projects: [
            {
              test: {
                name: "node",
                include: ["scripts/a.test.ts"],
                setupFiles: ["a.ts"],
              },
            },
          ],
        },
      });
    },
  );

  it("keeps the own keys of a project", async () => {
    expect(
      await load(
        'export default { test: { projects: [{ resolve: { alias: { "@": "/src" } }, test: { include: ["x"] } }] } };',
        ["x"],
      ),
    ).toEqual({
      test: {
        projects: [
          { resolve: { alias: { "@": "/src" } }, test: { include: ["x"] } },
        ],
      },
    });
  });

  it.each([
    ["a number", "export default 42;"],
    ["a string", 'export default "x";'],
    ["null", "export default null;"],
  ])(
    "names the config file when the base exports %s",
    async (_kind, source) => {
      await expect(load(source)).rejects.toThrow("./base.config");
    },
  );
});
