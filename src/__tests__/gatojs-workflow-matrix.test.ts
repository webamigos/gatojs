// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const workflowPath = path.join(repoRoot, ".github/workflows/gatojs.yml");
const egressWorkflowPath = path.join(
  repoRoot,
  ".github/workflows/egress-check.yml",
);
const fixtureManifestPath = path.join(
  repoRoot,
  "packages/gato-cli/src/__tests__/fixtures/invoices-module/manifest.json",
);

interface Step {
  name?: string;
  if?: string;
  run?: string;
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

  it("has the storage-only combo", () => {
    expect(combo("storage")).toEqual({ name: "storage", modules: "storage" });
  });

  it("keeps the uploads combo with uploads alone", () => {
    expect(combo("uploads")).toEqual({ name: "uploads", modules: "uploads" });
  });

  it("lists storage and uploads explicitly in the all combo", () => {
    const modules = combo("all")?.modules.split(",");

    expect(modules).toContain("storage");
    expect(modules).toContain("uploads");
  });

  it.each(["Start MinIO", "Create MinIO bucket"])(
    "runs %s for every combo with uploads or storage",
    (name) => {
      expect(step(name)?.if).toBe(
        "contains(matrix.combo.modules, 'uploads') || contains(matrix.combo.modules, 'storage')",
      );
    },
  );

  it("asserts that the uploads combo also installs storage", () => {
    const check = step("Uploads requires storage");

    expect(check).toBeDefined();
    expect(check?.if).toContain("uploads");
    expect(check?.run).toContain(".gato/state.json");
    expect(check?.run).toContain("storage");
  });

  it("runs the reports fixture step for the storage and all combos", () => {
    const fixture = loadWorkflow().jobs.assemble.steps.find((entry) =>
      entry.run?.includes("reports-module"),
    );

    expect(fixture).toBeDefined();
    expect(fixture?.if).toContain("storage");
    expect(fixture?.if).toContain("all");
    expect(fixture?.run).toContain("generate");
    expect(fixture?.run).toContain("typecheck");
    expect(fixture?.run).toContain("npm test");
  });
});

describe.skipIf(!existsSync(egressWorkflowPath))(
  "egress-check.yml path filter",
  () => {
    it("runs on changes to the storage and uploads features", () => {
      const workflow = parse(readFileSync(egressWorkflowPath, "utf8")) as {
        on: { pull_request: { paths: string[] } };
      };

      expect(workflow.on.pull_request.paths).toContain(
        "src/features/storage/**",
      );
      expect(workflow.on.pull_request.paths).toContain(
        "src/features/uploads/**",
      );
    });
  },
);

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
