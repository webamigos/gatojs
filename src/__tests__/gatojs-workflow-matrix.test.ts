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
const fixturesScriptPath = path.join(
  repoRoot,
  "scripts/gato/ci/assemble-fixtures.sh",
);
const fixtureManifestPath = path.join(
  repoRoot,
  "packages/gato-cli/src/__tests__/fixtures/invoices-module/manifest.json",
);
const requestsManifestPath = path.join(
  repoRoot,
  "packages/gato-cli/src/__tests__/fixtures/requests-module/manifest.json",
);

interface Step {
  name?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
}

interface Combo {
  name: string;
  modules: string;
  fixtures?: string;
  flags?: string;
}

interface Job {
  strategy: { matrix: { combo: Combo[] } };
  steps: Step[];
}

interface Workflow {
  jobs: {
    assemble: Job;
    "assemble-fixtures": Job;
    "assemble-locales": Job;
  };
}

type JobName = keyof Workflow["jobs"];

function loadWorkflow(): Workflow {
  return parse(readFileSync(workflowPath, "utf8")) as Workflow;
}

function step(name: string, job: JobName = "assemble"): Step | undefined {
  return loadWorkflow().jobs[job].steps.find((entry) => entry.name === name);
}

function combo(name: string, job: JobName = "assemble"): Combo | undefined {
  return loadWorkflow().jobs[job].strategy.matrix.combo.find(
    (entry) => entry.name === name,
  );
}

function comboNamesWithFixture(fixture: string): string[] {
  return loadWorkflow()
    .jobs["assemble-fixtures"].strategy.matrix.combo.filter((entry) =>
      (entry.fixtures ?? "").split(",").includes(fixture),
    )
    .map((entry) => entry.name);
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

  it("runs the invoices fixture for the jobs+audit-logs+uploads and all combos, and only for those", () => {
    expect(comboNamesWithFixture("invoices")).toEqual([
      "jobs+audit-logs+uploads",
      "all",
    ]);
    expect(
      combo("jobs+audit-logs+uploads", "assemble-fixtures")?.fixtures,
    ).toBe("invoices");
    expect(combo("all", "assemble-fixtures")?.fixtures).toBe(
      "reports,notes,people,invoices,requests",
    );
  });

  it("runs the requests fixture for the workflows+numbering and all combos, and only for those", () => {
    expect(comboNamesWithFixture("requests")).toEqual([
      "workflows+numbering",
      "all",
    ]);
    expect(combo("workflows+numbering", "assemble-fixtures")).toEqual({
      name: "workflows+numbering",
      modules: "workflows,numbering",
      fixtures: "requests",
    });
  });

  it("runs the notes fixture for the core and all combos, and only for those", () => {
    expect(comboNamesWithFixture("notes")).toEqual(["core", "all"]);
    expect(combo("core", "assemble-fixtures")?.fixtures).toBe("notes,people");
  });

  it("runs the people fixture for the core and all combos, and only for those", () => {
    expect(comboNamesWithFixture("people")).toEqual(["core", "all"]);
  });

  it("has the storage-only combo", () => {
    expect(combo("storage")).toEqual({ name: "storage", modules: "storage" });
  });

  it("keeps the uploads combo with uploads alone", () => {
    expect(combo("uploads")).toEqual({ name: "uploads", modules: "uploads" });
  });

  it("has the numbering-only combo", () => {
    expect(combo("numbering")).toEqual({
      name: "numbering",
      modules: "numbering",
    });
  });

  it.each([
    ["assemble", "all"],
    ["assemble-fixtures", "all"],
    ["assemble-locales", "pl"],
    ["assemble-locales", "en"],
    ["assemble-locales", "de-en"],
  ] as const)("installs numbering in the %s combo %s", (job, name) => {
    expect(combo(name, job)?.modules.split(",")).toContain("numbering");
  });

  it("has the workflows-only combo", () => {
    expect(combo("workflows")).toEqual({
      name: "workflows",
      modules: "workflows",
    });
  });

  it.each([
    ["assemble", "all"],
    ["assemble-fixtures", "all"],
    ["assemble-locales", "pl"],
    ["assemble-locales", "en"],
    ["assemble-locales", "de-en"],
  ] as const)("installs workflows in the %s combo %s", (job, name) => {
    expect(combo(name, job)?.modules.split(",")).toContain("workflows");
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

  it("runs the reports fixture for the storage and all combos, and only for those", () => {
    expect(comboNamesWithFixture("reports")).toEqual(["storage", "all"]);
    expect(combo("storage", "assemble-fixtures")?.fixtures).toBe("reports");
  });

  it.each(["core", "storage", "jobs+audit-logs+uploads", "all"])(
    "gives the assemble-fixtures combo %s the same modules as the assemble combo",
    (name) => {
      const fixtureCombo = combo(name, "assemble-fixtures");

      expect(fixtureCombo).toBeDefined();
      expect(fixtureCombo?.modules).toBe(combo(name)?.modules);
    },
  );

  it("has exactly the six assemble-fixtures combos", () => {
    expect(
      loadWorkflow().jobs["assemble-fixtures"].strategy.matrix.combo.map(
        (entry) => entry.name,
      ),
    ).toEqual([
      "core",
      "storage",
      "jobs+audit-logs+uploads",
      "workflows+numbering",
      "all",
      "customized",
    ]);
  });

  it("runs the tests of GatoJS with every module in a customized project in English and German", () => {
    expect(combo("customized", "assemble-fixtures")).toEqual({
      name: "customized",
      modules: combo("all")?.modules,
      fixtures: "customized",
      flags: "--locales en,de",
    });
    expect(
      step("Create project from the checked-out GatoJS", "assemble-fixtures")
        ?.run,
    ).toMatch(/ \$\{\{ matrix\.combo\.flags \}\}$/);
  });

  it.each(["Start MinIO", "Create MinIO bucket"])(
    "runs %s in the assemble-fixtures job for every combo with uploads or storage",
    (name) => {
      expect(step(name, "assemble-fixtures")?.if).toBe(
        "contains(matrix.combo.modules, 'uploads') || contains(matrix.combo.modules, 'storage')",
      );
    },
  );

  it("passes matrix.combo.fixtures to the assemble-fixtures script", () => {
    const apply = step("Apply and verify fixtures", "assemble-fixtures");

    expect(apply?.run).toBe(
      'bash "$GITHUB_WORKSPACE/scripts/gato/ci/assemble-fixtures.sh" "${{ matrix.combo.fixtures }}"',
    );
  });

  it("runs the selected integration tests only in the customized combo, after its fixtures, on the job's services", () => {
    const names = loadWorkflow().jobs["assemble-fixtures"].steps.map(
      (entry) => entry.name,
    );
    const name =
      "Selected integration tests in the customized project (a subset, not the full suite)";

    expect(names.indexOf(name)).toBe(
      names.indexOf("Apply and verify fixtures") + 1,
    );
    expect(step(name, "assemble-fixtures")).toMatchObject({
      if: "matrix.combo.name == 'customized'",
      env: {
        INTEGRATION_DATABASE_URL:
          "postgresql://postgres:postgres@localhost:5432/matrix_app_test",
        INTEGRATION_REDIS_URL: "redis://localhost:6379/15",
      },
      run: 'bash "$GITHUB_WORKSPACE/scripts/gato/ci/customized-integration-tests.sh"',
    });
  });

  it("keeps fixtures out of the assemble job so they do not run twice", () => {
    const fixtureSteps = loadWorkflow().jobs.assemble.steps.filter(
      (entry) =>
        /fixture/i.test(entry.run ?? "") ||
        /fixture/i.test(JSON.stringify(entry.env ?? {})) ||
        /fixture/i.test(entry.name ?? ""),
    );

    expect(fixtureSteps).toEqual([]);
  });

  describe("assemble-fixtures.sh", () => {
    const script = existsSync(fixturesScriptPath)
      ? readFileSync(fixturesScriptPath, "utf8")
      : "";

    it.each([
      "reports-module",
      "project-module",
      "people-module",
      "invoices-module",
      "requests-module",
      "customized-project",
      "npm run gato -- generate",
      "npm run typecheck",
      "npm test",
      "doctor --files",
      "npm run test:integration",
      "npm run build",
      "git diff --exit-code",
    ])("runs %s", (fragment) => {
      expect(script).toContain(fragment);
    });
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

describe.skipIf(!existsSync(workflowPath))("requests fixture manifest", () => {
  it("requires workflows and numbering, owns its files and adds its relations", () => {
    expect(
      JSON.parse(readFileSync(requestsManifestPath, "utf8")),
    ).toMatchObject({
      name: "requests",
      requires: ["workflows", "numbering"],
      files: [
        "prisma/schema/requests.prisma",
        "src/features/requests/**",
        "src/app/[locale]/(app)/requests/**",
      ],
      schemaRelations: [
        { model: "Organization", field: "requests Request[]" },
        { model: "User", field: "requests Request[]" },
      ],
    });
  });
});
