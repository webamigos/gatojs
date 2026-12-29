import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

export type GitRunner = (
  args: string[],
  cwd: string,
) => Promise<{ code: number; stdout: string }>;

export type EnclosingRepository = {
  root: string;
  prefix: string;
  name: string;
};

const NOT_IGNORED = 1;

export async function realPathOf(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    const parent = dirname(path);
    return parent === path
      ? path
      : join(await realPathOf(parent), basename(path));
  }
}

function nearestWithGit(dir: string): string | null {
  if (existsSync(join(dir, ".git"))) {
    return dir;
  }
  const parent = dirname(dir);
  return parent === dir ? null : nearestWithGit(parent);
}

export function pathFrom(root: string, target: string): string {
  return relative(root, target).split(sep).join("/");
}

function withoutLineEnd(stdout: string): string {
  return stdout.replace(/\r?\n$/, "");
}

async function repositoryName(
  root: string,
  cwd: string,
  runGit: GitRunner,
): Promise<string> {
  const { stdout } = await runGit(["rev-parse", "--git-common-dir"], cwd);
  const commonDir = resolve(cwd, withoutLineEnd(stdout));
  return basename(basename(commonDir) === ".git" ? dirname(commonDir) : root);
}

export async function enclosingRepository(input: {
  projectDir: string;
  homeDir: string;
  runGit: GitRunner;
}): Promise<EnclosingRepository | null> {
  const { runGit } = input;
  const target = await realPathOf(input.projectDir);
  const cwd = nearestWithGit(dirname(target));
  if (cwd === null) {
    return null;
  }
  const topLevel = await runGit(["rev-parse", "--show-toplevel"], cwd);
  const root = withoutLineEnd(topLevel.stdout);
  if (topLevel.code !== 0 || root === "") {
    return null;
  }
  const realRoot = await realPathOf(root);
  if (realRoot === (await realPathOf(input.homeDir))) {
    return null;
  }
  // WHY: without the slash a rule such as "frontend/" does not match a folder that does not exist yet.
  const ignored = await runGit(["check-ignore", "-q", `${target}/`], cwd);
  if (ignored.code !== NOT_IGNORED) {
    return null;
  }
  return {
    root,
    prefix: pathFrom(realRoot, target),
    name: await repositoryName(root, cwd, runGit),
  };
}
