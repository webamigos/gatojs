import { existsSync } from "node:fs";
import * as nodeFs from "node:fs/promises";
import { dirname, join } from "node:path";
import { targetProblems } from "./paths.js";
import type { PlannedEdit, ProjectFacts, ScaffoldPlan } from "./types.js";

export type ScaffoldFs = Pick<
  typeof nodeFs,
  "readFile" | "writeFile" | "mkdir" | "rm"
>;

export type ApplyOutcome = { problems: string[]; writeFailed?: true };

const NODE_FS: ScaffoldFs = nodeFs;

async function editProblem(
  facts: ProjectFacts,
  edit: PlannedEdit,
  fs: ScaffoldFs,
): Promise<string | null> {
  let current: string;
  try {
    current = await fs.readFile(join(facts.projectDir, edit.path), "utf8");
  } catch {
    return `File to update is missing: ${edit.path}`;
  }
  return current === edit.previous
    ? null
    : `File changed since the plan was made: ${edit.path}`;
}

async function validatePlan(
  facts: ProjectFacts,
  plan: ScaffoldPlan,
  fs: ScaffoldFs,
): Promise<string[]> {
  const problems: string[] = [];
  for (const edit of plan.edits) {
    const pathProblems = await targetProblems(facts, edit.path);
    const problem =
      pathProblems.length > 0 ? null : await editProblem(facts, edit, fs);
    problems.push(...pathProblems, ...(problem === null ? [] : [problem]));
  }
  for (const create of plan.creates) {
    problems.push(
      ...(await targetProblems(facts, create.path, {
        wiringTest: plan.wiringTest,
      })),
    );
    if (existsSync(join(facts.projectDir, create.path))) {
      problems.push(`File exists: ${create.path}`);
    }
  }
  return problems;
}

function outermostMissingDirectory(
  projectDir: string,
  path: string,
): string | null {
  let missing: string | null = null;
  let current = dirname(path);
  while (!existsSync(join(projectDir, current))) {
    missing = current;
    current = dirname(current);
  }
  return missing;
}

type Written = {
  edits: PlannedEdit[];
  files: string[];
  directories: string[];
};

async function rollback(
  facts: ProjectFacts,
  written: Written,
  fs: ScaffoldFs,
): Promise<string[]> {
  const failed: string[] = [];
  const attempt = async (path: string, step: () => Promise<unknown>) => {
    try {
      await step();
    } catch {
      failed.push(path);
    }
  };
  for (const file of written.files.filter((path) =>
    existsSync(join(facts.projectDir, path)),
  )) {
    await attempt(file, () => fs.rm(join(facts.projectDir, file)));
  }
  for (const directory of written.directories) {
    await attempt(directory, () =>
      fs.rm(join(facts.projectDir, directory), { recursive: true }),
    );
  }
  for (const edit of written.edits) {
    await attempt(edit.path, () =>
      fs.writeFile(join(facts.projectDir, edit.path), edit.previous),
    );
  }
  return failed;
}

function writeFailure(path: string, error: unknown, failed: string[]): string {
  const reason = error instanceof Error ? error.message : String(error);
  const outcome =
    failed.length === 0
      ? "the run was rolled back"
      : `Rollback failed; restore these paths by hand: ${failed.join(", ")}`;
  return `Could not write ${path}: ${reason}; ${outcome}`;
}

type WriteStep = { path: string; run: () => Promise<void> };

function writeSteps(
  facts: ProjectFacts,
  plan: ScaffoldPlan,
  fs: ScaffoldFs,
  written: Written,
): WriteStep[] {
  const editSteps = plan.edits.map((edit) => ({
    path: edit.path,
    run: async () => {
      written.edits.push(edit);
      await fs.writeFile(join(facts.projectDir, edit.path), edit.next);
    },
  }));
  const createSteps = plan.creates.map((create) => ({
    path: create.path,
    run: async () => {
      const directory = outermostMissingDirectory(
        facts.projectDir,
        create.path,
      );
      if (directory !== null) {
        written.directories.push(directory);
      }
      await fs.mkdir(join(facts.projectDir, dirname(create.path)), {
        recursive: true,
      });
      written.files.push(create.path);
      try {
        await fs.writeFile(
          join(facts.projectDir, create.path),
          create.content,
          {
            flag: "wx",
          },
        );
      } catch (error) {
        if ((error as { code?: unknown }).code === "EEXIST") {
          written.files.pop();
        }
        throw error;
      }
    },
  }));
  return [...editSteps, ...createSteps];
}

async function writePlan(
  facts: ProjectFacts,
  plan: ScaffoldPlan,
  fs: ScaffoldFs,
): Promise<ApplyOutcome> {
  const written: Written = { edits: [], files: [], directories: [] };
  for (const step of writeSteps(facts, plan, fs, written)) {
    try {
      await step.run();
    } catch (error) {
      const failed = await rollback(facts, written, fs);
      return {
        problems: [writeFailure(step.path, error, failed)],
        writeFailed: true,
      };
    }
  }
  return { problems: [] };
}

export async function applyPlan(
  facts: ProjectFacts,
  plan: ScaffoldPlan,
  options: { dryRun: boolean; fs?: ScaffoldFs },
): Promise<ApplyOutcome> {
  const fs = options.fs ?? NODE_FS;
  const problems = await validatePlan(facts, plan, fs);
  if (problems.length > 0 || options.dryRun) {
    return { problems };
  }
  return writePlan(facts, plan, fs);
}
