import { compareNames } from "./compare.js";
import type { EnclosingRepository, GitRunner } from "./enclosing-repository.js";

export type IgnoredFiles = { count: number; path: string; rule: string };

const PATHS_PER_CALL = 1000;
const NOTHING_IGNORED = 1;
const MATCH = /^(.*?):(\d+):(.*)\t(.+)$/;

function hiddenFile(
  line: string,
  prefix: string,
): Omit<IgnoredFiles, "count"> | null {
  const match = MATCH.exec(line);
  if (match === null) {
    return null;
  }
  const [, source, lineNumber, pattern, path] = match as unknown as string[];
  if (pattern.startsWith("!") || source.startsWith(`${prefix}/`)) {
    return null;
  }
  return { path, rule: `${source}:${lineNumber}: ${pattern}` };
}

export async function ignoredByRepository(input: {
  repository: EnclosingRepository;
  files: string[];
  runGit: GitRunner;
}): Promise<IgnoredFiles | null> {
  const { root, prefix } = input.repository;
  const paths = input.files
    .map((file) => `${prefix}/${file}`)
    .sort(compareNames);
  const hidden: Omit<IgnoredFiles, "count">[] = [];
  for (let start = 0; start < paths.length; start += PATHS_PER_CALL) {
    const { code, stdout } = await input.runGit(
      [
        "-c",
        "core.quotePath=false",
        "check-ignore",
        "-v",
        "--",
        ...paths.slice(start, start + PATHS_PER_CALL),
      ],
      root,
    );
    if (code > NOTHING_IGNORED) {
      return null;
    }
    hidden.push(
      ...stdout.split("\n").flatMap((line) => hiddenFile(line, prefix) ?? []),
    );
  }
  const [first] = hidden;
  return first === undefined ? null : { count: hidden.length, ...first };
}
