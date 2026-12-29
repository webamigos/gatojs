// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { rootWorkflow } from "../../../packages/gato-cli/src/generate/root-workflows";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

type Trigger = Record<string, unknown> | null;
type Workflow = { on: Record<string, Trigger> };

function rootCopy(name: string): Workflow {
  const source = fs.readFileSync(
    path.join(repoRoot, ".github/workflows", name),
    "utf8",
  );
  return parse(
    rootWorkflow(source, `frontend/.github/workflows/${name}`, "frontend"),
  ) as Workflow;
}

describe("the root copies of the shipped workflows", () => {
  it("runs the pr-title copy on every pull request", () => {
    expect(rootCopy("pr-title.yml").on.pull_request).not.toHaveProperty(
      "paths",
    );
  });

  it("keeps the pr-title copy limited to its branches", () => {
    expect(rootCopy("pr-title.yml").on.pull_request).toHaveProperty(
      "branches",
      ["main", "feat/**"],
    );
  });

  it("runs the security-secret-scan copy on every pull request", () => {
    expect(
      rootCopy("security-secret-scan.yml").on.pull_request,
    ).not.toHaveProperty("paths");
  });

  it("runs the security-secret-scan copy on every push", () => {
    expect(rootCopy("security-secret-scan.yml").on.push).not.toHaveProperty(
      "paths",
    );
  });

  it("keeps the security-secret-scan copy limited to its branches", () => {
    expect(rootCopy("security-secret-scan.yml").on.push).toHaveProperty(
      "branches",
      ["main"],
    );
  });

  it("runs the ci copy only on changes in the project folder", () => {
    const on = rootCopy("ci.yml").on;
    expect([on.pull_request?.paths, on.push?.paths]).toEqual([
      ["frontend/**"],
      ["frontend/**"],
    ]);
  });
});
