export type LineRange = { start: number; end: number };

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
const NEW_PATH = /^\+\+\+ b\/(.+)$/;

export function parseDiffRanges(diff: string): Map<string, LineRange[]> {
  const ranges = new Map<string, LineRange[]>();
  let current: LineRange[] | undefined;
  for (const line of diff.split("\n")) {
    const path = NEW_PATH.exec(line)?.[1];
    if (path !== undefined) {
      current = [];
      ranges.set(path, current);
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

export function mutateSpecs(
  files: string[],
  ranges: Map<string, LineRange[]>,
  options: { allLines: boolean },
): string[] {
  return files.flatMap((file) => {
    const fileRanges = ranges.get(file);
    if (options.allLines || fileRanges === undefined) {
      return [file];
    }
    return fileRanges.map((range) => `${file}:${range.start}-${range.end}`);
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
