// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

interface Step {
  uses?: string;
  run?: string;
  if?: unknown;
  "continue-on-error"?: unknown;
}

interface Job {
  needs?: string | string[];
  if?: string;
  "continue-on-error"?: unknown;
  "timeout-minutes"?: number;
  steps?: Step[];
}

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

const { jobs } = parse(read(".github/workflows/gatojs.yml")) as {
  jobs: Record<string, Job>;
};
const job = jobs["service-example"];
const steps = job?.steps ?? [];

const PYTHON = "npm run test:python --prefix gato/examples/service";
const CLIENT = "npm run test:client --prefix gato/examples/service";

function indexOfRun(command: string): number {
  return steps.findIndex((step) => step.run?.trim() === command);
}

describe("gatojs.yml service-example job", () => {
  it("runs on every change except one that touches only the docs, like its neighbours", () => {
    expect([job?.needs].flat()).toEqual(["changes"]);
    expect(job?.if).toBe(
      "${{ !cancelled() && needs.changes.outputs.docs_only != 'true' }}",
    );
  });

  it.each([PYTHON, CLIENT])("runs %s after both toolchains", (command) => {
    const nodeAt = steps.findIndex((step) =>
      step.uses?.startsWith("actions/setup-node@"),
    );
    const uvAt = steps.findIndex((step) =>
      step.uses?.startsWith("astral-sh/setup-uv@"),
    );

    expect(nodeAt).toBeGreaterThanOrEqual(0);
    expect(uvAt).toBeGreaterThanOrEqual(0);
    expect(indexOfRun("npm ci")).toBeGreaterThan(nodeAt);
    expect(indexOfRun(command)).toBeGreaterThan(indexOfRun("npm ci"));
    expect(indexOfRun(command)).toBeGreaterThan(uvAt);
  });

  it("fails when a suite fails, and cannot hang for hours", () => {
    expect(job).toBeDefined();
    expect(job?.["continue-on-error"]).toBeUndefined();
    expect(steps.filter((step) => step.if !== undefined)).toEqual([]);
    expect(
      steps.filter((step) => step["continue-on-error"] !== undefined),
    ).toEqual([]);
    expect(job?.["timeout-minutes"]).toBeLessThanOrEqual(15);
  });
});

describe("the test commands of the service example", () => {
  it("use the locked Python packages and check the types of the client test", () => {
    const { scripts } = JSON.parse(
      read("gato/examples/service/package.json"),
    ) as { scripts: Record<string, string> };

    expect(scripts).toEqual({
      "test:python": "uv run --locked pytest",
      "test:client":
        "tsc --noEmit -p tsconfig.json && vitest run --config vitest.config.mts",
    });
  });

  it("stay out of the scripts that projects receive", () => {
    const { scripts } = JSON.parse(read("package.json")) as {
      scripts: Record<string, string>;
    };

    expect(
      Object.entries(scripts).filter((script) =>
        script.join(" ").includes("examples/service"),
      ),
    ).toEqual([]);
  });
});
