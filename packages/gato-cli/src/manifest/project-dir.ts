import { existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { GATO_STATE_PATH, LEGACY_STATE_PATH } from "./state.js";

function isProjectDir(dir: string): boolean {
  return [GATO_STATE_PATH, LEGACY_STATE_PATH].some((path) =>
    existsSync(join(dir, path)),
  );
}

export function findProjectDir(startDir: string): string {
  let dir = startDir;
  while (!isProjectDir(dir)) {
    const parent = dirname(dir);
    if (parent === dir) {
      return startDir;
    }
    dir = parent;
  }
  return dir;
}

export function fileFromUserDir(input: {
  projectDir: string;
  userDir: string;
  file: string;
}): string {
  const fromUser = resolve(input.userDir, input.file);
  return existsSync(fromUser)
    ? relative(input.projectDir, fromUser).split(sep).join("/")
    : input.file;
}
