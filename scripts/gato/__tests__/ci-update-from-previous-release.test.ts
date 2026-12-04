// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const workflowPath = path.join(repoRoot, ".github/workflows/gatojs.yml");
const ciDir = path.join(repoRoot, "scripts/gato/ci");
const scriptPath = path.join(ciDir, "update-previous-release.sh");
const libPath = path.join(ciDir, "lib.sh");

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
}

interface Job {
  name?: string;
  permissions?: unknown;
  steps?: Step[];
}

interface Workflow {
  jobs: Record<string, Job>;
}

const workflowText = readFileSync(workflowPath, "utf8");
const workflow = parse(workflowText) as Workflow;
const job: Job | undefined = workflow.jobs["update-from-previous-release"];

function readScript(): string {
  return readFileSync(scriptPath, "utf8");
}

function phasesRunBy(steps: Step[]): string[] {
  return steps.flatMap((entry) => {
    const match = /update-previous-release\.sh\s+(\S+)/.exec(entry.run ?? "");
    return match ? [match[1]] : [];
  });
}

describe("gatojs.yml published-CLI jobs are gone", () => {
  it("has no job named old-clis-stop", () => {
    expect(Object.keys(workflow.jobs)).not.toContain("old-clis-stop");
  });

  it("has no job named migrate-0-59", () => {
    expect(Object.keys(workflow.jobs)).not.toContain("migrate-0-59");
  });

  it("runs no step that calls old-clis.sh", () => {
    const commands = Object.values(workflow.jobs)
      .flatMap((entry) => entry.steps ?? [])
      .map((entry) => entry.run ?? "")
      .filter((command) => command.includes("old-clis.sh"));

    expect(commands).toEqual([]);
  });

  it("runs no step that calls migrate-0-59.sh", () => {
    const commands = Object.values(workflow.jobs)
      .flatMap((entry) => entry.steps ?? [])
      .map((entry) => entry.run ?? "")
      .filter((command) => command.includes("migrate-0-59.sh"));

    expect(commands).toEqual([]);
  });

  it("does not mention create-gato-app@", () => {
    expect(workflowText).not.toContain("create-gato-app@");
  });

  it("does not mention gato-cli@", () => {
    expect(workflowText).not.toContain("gato-cli@");
  });
});

describe("gatojs.yml update-from-previous-release job", () => {
  it("exists", () => {
    expect(job).toBeDefined();
  });

  it("is named Update from the previous release", () => {
    expect(job?.name).toBe("Update from the previous release");
  });

  it("checks out with fetch-depth 0", () => {
    const checkout = job?.steps?.find((entry) =>
      entry.uses?.startsWith("actions/checkout@"),
    );

    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });

  it("checks out without persisting credentials", () => {
    const checkout = job?.steps?.find((entry) =>
      entry.uses?.startsWith("actions/checkout@"),
    );

    expect(checkout?.with?.["persist-credentials"]).toBe(false);
  });

  it("runs the script phases prepare, update and verify in this order, once each", () => {
    expect(phasesRunBy(job?.steps ?? [])).toEqual([
      "prepare",
      "update",
      "verify",
    ]);
  });

  it("does not use GITHUB_TOKEN in any step", () => {
    expect(job).toBeDefined();
    expect(JSON.stringify(job ?? null)).not.toContain("GITHUB_TOKEN");
  });

  it("does not use secrets in any step", () => {
    expect(job).toBeDefined();
    expect(JSON.stringify(job ?? null)).not.toContain("secrets.");
  });

  it("requests no write permission", () => {
    expect(job).toBeDefined();
    expect(JSON.stringify(job?.permissions ?? {})).not.toContain("write");
  });
});

describe("scripts/gato/ci files", () => {
  it("has no old-clis.sh", () => {
    expect(existsSync(path.join(ciDir, "old-clis.sh"))).toBe(false);
  });

  it("has no migrate-0-59.sh", () => {
    expect(existsSync(path.join(ciDir, "migrate-0-59.sh"))).toBe(false);
  });

  it("has update-previous-release.sh", () => {
    expect(existsSync(scriptPath)).toBe(true);
  });

  it("has lib.sh", () => {
    expect(existsSync(libPath)).toBe(true);
  });
});

describe("update-previous-release.sh", () => {
  it("starts with the env bash shebang", () => {
    expect(readScript().startsWith("#!/usr/bin/env bash\n")).toBe(true);
  });

  it("sets strict shell options", () => {
    expect(readScript()).toContain("set -euo pipefail");
  });

  it("builds the previous source with git archive", () => {
    expect(readScript()).toContain("git archive");
  });

  it("picks the previous tag among tags merged into HEAD", () => {
    expect(readScript()).toContain("--merged HEAD");
  });

  it.each([
    "api.github.com",
    "GITHUB_TOKEN",
    "GH_TOKEN",
    "npx -y",
    "--kit-version",
    "curl",
  ])("does not contain %s", (forbidden) => {
    expect(readScript()).not.toContain(forbidden);
  });

  it("handles exactly the phases prepare, update and verify in its case", () => {
    const labels = [...readScript().matchAll(/^\s*([a-z][a-z-]*)\)/gm)].map(
      (match) => match[1],
    );

    expect(labels).toEqual(["prepare", "update", "verify"]);
  });

  it("lists prepare, update and verify in the usage message", () => {
    const usage = readScript()
      .split("\n")
      .filter((line) => /usage/i.test(line))
      .join("\n");

    expect(usage).toContain("prepare");
    expect(usage).toContain("update");
    expect(usage).toContain("verify");
  });
});

describe("update-previous-release.sh generation check", () => {
  function verifyFunctionText(): string {
    const match = /^verify\(\) \{\n[\s\S]*?\n\}\n/m.exec(readScript());
    return match ? match[0] : "";
  }

  it("checks the working tree with git status --porcelain and not git diff --exit-code", () => {
    const script = readScript();

    expect(script).toContain("git status --porcelain");
    expect(script).not.toContain("git diff --exit-code");
  });

  it("runs generate, then git status --porcelain, then doctor --files in verify", () => {
    const body = verifyFunctionText();
    const generate = body.indexOf("gato -- generate");
    const status = body.indexOf("git status --porcelain");
    const doctor = body.indexOf("doctor --files");

    expect(generate).toBeGreaterThanOrEqual(0);
    expect(status).toBeGreaterThan(generate);
    expect(doctor).toBeGreaterThan(status);
  });
});

describe("lib.sh", () => {
  const libText = existsSync(libPath) ? readFileSync(libPath, "utf8") : "";
  const functionNames = [
    ...libText.matchAll(/^([a-z_][a-z0-9_]*)\(\) \{/gm),
  ].map((match) => match[1]);

  it("defines the fail helper", () => {
    expect(functionNames).toContain("fail");
  });

  it("defines the next_version helper", () => {
    expect(functionNames).toContain("next_version");
  });

  it("has no function that the script does not call", () => {
    const script = readScript();
    const unused = functionNames.filter(
      (name) => !new RegExp(`\\b${name}\\b`).test(script),
    );

    expect(unused).toEqual([]);
  });
});
