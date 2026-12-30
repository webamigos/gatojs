import { globToRegExp } from "../source/files.js";

const WORKSPACE_OPTION = /(?:^|\s)(?:--workspace|-w)[=\s]+["']?([^\s"';&|]+)/g;

export function repositoryOnlyWorkspaces(
  globs: string[],
): (directory: string) => boolean {
  const patterns = globs.map(globToRegExp);
  return (directory) =>
    patterns.some((pattern) => pattern.test(`${directory}/package.json`));
}

export function workspacesOfCommand(command: string): string[] {
  return [...command.matchAll(WORKSPACE_OPTION)].map(([, workspace]) =>
    (workspace as string).replace(/^\.\//, "").replace(/\/+$/, ""),
  );
}
