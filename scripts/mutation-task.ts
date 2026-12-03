/* eslint-disable no-console -- a command-line script: the console is its output */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import {
  mutateSpecs,
  parseDiffRanges,
  splitIntoGroups,
  taskStrykerConfig,
} from "./lib/mutation-task";

const USAGE =
  "Usage: npm run test:mutation:task -- <file>[,<file>…] [--all-lines] [--split <n>]";
const REPORT_DIR = "reports/mutation-task";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArguments(argv: string[]) {
  const files: string[] = [];
  const options = {
    allLines: false,
    dryPrint: false,
    config: "stryker.config.json",
    base: undefined as string | undefined,
    checkers: [] as string[],
    concurrency: Math.max(1, Math.floor(availableParallelism() / 2)),
    split: undefined as number | undefined,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = () => argv[++index] ?? fail(`${argument} needs a value`);
    if (argument === "--all-lines") {
      options.allLines = true;
    } else if (argument === "--dry-print") {
      options.dryPrint = true;
    } else if (argument === "--config") {
      options.config = next();
    } else if (argument === "--base") {
      options.base = next();
    } else if (argument === "--checkers") {
      options.checkers = next().split(",").filter(Boolean);
    } else if (argument === "--concurrency") {
      options.concurrency = Number(next());
    } else if (argument === "--split") {
      options.split = Number(next());
    } else {
      files.push(...argument.split(",").filter(Boolean));
    }
  }
  return { files, options };
}

function git(args: string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) {
    fail(result.stderr || `git ${args.join(" ")} failed`);
  }
  return result.stdout;
}

function findViteConfig(): string | undefined {
  return ["vitest.config.ts", "vitest.config.mts", "vitest.config.js"].find(
    (name) => existsSync(name),
  );
}

async function relatedTestFiles(files: string[]): Promise<string[]> {
  const { createVitest } = await import("vitest/node");
  const vitest = await createVitest("test", {
    watch: false,
    run: true,
    root: process.cwd(),
    related: files.map((file) => path.resolve(file)),
  });
  try {
    const specifications = await vitest.getRelevantTestSpecifications();
    return [
      ...new Set(
        specifications.map((specification) =>
          path.relative(process.cwd(), specification.moduleId),
        ),
      ),
    ].sort();
  } finally {
    await vitest.close();
  }
}

function writeRelatedVitestConfig(testFiles: string[], reportDir: string) {
  const viteConfig = findViteConfig();
  const importPath = viteConfig
    ? path
        .relative(reportDir, viteConfig)
        .replace(/\.(ts|mts|js)$/, "")
        .replaceAll(path.sep, "/")
    : undefined;
  const lines = [
    importPath ? `import base from "${importPath}";` : "const base = {};",
    'import { matchesGlob } from "node:path";',
    "type Project = { test?: { include?: string[] } & Record<string, unknown> };",
    "const resolved = base as {",
    "  test?: Record<string, unknown> & { projects?: Project[] };",
    "};",
    `const include = ${JSON.stringify(testFiles)};`,
    'const defaultInclude = ["**/*.{test,spec}.?(c|m)[jt]s?(x)"];',
    "const projects = resolved.test?.projects",
    "  ?.map((project) => {",
    "    const patterns = project.test?.include ?? defaultInclude;",
    "    return {",
    "      ...project,",
    "      test: {",
    "        ...project.test,",
    "        include: include.filter((file) =>",
    "          patterns.some((pattern) => matchesGlob(file, pattern)),",
    "        ),",
    "      },",
    "    };",
    "  })",
    "  .filter((project) => project.test.include.length > 0);",
    "export default {",
    "  ...resolved,",
    "  test: {",
    "    ...resolved.test,",
    "    include,",
    "    ...(projects ? { projects } : {}),",
    "  },",
    "};",
    "",
  ];
  writeFileSync(
    path.join(reportDir, "vitest.related.config.ts"),
    lines.join("\n"),
  );
}

function runStryker(configPath: string): number {
  const result = spawnSync("npx", ["stryker", "run", configPath], {
    stdio: "inherit",
  });
  return result.status ?? 1;
}

async function main() {
  const { files, options } = parseArguments(process.argv.slice(2));
  if (files.length === 0) {
    fail(USAGE);
  }
  const split = options.split;
  const groups = split === undefined ? [files] : splitIntoGroups(files, split);
  const baseConfig = JSON.parse(readFileSync(options.config, "utf8"));
  const base =
    options.base ?? git(["merge-base", "HEAD", "origin/main"]).trim();
  const ranges = parseDiffRanges(git(["diff", "-U0", base, "--", ...files]));

  let exitCode = 0;
  const reports: string[] = [];
  for (const [index, group] of groups.entries()) {
    const reportDir =
      split === undefined ? REPORT_DIR : `${REPORT_DIR}/${index}`;
    const mutate = mutateSpecs(group, ranges, { allLines: options.allLines });
    if (mutate.length === 0) {
      for (const file of group) {
        console.log(`${file}: no added or changed lines; nothing to mutate`);
      }
      continue;
    }
    const testFiles = await relatedTestFiles(group);
    mkdirSync(reportDir, { recursive: true });
    writeRelatedVitestConfig(testFiles, reportDir);
    const config = taskStrykerConfig(baseConfig, {
      mutate,
      testFiles,
      checkers: options.checkers,
      concurrency: options.concurrency,
      reportDir,
    });
    const configPath = path.join(reportDir, "stryker.config.json");
    writeFileSync(configPath, JSON.stringify(config, null, 2));
    if (options.dryPrint) {
      console.log(JSON.stringify(config, null, 2));
      continue;
    }
    reports.push(`${reportDir}/mutation.json`);
    exitCode = runStryker(configPath) || exitCode;
  }
  if (split !== undefined && reports.length > 0) {
    console.log(`Next: npm run test:mutation:gate -- ${reports.join(" ")}`);
  }
  process.exit(exitCode);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
