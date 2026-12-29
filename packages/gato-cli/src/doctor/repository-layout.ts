import { planRootWorkflows } from "../generate/root-workflows.js";
import { checkRepositoryPath } from "../manifest/repository-path.js";
import { readState } from "../manifest/state.js";
import { repositoryLocation, type GitRunner } from "../process/git.js";
import { gitHooksLines, gitHooksState } from "../process/git-hooks.js";

type LayoutReport = { lines: string[]; exitCode: 0 | 1 };

async function subfolderWithoutPath(
  projectDir: string,
  runGit: GitRunner,
): Promise<LayoutReport> {
  const location = await repositoryLocation(projectDir, runGit);
  if (location === null || location.prefix === "") {
    return { lines: [], exitCode: 0 };
  }
  const { prefix } = location;
  return {
    lines: [
      `The project is in ${prefix}/ of its git repository; GitHub runs no workflow from ${prefix}/.github. Run npx gato subfolder.`,
    ],
    exitCode: 0,
  };
}

export async function repositoryLayoutReport(input: {
  projectDir: string;
  runGit: GitRunner;
}): Promise<LayoutReport> {
  const { projectDir, runGit } = input;
  const { repositoryPath } = await readState(projectDir);
  if (repositoryPath === undefined) {
    return subfolderWithoutPath(projectDir, runGit);
  }
  const check = await checkRepositoryPath({
    projectDir,
    repositoryPath,
    runGit,
  });
  if (check.kind === "mismatch") {
    return { lines: [check.message], exitCode: 1 };
  }
  if (check.kind === "no-repository") {
    return { lines: [check.message], exitCode: 0 };
  }
  const plan = await planRootWorkflows({ projectDir, repositoryPath });
  const outOfDate = [
    ...plan.written.map(({ path }) => path),
    ...plan.removed.map(({ path }) => path),
  ].map(
    (path) => `Root workflow ${path} is out of date; run npx gato generate`,
  );
  const skipped = plan.skipped.map(
    (path) =>
      `Root workflow ${path} is not written by GatoJS; npx gato generate leaves it alone`,
  );
  const hooks = gitHooksLines(
    await gitHooksState({ root: check.root, repositoryPath, runGit }),
    repositoryPath,
  );
  return {
    lines: [...outOfDate, ...skipped, ...hooks],
    exitCode: outOfDate.length > 0 ? 1 : 0,
  };
}
