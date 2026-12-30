// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

interface Workflow {
  concurrency: { group: string; "cancel-in-progress": boolean };
}

function concurrency(): Workflow["concurrency"] {
  const workflow = parse(
    fs.readFileSync(
      path.join(repoRoot, ".github/workflows/e2e-dev-console.yml"),
      "utf8",
    ),
  ) as Workflow;
  return workflow.concurrency;
}

describe("the dev console e2e workflow", () => {
  it("queues the runs of each branch or pull request separately", () => {
    expect(concurrency().group).toMatch(
      /^e2e-dev-console\b.*\$\{\{\s*github\.ref\s*\}\}/,
    );
  });

  it("lets a run that has started finish", () => {
    expect(concurrency()["cancel-in-progress"]).toBe(false);
  });
});
