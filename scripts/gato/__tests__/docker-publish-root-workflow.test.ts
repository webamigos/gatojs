// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { rootWorkflow } from "../../../packages/gato-cli/src/generate/root-workflows";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

type Step = Record<string, unknown>;
type Workflow = { jobs: Record<string, { steps?: Step[] }> };

function rootCopy(): Workflow {
  const source = fs.readFileSync(
    path.join(repoRoot, ".github/workflows/docker-publish.yml"),
    "utf8",
  );
  return parse(
    rootWorkflow(
      source,
      "frontend/.github/workflows/docker-publish.yml",
      "frontend",
    ),
  ) as Workflow;
}

function imageNameSteps(workflow: Workflow): Step[] {
  return Object.values(workflow.jobs).flatMap((job) =>
    (job.steps ?? []).filter((step) => step.name === "Image name"),
  );
}

describe("the root copy of the shipped docker-publish workflow", () => {
  it("has four Image name steps", () => {
    expect(imageNameSteps(rootCopy())).toHaveLength(4);
  });

  it("runs every Image name step in the repository root", () => {
    expect(
      imageNameSteps(rootCopy()).map((step) => step["working-directory"]),
    ).toEqual([".", ".", ".", "."]);
  });
});
