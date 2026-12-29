import { existsSync, realpathSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import process from "node:process";

const STATE_FILE = join(".gato", "state.json");

function findUp(path, matches) {
  let dir = path;
  while (!matches(dir)) {
    if (dir === dirname(dir)) {
      return null;
    }
    dir = dirname(dir);
  }
  return dir;
}

export function realPathOf(path, baseDir = process.cwd()) {
  const absolute = resolve(baseDir, path);
  const existing = findUp(absolute, existsSync);
  return join(realpathSync.native(existing), relative(existing, absolute));
}

export function gitRootOf(path) {
  return findUp(realPathOf(path), (dir) => existsSync(join(dir, ".git")));
}

function walkUp(start) {
  let projectDir = null;
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, STATE_FILE))) {
      projectDir = dir;
    }
    if (existsSync(join(dir, ".git"))) {
      return { projectDir, gitRoot: dir };
    }
    if (dir === dirname(dir)) {
      return { projectDir, gitRoot: null };
    }
  }
}

function rootIn(dir) {
  const { projectDir, gitRoot } = walkUp(dir);
  return projectDir ?? gitRoot;
}

export function projectDirOf(path) {
  return walkUp(realPathOf(path)).projectDir;
}

export function phaseDirOf(path) {
  return rootIn(realPathOf(path));
}

function insideForm(root, location) {
  const relativePath = relative(root, location);
  if (
    relativePath === "" ||
    relativePath === ".." ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    return null;
  }
  return relativePath.replaceAll("\\", "/");
}

function withRealFolders(path) {
  return join(realPathOf(dirname(path)), basename(path));
}

export function projectRelativePath(path, fallbackDir) {
  const location = withRealFolders(path);
  const root = phaseDirOf(dirname(path)) ?? realPathOf(fallbackDir);
  return insideForm(root, location) ?? basename(location);
}

function logicalRelativePath(path, fallbackDir) {
  const root = rootIn(dirname(path)) ?? fallbackDir;
  return insideForm(root, path) ?? basename(path);
}

export function projectRelativePaths(path, fallbackDir) {
  return [
    logicalRelativePath(path, fallbackDir),
    projectRelativePath(path, fallbackDir),
  ];
}

export function pathsInside(dir, path) {
  const forms = [dir, realPathOf(dir)].flatMap((root) =>
    [path, withRealFolders(path)].map((location) => insideForm(root, location)),
  );
  return [...new Set(forms.filter((form) => form !== null))];
}
