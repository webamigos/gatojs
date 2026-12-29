import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";

export type GitRunner = (
  args: string[],
  cwd: string,
) => Promise<{ code: number; stdout: string }>;

export type EnclosingRepository = { root: string; prefix: string };

const NOT_IGNORED = 1;

async function realPathOf(path: string): Promise<string> {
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
  const root = topLevel.stdout.replace(/\r?\n$/, "");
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
  return { root, prefix: relative(realRoot, target).split(sep).join("/") };
}
