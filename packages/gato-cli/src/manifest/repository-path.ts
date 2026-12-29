import { repositoryLocation, type GitRunner } from "../process/git.js";

export type RepositoryPathCheck =
  | { kind: "match"; repositoryPath: string; root: string }
  | { kind: "mismatch"; message: string }
  | { kind: "no-repository"; message: string };

export function upToRepositoryRoot(repositoryPath: string): string {
  return repositoryPath
    .split("/")
    .map(() => "..")
    .join("/");
}

const RUN_SUBFOLDER = "Run npx gato subfolder.";

function actualPlace(prefix: string): string {
  return prefix === ""
    ? "at the root of its git repository"
    : `at "${prefix}" in its git repository`;
}

export async function checkRepositoryPath(input: {
  projectDir: string;
  repositoryPath: string;
  runGit: GitRunner;
}): Promise<RepositoryPathCheck> {
  const { projectDir, repositoryPath } = input;
  const location = await repositoryLocation(projectDir, input.runGit);
  if (location === null) {
    return {
      kind: "no-repository",
      message: `repositoryPath is "${repositoryPath}", but ${projectDir} is not in a git repository; root workflows are not written.`,
    };
  }
  if (location.prefix !== repositoryPath) {
    return {
      kind: "mismatch",
      message: `repositoryPath is "${repositoryPath}", but the project is ${actualPlace(location.prefix)}. ${RUN_SUBFOLDER}`,
    };
  }
  return { kind: "match", repositoryPath, root: location.root };
}
