// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

type Env = Record<string, unknown> | undefined;

interface WorkflowStep {
  name?: string;
  run?: string;
  env?: Env;
}

interface WorkflowJob {
  env?: Env;
  steps?: WorkflowStep[];
}

interface Workflow {
  env?: Env;
  jobs: Record<string, WorkflowJob>;
}

const RUNS_NODE_TOOLING = /(^|[\s;&|(])(npm|npx|node)\s/m;

function stepsRunningNodeTooling(file: string) {
  const workflow = parse(
    readFileSync(path.join(repoRoot, ".github/workflows", file), "utf8"),
  ) as Workflow;
  return Object.entries(workflow.jobs).flatMap(([jobId, job]) =>
    (job.steps ?? [])
      .filter((step) => RUNS_NODE_TOOLING.test(step.run ?? ""))
      .map((step) => ({
        step: `${file} ${jobId}: ${step.name ?? step.run}`,
        targetEnv: {
          ...workflow.env,
          ...job.env,
          ...step.env,
        }.TARGET_ENV,
      })),
  );
}

describe("gatojs.yml and TARGET_ENV", () => {
  it("every step of gatojs.yml that runs npm, npx or node sees TARGET_ENV=ci", () => {
    const steps = stepsRunningNodeTooling("gatojs.yml");

    expect(steps.length).toBeGreaterThan(0);
    expect(steps.filter(({ targetEnv }) => targetEnv !== "ci")).toEqual([]);
  });
});
