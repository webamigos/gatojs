import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function huskyInvocation(prefix, toplevel) {
  if (prefix === "") {
    return { cwd: ".", args: [] };
  }
  return { cwd: toplevel, args: [`${prefix}.husky`] };
}

function gitRevParse(flag) {
  const result = spawnSync("git", ["rev-parse", flag], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    return null;
  }
  return result.stdout.replace(/\r?\n$/, "");
}

function huskyBin() {
  const require = createRequire(path.join(process.cwd(), "package.json"));
  return path.join(path.dirname(require.resolve("husky")), "bin.js");
}

function main() {
  const toplevel = gitRevParse("--show-toplevel");
  const prefix = gitRevParse("--show-prefix");
  if (toplevel === null || prefix === null) {
    process.stdout.write("No git repository: git hooks are not installed.\n");
    return 0;
  }
  const { cwd, args } = huskyInvocation(prefix, toplevel);
  const result = spawnSync(process.execPath, [huskyBin(), ...args], {
    cwd,
    stdio: "inherit",
  });
  if (result.error) {
    throw result.error;
  }
  return result.status ?? 1;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
