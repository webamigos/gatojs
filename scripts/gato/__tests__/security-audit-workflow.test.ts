// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

interface Workflow {
  jobs: Record<string, { steps: { run?: string }[] }>;
}

describe("the security audit workflow", () => {
  it("fails on high and critical vulnerabilities in production dependencies", () => {
    const workflow = parse(
      fs.readFileSync(
        path.join(repoRoot, ".github/workflows/security-audit.yml"),
        "utf8",
      ),
    ) as Workflow;

    const audits = Object.values(workflow.jobs)
      .flatMap((job) => job.steps)
      .map((step) => step.run ?? "")
      .filter((run) => run.includes("npm audit"));

    expect(audits).toEqual(["npm audit --audit-level=high --omit=dev"]);
  });
});
