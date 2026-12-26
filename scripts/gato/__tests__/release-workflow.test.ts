// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

interface Step {
  id?: string;
  name?: string;
  if?: string;
  run?: string;
}

interface Job {
  if?: string;
  permissions?: Record<string, string>;
  steps?: Step[];
}

interface Workflow {
  on: Record<string, unknown>;
  concurrency: Record<string, unknown>;
  jobs: Record<string, Job>;
}

const workflow = parse(
  readFileSync(path.join(repoRoot, ".github/workflows/release.yml"), "utf8"),
) as Workflow;
const steps = workflow.jobs.release.steps ?? [];

function positionOf(command: string): number {
  return steps.findIndex((step) => step.run === command);
}

describe("release.yml waits for npm", () => {
  it("runs on a push to main, by hand and four times an hour", () => {
    expect(workflow.on).toEqual({
      push: { branches: ["main"] },
      workflow_dispatch: null,
      schedule: [{ cron: "7,22,37,52 * * * *" }],
    });
  });

  it("asks npm after the release scripts are installed and tested, and before the release", () => {
    const install = positionOf("npm ci --prefix gato/release");
    const test = positionOf("npm test --prefix gato/release");
    const check = steps.findIndex((step) => step.id === "npm_ready");
    const release = positionOf("npm run release --prefix gato/release");

    expect(install).toBeGreaterThanOrEqual(0);
    expect(test).toBeGreaterThan(install);
    expect(check).toBeGreaterThan(test);
    expect(release).toBeGreaterThan(check);
  });

  it("asks npm with gato/release/npm-ready.mjs", () => {
    const check = steps.find((step) => step.id === "npm_ready");

    expect(check?.run).toBe("node gato/release/npm-ready.mjs");
  });

  it("releases only when npm has the packages", () => {
    const release = steps.find((step) => step.name === "Release");

    expect(release?.run).toBe("npm run release --prefix gato/release");
    expect(release?.if).toBe("steps.npm_ready.outputs.ready == 'true'");
  });

  it("has a single step that releases", () => {
    const releasing = Object.values(workflow.jobs)
      .flatMap((job) => job.steps ?? [])
      .filter((step) => /npm run release|semantic-release/.test(step.run ?? ""))
      .map((step) => step.name);

    expect(releasing).toEqual(["Release"]);
  });

  it("neither skips the check nor ignores its failure", () => {
    const check = steps.find((step) => step.id === "npm_ready");

    expect(check).toBeDefined();
    expect(check).not.toHaveProperty("continue-on-error");
    expect(check).not.toHaveProperty("if");
  });

  it("publishes an image only for a new version", () => {
    expect(workflow.jobs.image.if).toBe(
      "${{ needs.release.outputs.version != '' }}",
    );
  });

  it("runs one release at a time and never cancels a running one", () => {
    expect(workflow.concurrency).toEqual({
      group: "release",
      "cancel-in-progress": false,
    });
  });

  it("gives the release job no other permission", () => {
    expect(workflow.jobs.release.permissions).toEqual({
      contents: "write",
      issues: "write",
      "pull-requests": "write",
    });
  });
});
