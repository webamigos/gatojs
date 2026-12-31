import type { GitRunner } from "./git.js";

export type GitHooksState =
  | { kind: "installed" }
  | { kind: "unset" }
  | { kind: "other"; hooksPath: string }
  | { kind: "outside"; hooksPath: string };

async function configuredHooksPath(
  root: string,
  runGit: GitRunner,
  scope: string[],
): Promise<string> {
  const { exitCode, stdout } = await runGit(
    ["config", ...scope, "core.hooksPath"],
    root,
  );
  return exitCode === 0 ? stdout.trim() : "";
}

async function stateWithoutLocalPath(
  root: string,
  runGit: GitRunner,
): Promise<GitHooksState> {
  const hooksPath = await configuredHooksPath(root, runGit, []);
  return hooksPath === "" ? { kind: "unset" } : { kind: "outside", hooksPath };
}

export async function gitHooksState(input: {
  root: string;
  repositoryPath: string;
  runGit: GitRunner;
}): Promise<GitHooksState> {
  const hooksPath = await configuredHooksPath(input.root, input.runGit, [
    "--local",
  ]);
  if (hooksPath === "") {
    return stateWithoutLocalPath(input.root, input.runGit);
  }
  if (hooksPath === `${input.repositoryPath}/.husky/_`) {
    return { kind: "installed" };
  }
  return { kind: "other", hooksPath };
}

export function gitHooksLines(
  state: GitHooksState,
  repositoryPath: string,
): string[] {
  if (state.kind === "unset") {
    return [
      `Git hooks are not installed in the repository: run npm run prepare in ${repositoryPath}/.`,
    ];
  }
  if (state.kind === "other") {
    return [
      `Git hooks of ${repositoryPath}/ do not run: core.hooksPath of the repository is "${state.hooksPath}". One repository runs the git hooks of one project.`,
    ];
  }
  if (state.kind === "outside") {
    return [
      `Git hooks of ${repositoryPath}/ do not run: core.hooksPath is set to "${state.hooksPath}" outside this repository.`,
    ];
  }
  return [];
}
