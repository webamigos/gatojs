import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export function huskyInvocation(prefix, toplevel) {
  if (prefix === "") {
    return { cwd: ".", args: [] };
  }
  return { cwd: toplevel, args: [`${prefix}.husky`] };
}

export function ownGitHooks(names) {
  return names.some((name) => !name.endsWith(".sample"));
}

function gitRevParse(flag) {
  const result = spawnSync("git", ["rev-parse", flag], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    return null;
  }
  return result.stdout.replace(/\r?\n$/, "");
}

function configuredHooksPath(...scope) {
  const result = spawnSync("git", ["config", ...scope, "core.hooksPath"], {
    encoding: "utf8",
  });
  if (result.error || result.status !== 0) {
    return null;
  }
  return result.stdout.replace(/\r?\n$/, "");
}

function filesIn(folder) {
  try {
    return readdirSync(folder);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

function folderOfOwnHooks() {
  const commonDir = gitRevParse("--git-common-dir");
  if (commonDir === null) {
    return null;
  }
  const folder = path.resolve(commonDir, "hooks");
  return ownGitHooks(filesIn(folder)) ? folder : null;
}

function huskyBin() {
  const require = createRequire(path.join(process.cwd(), "package.json"));
  try {
    return path.join(path.dirname(require.resolve("husky")), "bin.js");
  } catch (error) {
    if (error?.code === "MODULE_NOT_FOUND") {
      return null;
    }
    throw error;
  }
}

function main() {
  const toplevel = gitRevParse("--show-toplevel");
  const prefix = gitRevParse("--show-prefix");
  if (toplevel === null || prefix === null) {
    process.stdout.write("No git repository: git hooks are not installed.\n");
    return 0;
  }
  const hooksPath = configuredHooksPath("--local");
  if (hooksPath !== null && hooksPath !== `${prefix}.husky/_`) {
    process.stdout.write(
      `core.hooksPath is already set to ${JSON.stringify(hooksPath)}; git hooks are not installed. Unset it (git config --unset core.hooksPath) to let GatoJS install them.\n`,
    );
    return 0;
  }
  const outsideHooksPath =
    prefix !== "" && hooksPath === null ? configuredHooksPath() : null;
  if (outsideHooksPath !== null) {
    process.stdout.write(
      `core.hooksPath is set to ${JSON.stringify(outsideHooksPath)} outside this repository; git hooks of GatoJS are not installed.\n`,
    );
    return 0;
  }
  const ownHooks =
    prefix !== "" && hooksPath === null ? folderOfOwnHooks() : null;
  if (ownHooks !== null) {
    process.stdout.write(
      `The repository has its own git hooks in ${ownHooks}; git hooks of GatoJS are not installed. Remove them and run npm run prepare to install the GatoJS hooks.\n`,
    );
    return 0;
  }
  const bin = huskyBin();
  if (bin === null) {
    process.stdout.write(
      "husky is not installed: git hooks are not installed.\n",
    );
    return 0;
  }
  const { cwd, args } = huskyInvocation(prefix, toplevel);
  const result = spawnSync(process.execPath, [bin, ...args], {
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
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = main();
}
