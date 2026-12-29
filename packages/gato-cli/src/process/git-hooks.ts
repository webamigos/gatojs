import type { GitRunner } from "./git.js";

export type GitHooksState =
  | { kind: "installed" }
  | { kind: "unset" }
  | { kind: "other"; hooksPath: string };

export async function gitHooksState(input: {
  root: string;
  repositoryPath: string;
  runGit: GitRunner;
}): Promise<GitHooksState> {
  const { exitCode, stdout } = await input.runGit(
    ["config", "--local", "core.hooksPath"],
    input.root,
  );
  const hooksPath = exitCode === 0 ? stdout.trim() : "";
  if (hooksPath === "") {
    return { kind: "unset" };
  }
  if (hooksPath === `${input.repositoryPath}/.husky/_`) {
    return { kind: "installed" };
  }
  return { kind: "other", hooksPath };
}

export function gitHooksNotInstalledLine(repositoryPath: string): string {
  return `Git hooks are not installed in the repository: run npm run prepare in ${repositoryPath}/.`;
}

export function gitHooksLines(
  state: GitHooksState,
  repositoryPath: string,
): string[] {
  if (state.kind === "unset") {
    return [gitHooksNotInstalledLine(repositoryPath)];
  }
  if (state.kind === "other") {
    return [
      `Git hooks of ${repositoryPath}/ do not run: core.hooksPath of the repository is "${state.hooksPath}". One repository runs the git hooks of one project.`,
    ];
  }
  return [];
}
