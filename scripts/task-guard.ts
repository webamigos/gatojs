import { spawnSync } from "node:child_process";
import { classifyChangedFiles } from "./lib/task-guard";

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

function git(args: string[]): string[] {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) {
    fail(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout.split("\0").filter((entry) => entry !== "");
}

function readBase(argv: string[]): string {
  const index = argv.indexOf("--base");
  const base = index === -1 ? undefined : argv[index + 1];
  if (!base) {
    fail("--base <commit> is required");
  }
  return base;
}

const base = readBase(process.argv.slice(2));

if (
  spawnSync("git", ["rev-parse", "--verify", `${base}^{commit}`]).status !== 0
) {
  fail(`Unknown commit: ${base}`);
}

const changed = [
  ...new Set([
    ...git([
      "diff",
      "--relative",
      "--name-only",
      "-z",
      "--no-renames",
      `${base}...HEAD`,
    ]),
    ...git(["diff", "--relative", "--name-only", "-z", "--no-renames", base]),
    ...git([
      "diff",
      "--relative",
      "--cached",
      "--name-only",
      "-z",
      "--no-renames",
      base,
    ]),
    ...git(["ls-files", "-z", "--others", "--exclude-standard"]),
  ]),
];
const { tests, lockAdjacent } = classifyChangedFiles(changed);

for (const file of tests) {
  process.stdout.write(`Test file changed since ${base}: ${file}\n`);
}
if (lockAdjacent.length > 0) {
  process.stdout.write(`needs a justification: ${lockAdjacent.join(", ")}\n`);
}
if (tests.length > 0) {
  process.exit(1);
}
if (lockAdjacent.length === 0) {
  process.stdout.write(`No test files changed since ${base}\n`);
}
