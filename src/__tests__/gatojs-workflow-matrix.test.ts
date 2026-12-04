// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const workflowPath = path.join(repoRoot, ".github/workflows/gatojs.yml");
const fixtureManifestPath = path.join(
  repoRoot,
  "packages/gato-cli/src/__tests__/fixtures/invoices-module/manifest.json",
);

interface Step {
  name?: string;
  if?: string;
}

interface Combo {
  name: string;
  modules: string;
}

interface Workflow {
  jobs: {
    assemble: {
      strategy: { matrix: { combo: Combo[] } };
      steps: Step[];
    };
  };
}

function loadWorkflow(): Workflow {
  return parse(readFileSync(workflowPath, "utf8")) as Workflow;
}

function step(name: string): Step | undefined {
  return loadWorkflow().jobs.assemble.steps.find(
    (entry) => entry.name === name,
  );
}

function combo(name: string): Combo | undefined {
  return loadWorkflow().jobs.assemble.strategy.matrix.combo.find(
    (entry) => entry.name === name,
  );
}

describe.skipIf(!existsSync(workflowPath))("gatojs.yml assemble matrix", () => {
  it("has the combo jobs+audit-logs+uploads with the modules jobs,audit-logs,uploads", () => {
    expect(combo("jobs+audit-logs+uploads")).toEqual({
      name: "jobs+audit-logs+uploads",
      modules: "jobs,audit-logs,uploads",
    });
  });

  it("keeps the all combo and it contains jobs", () => {
    const all = combo("all");

    expect(all).toBeDefined();
    expect(all?.modules.split(",")).toContain("jobs");
  });

  it("keeps the jobs-only combo", () => {
    expect(combo("jobs")).toEqual({ name: "jobs", modules: "jobs" });
  });

  it("runs the invoices fixture step for the new combo and all, and only for those", () => {
    expect(
      step(
        "Invoices project module uses the extension points without editing Gato files",
      )?.if,
    ).toBe(
      "matrix.combo.name == 'jobs+audit-logs+uploads' || matrix.combo.name == 'all'",
    );
  });

  it("keeps the notes fixture step condition unchanged", () => {
    expect(
      step("Project module is registered without editing core tests")?.if,
    ).toBe("matrix.combo.name == 'core' || matrix.combo.name == 'all'");
  });

  it("starts MinIO for every combo that includes uploads, which covers the new combo", () => {
    expect(step("Start MinIO")?.if).toBe(
      "contains(matrix.combo.modules, 'uploads')",
    );
    expect(combo("jobs+audit-logs+uploads")?.modules).toContain("uploads");
  });
});

describe.skipIf(!existsSync(fixtureManifestPath))(
  "invoices fixture manifest",
  () => {
    it("requires uploads and jobs", () => {
      const manifest = JSON.parse(
        readFileSync(fixtureManifestPath, "utf8"),
      ) as {
        requires: string[];
      };

      expect(manifest.requires).toEqual(["uploads", "jobs"]);
    });
  },
);
