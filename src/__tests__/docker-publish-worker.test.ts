// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const workflowPath = path.join(
  repoRoot,
  ".github/workflows/docker-publish.yml",
);

const WORKER_CONDITION = "hashFiles('docker/worker.Dockerfile') != ''";
const WORKER_IMAGE = "ghcr.io/${GITHUB_REPOSITORY,,}-worker";
const APP_IMAGE_STEP =
  'echo "IMAGE=ghcr.io/${GITHUB_REPOSITORY,,}" >> "$GITHUB_ENV"';

interface Step {
  name?: string;
  if?: string | boolean;
  run?: string;
  with?: Record<string, unknown>;
}

interface Job {
  if?: string | boolean;
  needs?: string | string[];
  steps?: Step[];
}

const stripExpression = (condition: unknown): string =>
  String(condition)
    .trim()
    .replace(/^\$\{\{\s*/, "")
    .replace(/\s*\}\}$/, "")
    .trim();

const hasWorkerCondition = (job: Job): boolean =>
  stripExpression(job.if) === WORKER_CONDITION ||
  (job.steps ?? []).some(
    (step) => stripExpression(step.if) === WORKER_CONDITION,
  );

const needsOf = (job: Job): string[] =>
  job.needs === undefined ? [] : [job.needs].flat();

describe.skipIf(!fs.existsSync(workflowPath))(
  "docker-publish worker image",
  () => {
    const workflow = fs.existsSync(workflowPath)
      ? (parse(fs.readFileSync(workflowPath, "utf8")) as {
          jobs: Record<string, Job>;
        })
      : { jobs: {} };
    const jobs = Object.entries(workflow.jobs);

    const gatedNames = jobs
      .filter(([, job]) => hasWorkerCondition(job))
      .map(([name]) => name);
    const workerJobs = jobs.filter(
      ([name, job]) =>
        gatedNames.includes(name) ||
        needsOf(job).some((need) => gatedNames.includes(need)),
    );

    it("gates the worker publishing on the existence of docker/worker.Dockerfile", () => {
      expect(gatedNames.length).toBeGreaterThan(0);
      for (const [, job] of jobs.filter(([name]) =>
        gatedNames.includes(name),
      )) {
        expect(hasWorkerCondition(job)).toBe(true);
      }
    });

    it("publishes the worker image under the lowercased repository name with the -worker suffix", () => {
      const serialized = workerJobs.map(([, job]) => JSON.stringify(job));
      expect(serialized.some((text) => text.includes(WORKER_IMAGE))).toBe(true);
    });

    it("keeps the worker image out of the app image jobs", () => {
      for (const name of ["build", "merge"]) {
        expect(JSON.stringify(workflow.jobs[name])).not.toContain("-worker");
        expect(gatedNames).not.toContain(name);
      }
    });

    it("keeps the app image jobs publishing ghcr.io/${GITHUB_REPOSITORY,,}", () => {
      for (const name of ["build", "merge"]) {
        const runs = (workflow.jobs[name]?.steps ?? []).map((step) => step.run);
        expect(runs).toContain(APP_IMAGE_STEP);
      }
      const buildMeta = workflow.jobs.build?.steps?.find(
        (step) => step.name === "Labels",
      );
      expect(buildMeta?.with?.images).toBe("${{ env.IMAGE }}");
      const mergeMeta = workflow.jobs.merge?.steps?.find(
        (step) => step.name === "Tags",
      );
      expect(mergeMeta?.with?.images).toBe("${{ env.IMAGE }}");
    });
  },
);
