import { REQUIRED_HOOKS } from "../doctor/agents.js";
import {
  applyRootWorkflowPlan,
  planRootWorkflows,
  removeCopiesInsideProject,
} from "../generate/root-workflows.js";
import { upToRepositoryRoot } from "../manifest/repository-path.js";
import { GATO_STATE_PATH, readState, writeState } from "../manifest/state.js";
import { repositoryLocation, type GitRunner } from "../process/git.js";

function command(text: string): { type: "command"; command: string } {
  return { type: "command", command: text };
}

export function rootSettingsBlock(repositoryPath: string): string {
  const projectDir = `$CLAUDE_PROJECT_DIR/${repositoryPath}`;
  return JSON.stringify(
    {
      hooks: {
        SessionStart: [
          {
            hooks: [
              command(
                `cd "${projectDir}" && node .gato/bin/gato.mjs skills link`,
              ),
            ],
          },
        ],
        PreToolUse: [
          {
            matcher: "Edit|Write",
            hooks: REQUIRED_HOOKS.map((hook) =>
              command(`node "${projectDir}/.claude/hooks/${hook}.mjs"`),
            ),
          },
        ],
      },
    },
    null,
    2,
  );
}

async function gitHooksInstalled(
  root: string,
  repositoryPath: string,
  runGit: GitRunner,
): Promise<boolean> {
  const { exitCode, stdout } = await runGit(
    ["config", "--local", "core.hooksPath"],
    root,
  );
  return exitCode === 0 && stdout.trim() === `${repositoryPath}/.husky/_`;
}

export async function subfolder(input: {
  projectDir: string;
  log: (line: string) => void;
  runGit: GitRunner;
}): Promise<number> {
  const { projectDir, log, runGit } = input;
  const state = await readState(projectDir);
  const location = await repositoryLocation(projectDir, runGit);
  if (location === null) {
    throw new Error(
      `No git repository around ${projectDir}. Run git init in the repository root first.`,
    );
  }
  const repositoryPath = location.prefix;
  if (repositoryPath === "") {
    const { repositoryPath: recorded, ...withoutPath } = state;
    if (recorded === undefined) {
      log("The project is at the root of its git repository; nothing to do.");
      return 0;
    }
    await writeState(projectDir, withoutPath);
    log(
      `Removed repositoryPath "${recorded}" from ${GATO_STATE_PATH}: the project is at the root of its git repository.`,
    );
    const removedInside = await removeCopiesInsideProject({
      projectDir,
      previousRepositoryPath: recorded,
    });
    removedInside.forEach((path) => log(`Removed ${path}`));
    return 0;
  }
  const plan = await planRootWorkflows({
    projectDir,
    repositoryPath,
    previousRepositoryPath: state.repositoryPath,
  });
  await writeState(projectDir, { ...state, repositoryPath });
  log(`Recorded repositoryPath "${repositoryPath}" in ${GATO_STATE_PATH}.`);
  const { written, removed, skipped } = await applyRootWorkflowPlan(plan);
  written.forEach((path) => log(`Wrote ${path}`));
  removed.forEach((path) => log(`Removed ${path}`));
  skipped.forEach((path) => log(`Skipped ${path}: not written by GatoJS`));
  log(
    `A session started in the repository root reads only ${upToRepositoryRoot(repositoryPath)}/.claude/settings.json. Add these hooks to it:`,
  );
  log(rootSettingsBlock(repositoryPath));
  if (!(await gitHooksInstalled(location.root, repositoryPath, runGit))) {
    log(
      `Git hooks are not installed in the repository: run npm run prepare in ${repositoryPath}/.`,
    );
  }
  return 0;
}
