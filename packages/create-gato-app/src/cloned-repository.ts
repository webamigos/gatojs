import { existsSync, lstatSync, readdirSync } from "node:fs";
import { chmod, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compareNames } from "./compare.js";
import { realPathOf, type GitRunner } from "./enclosing-repository.js";

type ReplacedFile = { name: string; content: Buffer; mode: number };

export type ClonedRepository = { files: string[]; replaced: ReplacedFile[] };

const GIT = ".git";
const REPLACED_FILES = ["README.md", ".gitignore"];
const GITHUB_FILES = [...REPLACED_FILES, "LICENSE"];
const NAMED_FILES = 3;
const STATUS_PREFIX_LENGTH = "XY ".length;
const PERMISSION_BITS = 0o777;

export function hasGitEntry(dir: string): boolean {
  // WHY: existsSync follows a symlink, so a .git link to a missing path would pass as no repository.
  return lstatSync(join(dir, GIT), { throwIfNoEntry: false }) !== undefined;
}

function notEmptyMessage(dir: string, names: string[]): string {
  const more = names.length - NAMED_FILES;
  const named = names.slice(0, NAMED_FILES).join(", ");
  const list = more > 0 ? `${named} and ${more} more` : named;
  return `Directory ${dir} exists and is not empty (${list}); choose another name or empty it.`;
}

export function unexpectedFilesProblem(dir: string): string | null {
  if (!existsSync(dir)) {
    return null;
  }
  const entries = readdirSync(dir, { withFileTypes: true });
  const isRepository = entries.some((entry) => entry.name === GIT);
  const unexpected = entries
    .filter(
      (entry) =>
        !isRepository ||
        (entry.name !== GIT &&
          !(entry.isFile() && GITHUB_FILES.includes(entry.name))),
    )
    .map((entry) => entry.name)
    .sort(compareNames);
  return unexpected.length > 0 ? notEmptyMessage(dir, unexpected) : null;
}

async function uncommittedNames(
  dir: string,
  runGit: GitRunner,
): Promise<string[]> {
  const topLevel = await runGit(["rev-parse", "--show-toplevel"], dir);
  const root = topLevel.stdout.replace(/\r?\n$/, "");
  const isOwnRoot =
    topLevel.code === 0 && (await realPathOf(root)) === (await realPathOf(dir));
  const status = isOwnRoot
    ? await runGit(
        [
          "--no-optional-locks",
          "status",
          "--porcelain",
          "-z",
          "--ignored",
          "--untracked-files=normal",
          "--no-renames",
        ],
        dir,
      )
    : null;
  if (status === null || status.code !== 0) {
    throw new Error(
      `Git cannot read ${join(dir, GIT)} (git status there says why); repair it or choose another name.`,
    );
  }
  const names = status.stdout
    .split("\0")
    .filter(Boolean)
    .map((line) => line.slice(STATUS_PREFIX_LENGTH).split("/")[0] as string);
  return [...new Set(names)].sort(compareNames);
}

async function readReplacedFile(
  dir: string,
  name: string,
): Promise<ReplacedFile> {
  const path = join(dir, name);
  return {
    name,
    content: await readFile(path),
    mode: (await stat(path)).mode & PERMISSION_BITS,
  };
}

export async function clonedRepositoryIn(
  dir: string,
  runGit: GitRunner,
): Promise<ClonedRepository | null> {
  const problem = unexpectedFilesProblem(dir);
  if (problem !== null) {
    throw new Error(problem);
  }
  if (!hasGitEntry(dir)) {
    return null;
  }
  const uncommitted = await uncommittedNames(dir, runGit);
  if (uncommitted.length > 0) {
    throw new Error(notEmptyMessage(dir, uncommitted));
  }
  const present = await readdir(dir);
  const replaced = REPLACED_FILES.filter((name) => present.includes(name));
  return {
    files: present,
    replaced: await Promise.all(
      replaced.map((name) => readReplacedFile(dir, name)),
    ),
  };
}

export async function restoreDirectory(
  dir: string,
  clone: ClonedRepository | null,
  remove: (path: string) => Promise<void>,
): Promise<void> {
  for (const { name, content, mode } of clone?.replaced ?? []) {
    await writeFile(join(dir, name), content);
    await chmod(join(dir, name), mode);
  }
  const kept = [GIT, ...(clone?.files ?? [])];
  for (const name of await readdir(dir)) {
    if (!kept.includes(name)) {
      await remove(join(dir, name));
    }
  }
}

export function replacedFilesNote(clone: ClonedRepository): string | null {
  if (clone.replaced.length === 0) {
    return null;
  }
  const names = clone.replaced.map(({ name }) => name).join(", ");
  return `Replaced with the files of the project: ${names}. The old versions stay in the git history.`;
}
