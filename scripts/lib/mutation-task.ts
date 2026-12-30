import { basename, matchesGlob } from "node:path";

export type LineRange = { start: number; end: number };

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
const NEW_PATH = /^\+\+\+ b\/(.+)$/;

export function parseDiffRanges(
  diff: string,
  pathPrefix = "",
): Map<string, LineRange[]> {
  const ranges = new Map<string, LineRange[]>();
  let current: LineRange[] | undefined;
  for (const line of diff.split("\n")) {
    const path = NEW_PATH.exec(line)?.[1];
    if (path !== undefined) {
      if (path.startsWith(pathPrefix)) {
        current = [];
        ranges.set(path.slice(pathPrefix.length), current);
      } else {
        current = undefined;
      }
      continue;
    }
    const hunk = HUNK_HEADER.exec(line);
    if (hunk === null || current === undefined) {
      continue;
    }
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (count > 0) {
      current.push({ start, end: start + count - 1 });
    }
  }
  return ranges;
}

const GLOB_CHARACTERS = /[?*()[\]{}]/g;
const UNESCAPABLE_BRACES = /\{[^]*(?:,|\.\.)[^]*\}/;

function escapeGlobPath(file: string): string {
  if (UNESCAPABLE_BRACES.test(file)) {
    throw new Error(
      `cannot mutate ${file}: braces with "," or ".." cannot be escaped for Stryker`,
    );
  }
  return file.replace(GLOB_CHARACTERS, "[$&]");
}

export function mutateSpecs(
  files: string[],
  ranges: Map<string, LineRange[]>,
  options: { allLines: boolean },
): string[] {
  return files.flatMap((file) => {
    const fileRanges = ranges.get(file);
    const pattern = escapeGlobPath(file);
    if (options.allLines || fileRanges === undefined) {
      return [pattern];
    }
    return fileRanges.map((range) => `${pattern}:${range.start}-${range.end}`);
  });
}

type StrykerConfig = Record<string, unknown>;

export function taskStrykerConfig(
  base: StrykerConfig,
  options: {
    mutate: string[];
    testFiles: string[];
    checkers: string[];
    concurrency: number;
    reportDir: string;
  },
): StrykerConfig {
  const relatedConfigPath = `${options.reportDir}/vitest.related.config.ts`;
  const baseVitest = (base.vitest ?? {}) as Record<string, unknown>;
  return {
    ...base,
    incremental: false,
    force: true,
    dryRunTimeoutMinutes: 30,
    checkers: options.checkers,
    mutate: options.mutate,
    concurrency: options.concurrency,
    ignorePatterns: [
      ...((base.ignorePatterns ?? []) as string[]),
      `!/${relatedConfigPath}`,
    ],
    vitest: {
      ...baseVitest,
      configFile: relatedConfigPath,
      related: false,
    },
    jsonReporter: { fileName: `${options.reportDir}/mutation.json` },
    htmlReporter: { fileName: `${options.reportDir}/mutation.html` },
  };
}

export function splitIntoGroups(files: string[], size: number): string[][] {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error("--split needs a positive number");
  }
  const groups: string[][] = [];
  for (let index = 0; index < files.length; index += size) {
    groups.push(files.slice(index, index + size));
  }
  return groups;
}

export function relatedVitestConfigSource(
  importPath: string | undefined,
  testFiles: string[],
): string {
  return [
    importPath ? `import base from "${importPath}";` : "const base = {};",
    'import { matchesGlob } from "node:path";',
    "type Project = { test?: { include?: string[] } & Record<string, unknown> };",
    "type Config = {",
    "  test?: Record<string, unknown> & { projects?: Project[] };",
    "};",
    "async function resolveBase(configEnv: unknown): Promise<Config> {",
    "  const exported: unknown = base;",
    '  const config: unknown = await (typeof exported === "function"',
    "    ? exported(configEnv)",
    "    : exported);",
    '  if (typeof config !== "object" || config === null) {',
    `    throw new Error(${JSON.stringify(`${importPath} must export a Vitest config: an object, a promise of one or a function that returns one`)});`,
    "  }",
    "  return config;",
    "}",
    `const include = ${JSON.stringify(testFiles)};`,
    'const defaultInclude = ["**/*.{test,spec}.?(c|m)[jt]s?(x)"];',
    "export default async (configEnv: unknown) => {",
    "  const resolved = await resolveBase(configEnv);",
    "  const projects = resolved.test?.projects",
    "    ?.map((project) => {",
    "      const patterns = project.test?.include ?? defaultInclude;",
    "      return {",
    "        ...project,",
    "        test: {",
    "          ...project.test,",
    "          include: include.filter((file) =>",
    "            patterns.some((pattern) => matchesGlob(file, pattern)),",
    "          ),",
    "        },",
    "      };",
    "    })",
    "    .filter(",
    "      (project, index, all) =>",
    "        project.test.include.length > 0 ||",
    "        (index === 0 && all.every((other) => other.test.include.length === 0)),",
    "    );",
    "  return {",
    "    ...resolved,",
    "    test: {",
    "      ...resolved.test,",
    "      ...(projects ? { projects } : { include }),",
    "    },",
    "  };",
    "};",
    "",
  ].join("\n");
}

export function filterRelatedTests(
  testFiles: string[],
  mutatedFiles: string[],
  excludePatterns: string[],
): string[] {
  const ownerNames = mutatedFiles.map((file) =>
    basename(file).replace(/\.[cm]?[jt]sx?$/, ""),
  );
  return testFiles.filter((testFile) => {
    const testName = basename(testFile);
    const isOwner = ownerNames.some((name) => testName.startsWith(name));
    const isExcluded = excludePatterns.some((pattern) =>
      matchesGlob(testFile, pattern),
    );
    return isOwner || !isExcluded;
  });
}
