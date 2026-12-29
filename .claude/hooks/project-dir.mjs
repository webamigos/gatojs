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

export function projectDirOf(path) {
  const realPath = realPathOf(path);
  const gitRoot = gitRootOf(realPath);
  let projectDir = null;
  for (let dir = realPath; ; dir = dirname(dir)) {
    if (existsSync(join(dir, STATE_FILE))) {
      projectDir = dir;
    }
    if (dir === gitRoot || dir === dirname(dir)) {
      return projectDir;
    }
  }
}

export function phaseDirOf(path) {
  return projectDirOf(path) ?? gitRootOf(path);
}

export function projectRelativePath(path, fallbackDir) {
  const location = join(realPathOf(dirname(path)), basename(path));
  const root = phaseDirOf(dirname(path)) ?? realPathOf(fallbackDir);
  const relativePath = relative(root, location);
  if (
    relativePath === ".." ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    return basename(location);
  }
  return relativePath.replaceAll("\\", "/");
}
