/* eslint-disable no-console -- a command-line script: the console is its output */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import {
  filterRelatedTests,
  mutateSpecs,
  parseDiffRanges,
  relatedVitestConfigSource,
  splitIntoGroups,
  taskStrykerConfig,
} from "./lib/mutation-task";

const USAGE =
  "Usage: npm run test:mutation:task -- <file>[,<file>…] [--all-lines] [--split <n>] [--no-gate] [--exclude-tests <glob>[,<glob>…]]";
const MAIN_REF = "origin/main";
const NO_COMMON_COMMIT =
  "No common commit with origin/main. Run git fetch origin main, or pass --base <commit>.";
const REPORT_DIR = "reports/mutation-task";
const GATE_SCRIPT = path.resolve(import.meta.dirname, "mutation-gate.ts");

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArguments(argv: string[]) {
  const files: string[] = [];
  const options = {
    allLines: false,
    dryPrint: false,
    gate: true,
    config: "stryker.config.json",
    base: undefined as string | undefined,
    checkers: [] as string[],
    concurrency: Math.max(1, Math.floor(availableParallelism() / 2)),
    split: undefined as number | undefined,
    excludeTests: [] as string[],
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const next = () => argv[++index] ?? fail(`${argument} needs a value`);
    if (argument === "--all-lines") {
      options.allLines = true;
    } else if (argument === "--dry-print") {
      options.dryPrint = true;
    } else if (argument === "--no-gate") {
      options.gate = false;
    } else if (argument === "--config") {
      options.config = next();
    } else if (argument === "--base") {
      options.base = next();
    } else if (argument === "--checkers") {
      options.checkers = next().split(",").filter(Boolean);
    } else if (argument === "--concurrency") {
      options.concurrency = Number(next());
    } else if (argument === "--exclude-tests") {
      options.excludeTests = next().split(",").filter(Boolean);
    } else if (argument === "--split") {
      options.split = Number(next());
    } else {
      files.push(...argument.split(",").filter(Boolean));
    }
  }
  return { files, options };
}

function git(args: string[], messageWhenNotFound?: string): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status === 1 && messageWhenNotFound !== undefined) {
    fail(messageWhenNotFound);
  }
  if (result.status !== 0) {
    fail(result.stderr || `git ${args.join(" ")} failed`);
  }
  return result.stdout;
}

function commonCommitWithMain(): string {
  git(["rev-parse", "--verify", "--quiet", MAIN_REF], NO_COMMON_COMMIT);
  return git(["merge-base", "HEAD", MAIN_REF], NO_COMMON_COMMIT).trim();
}

function findViteConfig(): string | undefined {
  return ["vitest.config.ts", "vitest.config.mts", "vitest.config.js"].find(
    (name) => existsSync(name),
  );
}

function vitestConfigOf(strykerConfig: unknown): string | undefined {
  if (typeof strykerConfig !== "object" || strykerConfig === null) {
    return findViteConfig();
  }
  const vitest = (strykerConfig as { vitest?: unknown }).vitest;
  if (typeof vitest !== "object" || vitest === null) {
    return findViteConfig();
  }
  const configFile = (vitest as { configFile?: unknown }).configFile;
  return typeof configFile === "string" && configFile !== ""
    ? configFile
    : findViteConfig();
}

async function relatedTestFiles(
  files: string[],
  viteConfig: string | undefined,
): Promise<string[]> {
  const { createVitest } = await import("vitest/node");
  const vitest = await createVitest("test", {
    watch: false,
    run: true,
    root: process.cwd(),
    config: viteConfig,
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

function writeRelatedVitestConfig(
  testFiles: string[],
  reportDir: string,
  viteConfig: string | undefined,
) {
  const importPath = viteConfig
    ? path
        .relative(reportDir, viteConfig)
        .replace(/\.(ts|mts|js)$/, "")
        .replaceAll(path.sep, "/")
    : undefined;
  writeFileSync(
    path.join(reportDir, "vitest.related.config.ts"),
    relatedVitestConfigSource(importPath, testFiles),
  );
}

function runStryker(configPath: string): number {
  const result = spawnSync("npx", ["stryker", "run", configPath], {
    stdio: "inherit",
  });
  return result.status ?? 1;
}

function runGate(reports: string[]): number {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", GATE_SCRIPT, ...reports],
    { stdio: "inherit" },
  );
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
  const viteConfig = vitestConfigOf(baseConfig);
  const base = options.base ?? commonCommitWithMain();
  const pathPrefix = git(["rev-parse", "--show-prefix"]).trim();
  const ranges = parseDiffRanges(
    git(["diff", "-U0", base, "--", ...files]),
    pathPrefix,
  );

  if (!options.dryPrint) {
    rmSync(REPORT_DIR, { recursive: true, force: true });
  }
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
    const testFiles = filterRelatedTests(
      await relatedTestFiles(group, viteConfig),
      group,
      options.excludeTests,
    );
    mkdirSync(reportDir, { recursive: true });
    writeRelatedVitestConfig(testFiles, reportDir, viteConfig);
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
  if (options.gate && !options.dryPrint && reports.length > 0) {
    exitCode = runGate(reports) || exitCode;
  }
  process.exit(exitCode);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
