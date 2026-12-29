// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const tsx = path.join(repoRoot, "node_modules/.bin/tsx");
const script = path.join(repoRoot, "scripts/mutation-gate.ts");

const TIMEOUT = 60_000;
const SOURCE = "const a = 1;\nreturn a > 0;";

const survivingCondition = {
  id: "1",
  mutatorName: "ConditionalExpression",
  replacement: "true",
  status: "Survived",
  location: { start: { line: 2, column: 8 }, end: { line: 2, column: 13 } },
};

const projectFileReport = {
  files: {
    "src/project/x.ts": { source: SOURCE, mutants: [survivingCondition] },
  },
};

const gatoAndProjectFileReport = {
  files: {
    "src/shared/lib/auth/x.ts": {
      source: SOURCE,
      mutants: [survivingCondition],
    },
    "src/project/x.ts": { source: SOURCE, mutants: [survivingCondition] },
  },
};

const gatoAllowed = {
  file: "src/shared/lib/auth/x.ts",
  mutator: "ConditionalExpression",
  original: "a > 0",
  replacement: "true",
  reason: "covered by the gato suite",
};

const projectAllowed = {
  file: "src/project/x.ts",
  mutator: "ConditionalExpression",
  original: "a > 0",
  replacement: "true",
  reason: "covered by the project suite",
};

let workDir: string;

const writeJson = (name: string, value: unknown) => {
  fs.writeFileSync(path.join(workDir, name), JSON.stringify(value));
};

const runGate = (reportValue: unknown) => {
  writeJson("report.json", reportValue);
  const result = spawnSync(tsx, [script, path.join(workDir, "report.json")], {
    cwd: workDir,
    encoding: "utf8",
    timeout: TIMEOUT,
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
};

const runGateWithoutReport = () => {
  const result = spawnSync(tsx, [script], {
    cwd: workDir,
    encoding: "utf8",
    timeout: TIMEOUT,
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
};

const writeAgentsProject = (content: string) => {
  fs.writeFileSync(path.join(workDir, "AGENTS.project.md"), content);
};

const makeProject = () => {
  fs.rmSync(path.join(workDir, "gato"), { recursive: true, force: true });
};

beforeEach(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), "mutation-gate-script-"));
  fs.mkdirSync(path.join(workDir, "gato"));
  fs.writeFileSync(path.join(workDir, "gato/gato.json"), "{}");
});

afterEach(() => {
  fs.rmSync(workDir, { recursive: true, force: true });
});

const writeReportAt = (relativePath: string, value: unknown) => {
  const target = path.join(workDir, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(value));
};

const killedReport = {
  files: {
    "src/shared/lib/auth/x.ts": {
      source: SOURCE,
      mutants: [{ ...survivingCondition, status: "Killed" }],
    },
  },
};

const survivingAuthReport = {
  files: {
    "src/shared/lib/auth/x.ts": {
      source: SOURCE,
      mutants: [survivingCondition],
    },
  },
};

describe("scripts/mutation-gate.ts reading task reports", () => {
  beforeEach(() => {
    writeJson("mutation-gate.json", {
      critical: ["src/shared/lib/auth/"],
      allowed: [],
    });
  });

  it(
    "reads split task reports in numeric order and lists them in the OK line",
    () => {
      for (const index of ["10", "2", "0", "1"]) {
        writeReportAt(
          `reports/mutation-task/${index}/mutation.json`,
          killedReport,
        );
      }

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        "Mutation gate: OK (reports: reports/mutation-task/0/mutation.json, reports/mutation-task/1/mutation.json, reports/mutation-task/2/mutation.json, reports/mutation-task/10/mutation.json).\n",
      );
    },
    TIMEOUT,
  );

  it(
    "reads the three default reports before the split task reports",
    () => {
      writeReportAt("reports/mutation-task/0/mutation.json", killedReport);
      writeReportAt("reports/mutation-task/mutation.json", killedReport);
      writeReportAt("reports/mutation-integration/mutation.json", killedReport);
      writeReportAt("reports/mutation/mutation.json", killedReport);

      const result = runGateWithoutReport();

      expect(result.stdout).toBe(
        "Mutation gate: OK (reports: reports/mutation/mutation.json, reports/mutation-integration/mutation.json, reports/mutation-task/mutation.json, reports/mutation-task/0/mutation.json).\n",
      );
    },
    TIMEOUT,
  );

  it(
    "ignores task report directories that are not non-negative integers",
    () => {
      writeReportAt("reports/mutation-task/1/mutation.json", killedReport);
      writeReportAt(
        "reports/mutation-task/latest/mutation.json",
        survivingAuthReport,
      );
      writeReportAt(
        "reports/mutation-task/1a/mutation.json",
        survivingAuthReport,
      );
      writeReportAt(
        "reports/mutation-task/-1/mutation.json",
        survivingAuthReport,
      );

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        "Mutation gate: OK (reports: reports/mutation-task/1/mutation.json).\n",
      );
    },
    TIMEOUT,
  );

  it(
    "skips a numeric task directory that has no mutation.json",
    () => {
      fs.mkdirSync(path.join(workDir, "reports/mutation-task/0"), {
        recursive: true,
      });
      writeReportAt("reports/mutation-task/1/mutation.json", killedReport);

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        "Mutation gate: OK (reports: reports/mutation-task/1/mutation.json).\n",
      );
    },
    TIMEOUT,
  );

  it(
    "exits 1 when a critical survivor is only in reports/mutation-task/1/mutation.json",
    () => {
      writeReportAt("reports/mutation-task/0/mutation.json", killedReport);
      writeReportAt("reports/mutation-task/1/mutation.json", {
        files: {
          "src/shared/lib/auth/y.ts": {
            source: SOURCE,
            mutants: [survivingCondition],
          },
        },
      });

      const result = runGateWithoutReport();

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Untested mutant in a critical file: src/shared/lib/auth/y.ts",
      );
    },
    TIMEOUT,
  );

  it(
    "passes when the same mutant survived in a task report and was killed in the full report",
    () => {
      writeReportAt(
        "reports/mutation-task/0/mutation.json",
        survivingAuthReport,
      );
      writeReportAt("reports/mutation/mutation.json", killedReport);

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        "Mutation gate: OK (reports: reports/mutation/mutation.json, reports/mutation-task/0/mutation.json).\n",
      );
    },
    TIMEOUT,
  );

  it(
    "exits 1 with the missing-report message when only non-numeric task directories exist",
    () => {
      writeReportAt("reports/mutation-task/latest/mutation.json", killedReport);

      const result = runGateWithoutReport();

      expect(result.status).toBe(1);
      expect(result.stderr).toBe(
        "No mutation report. Run npm run test:mutation:task -- <files> or npm run test:mutation first.\n",
      );
    },
    TIMEOUT,
  );
});

describe("scripts/mutation-gate.ts with mutation-gate.project.json", () => {
  it(
    "exits 1 naming mutation-gate.project.json when its critical is a string",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });
      writeJson("mutation-gate.project.json", { critical: "src/" });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Invalid mutation-gate.project.json: ");
    },
    TIMEOUT,
  );

  it(
    "prints the config error message without a stack trace",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });
      writeJson("mutation-gate.project.json", { critical: "src/" });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("mutation-gate.project.json");
      expect(result.stderr).not.toMatch(/^\s+at /m);
    },
    TIMEOUT,
  );

  it(
    "exits 1 naming mutation-gate.project.json when it is not JSON",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });
      fs.writeFileSync(path.join(workDir, "mutation-gate.project.json"), "{");

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Invalid mutation-gate.project.json: ");
    },
    TIMEOUT,
  );

  it(
    "exits 1 naming mutation-gate.json when Gato's config has an invalid shape",
    () => {
      writeJson("mutation-gate.json", { critical: "src/" });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Invalid mutation-gate.json: ");
    },
    TIMEOUT,
  );

  it(
    "passes when the project's allowed covers a surviving mutant in a project critical path",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });
      writeJson("mutation-gate.project.json", {
        critical: ["src/project/"],
        allowed: [projectAllowed],
      });

      const result = runGate(projectFileReport);

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Mutation gate: OK");
    },
    TIMEOUT,
  );

  it(
    "does not check the project path and passes when there is no project file",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });

      const result = runGate(projectFileReport);

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Mutation gate: OK");
    },
    TIMEOUT,
  );

  it(
    "exits 1 naming the mutant in a project critical path without an allowed entry",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });
      writeJson("mutation-gate.project.json", { critical: ["src/project/"] });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Untested mutant in a critical file: src/project/x.ts:2",
      );
      expect(result.stderr).toContain("ConditionalExpression");
    },
    TIMEOUT,
  );

  it(
    "keeps a Gato-allowed mutant allowed when the project file has its own allowed list",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [gatoAllowed],
      });
      writeJson("mutation-gate.project.json", {
        critical: ["src/project/"],
        allowed: [projectAllowed],
      });

      const result = runGate(gatoAndProjectFileReport);

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Mutation gate: OK");
    },
    TIMEOUT,
  );

  it(
    "reports an uncovered Gato critical mutant while the project's allowed covers only its own file",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });
      writeJson("mutation-gate.project.json", {
        critical: ["src/project/"],
        allowed: [projectAllowed],
      });

      const result = runGate(gatoAndProjectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Untested mutant in a critical file: src/shared/lib/auth/x.ts:2",
      );
      expect(result.stderr).not.toContain("src/project/x.ts:2");
    },
    TIMEOUT,
  );
});

describe("scripts/mutation-gate.ts in the GatoJS repository", () => {
  it(
    "exits 1 for a surviving mutant in a file critical in mutation-gate.json",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });

      const result = runGate(gatoAndProjectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Untested mutant in a critical file: src/shared/lib/auth/x.ts:2 ConditionalExpression „a > 0” → „true” (Survived)",
      );
    },
    TIMEOUT,
  );

  it(
    "passes with the OK line when mutation-gate.json allows the surviving mutant",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [gatoAllowed],
      });
      const reportPath = path.join(workDir, "report.json");

      const result = runGate(gatoAndProjectFileReport);

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        `Mutation gate: OK (reports: ${reportPath}).\n`,
      );
    },
    TIMEOUT,
  );

  it(
    "points a surviving mutant in the repository at mutation-gate.json",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });

      const result = runGate(gatoAndProjectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Add a test that kills the mutant, or add an entry to mutation-gate.json with a reason (equivalent / message only).",
      );
      expect(result.stderr).not.toContain("mutation-gate.project.json");
    },
    TIMEOUT,
  );

  it(
    "names mutation-gate.json for a stale entry in the repository",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [gatoAllowed],
      });

      const result = runGate({
        files: {
          "src/shared/lib/auth/x.ts": {
            source: SOURCE,
            mutants: [{ ...survivingCondition, status: "Killed" }],
          },
        },
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Stale entry in mutation-gate.json: src/shared/lib/auth/x.ts",
      );
      expect(result.stderr).not.toContain("mutation-gate.project.json");
    },
    TIMEOUT,
  );

  it(
    "exits 1 with the missing-report message when there is no report",
    () => {
      writeJson("mutation-gate.json", { critical: [], allowed: [] });

      const result = runGateWithoutReport();

      expect(result.status).toBe(1);
      expect(result.stderr).toBe(
        "No mutation report. Run npm run test:mutation:task -- <files> or npm run test:mutation first.\n",
      );
    },
    TIMEOUT,
  );

  it(
    "does not print the ignored-list line",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [gatoAllowed],
      });

      const result = runGate(gatoAndProjectFileReport);

      expect(result.stderr).not.toContain("is ignored in a project");
    },
    TIMEOUT,
  );
});

describe("scripts/mutation-gate.ts in a project", () => {
  const LIGHT_EMPTY =
    "Mutation gate: no critical files in mutation-gate.project.json (task mode: light); nothing to check.\n";
  const STRICT_EMPTY =
    "Mutation gate: no critical files in mutation-gate.project.json (task mode: strict); nothing to check.\n";
  const IGNORED_LINE =
    "mutation-gate.json is the GatoJS repository's list and is ignored in a project; put your own list in mutation-gate.project.json";
  const SURVIVOR_LINE =
    "Untested mutant in a critical file: src/project/x.ts:2 ConditionalExpression „a > 0” → „true” (Survived)";

  beforeEach(() => {
    makeProject();
  });

  it(
    "points a surviving mutant at the project list",
    () => {
      writeJson("mutation-gate.project.json", {
        critical: ["src/project/"],
        allowed: [],
      });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Add a test that kills the mutant, or add an entry to mutation-gate.project.json with a reason (equivalent / message only).",
      );
      expect(result.stderr).not.toContain("entry to mutation-gate.json");
    },
    TIMEOUT,
  );

  it(
    "names the project list for a stale entry",
    () => {
      writeJson("mutation-gate.project.json", {
        critical: ["src/project/"],
        allowed: [projectAllowed],
      });

      const result = runGate({
        files: {
          "src/project/x.ts": {
            source: SOURCE,
            mutants: [{ ...survivingCondition, status: "Killed" }],
          },
        },
      });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Stale entry in mutation-gate.project.json: src/project/x.ts",
      );
      expect(result.stderr).not.toContain("entry in mutation-gate.json");
    },
    TIMEOUT,
  );

  it(
    "passes in light mode with no project list and no report",
    () => {
      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(LIGHT_EMPTY);
      expect(result.stderr).toBe("");
    },
    TIMEOUT,
  );

  it(
    "passes in strict mode with an empty critical list and no report",
    () => {
      writeAgentsProject("task mode: strict\n");
      writeJson("mutation-gate.project.json", { critical: [] });

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(STRICT_EMPTY);
      expect(result.stderr).toBe("");
    },
    TIMEOUT,
  );

  it(
    "passes in light mode with an empty critical list and no report",
    () => {
      writeJson("mutation-gate.project.json", { critical: [] });

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(LIGHT_EMPTY);
    },
    TIMEOUT,
  );

  it(
    "tells a light project with critical files and no report to run the task mutation",
    () => {
      writeJson("mutation-gate.project.json", { critical: ["src/project/"] });

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        "Mutation gate: no mutation report (task mode: light); run npm run test:mutation:task -- <files> to check src/project/.\n",
      );
      expect(result.stderr).toBe("");
    },
    TIMEOUT,
  );

  it(
    "lists every critical path in the light no-report message",
    () => {
      writeJson("mutation-gate.project.json", {
        critical: ["src/project/", "src/billing/"],
      });

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toContain("src/project/");
      expect(result.stdout).toContain("src/billing/");
    },
    TIMEOUT,
  );

  it(
    "fails a strict project with critical files and no report",
    () => {
      writeAgentsProject("task mode: strict\n");
      writeJson("mutation-gate.project.json", { critical: ["src/project/"] });

      const result = runGateWithoutReport();

      expect(result.status).toBe(1);
      expect(result.stderr).toBe(
        "No mutation report. Run npm run test:mutation:task -- <files> or npm run test:mutation first.\n",
      );
      expect(result.stdout).toBe("");
    },
    TIMEOUT,
  );

  it.each([
    ["light", ""],
    ["strict", "task mode: strict\n"],
  ])(
    "exits 1 naming the surviving mutant in a project critical file in %s mode",
    (_mode, agentsProject) => {
      if (agentsProject) {
        writeAgentsProject(agentsProject);
      }
      writeJson("mutation-gate.project.json", { critical: ["src/project/"] });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(SURVIVOR_LINE);
    },
    TIMEOUT,
  );

  it(
    "passes when the project list allows the surviving mutant",
    () => {
      writeJson("mutation-gate.project.json", {
        critical: ["src/project/"],
        allowed: [projectAllowed],
      });

      const result = runGate(projectFileReport);

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Mutation gate: OK");
    },
    TIMEOUT,
  );

  it.each([
    ["light", ""],
    ["strict", "task mode: strict\n"],
  ])(
    "ignores a leftover mutation-gate.json in %s mode and says so on stderr",
    (_mode, agentsProject) => {
      if (agentsProject) {
        writeAgentsProject(agentsProject);
      }
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });

      const result = runGate(gatoAndProjectFileReport);

      expect(result.status).toBe(0);
      expect(result.stderr).toContain(IGNORED_LINE);
      expect(result.stderr).not.toContain("Untested mutant");
    },
    TIMEOUT,
  );

  it(
    "ignores a leftover mutation-gate.json without a report and keeps the nothing-to-check line",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });

      const result = runGateWithoutReport();

      expect(result.status).toBe(0);
      expect(result.stdout).toBe(LIGHT_EMPTY);
      expect(result.stderr).toContain(IGNORED_LINE);
    },
    TIMEOUT,
  );

  it(
    "does not print the ignored-list line when there is no mutation-gate.json",
    () => {
      const result = runGateWithoutReport();

      expect(result.stderr).toBe("");
    },
    TIMEOUT,
  );

  it(
    "does not read an invalid leftover mutation-gate.json",
    () => {
      writeJson("mutation-gate.json", { critical: "src/" });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(0);
      expect(result.stderr).not.toContain("Invalid mutation-gate.json");
    },
    TIMEOUT,
  );

  it(
    "still reports an invalid mutation-gate.project.json",
    () => {
      writeJson("mutation-gate.project.json", { critical: "src/" });

      const result = runGate(projectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Invalid mutation-gate.project.json: ");
    },
    TIMEOUT,
  );
});

describe("scripts/mutation-gate.ts run from a package directory of the GatoJS repository", () => {
  const PACKAGE = "packages/pkg";
  const SURVIVOR_LINE =
    "Untested mutant in a critical file: src/manifest/x.ts:2 ConditionalExpression „a > 0” → „true” (Survived)";

  const packageReport = {
    files: {
      "src/manifest/x.ts": { source: SOURCE, mutants: [survivingCondition] },
    },
  };

  const packageAllowed = {
    file: "src/manifest/x.ts",
    mutator: "ConditionalExpression",
    original: "a > 0",
    replacement: "true",
    reason: "covered by the package suite",
  };

  const packageDir = () => path.join(workDir, PACKAGE);

  const writePackageJson = (name: string, value: unknown) => {
    writeReportAt(`${PACKAGE}/${name}`, value);
  };

  const runInPackage = (...args: string[]) => {
    const result = spawnSync(tsx, [script, ...args], {
      cwd: packageDir(),
      encoding: "utf8",
      timeout: TIMEOUT,
    });
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };

  beforeEach(() => {
    spawnSync("git", ["init", "-q", "-b", "main"], { cwd: workDir });
    writeJson("mutation-gate.json", { critical: [], allowed: [] });
    writePackageJson("package.json", { name: "pkg" });
  });

  it(
    "exits 1 for a surviving mutant in a file critical in the package's mutation-gate.json",
    () => {
      writePackageJson("mutation-gate.json", {
        critical: ["src/manifest/"],
        allowed: [],
      });
      writePackageJson("report.json", packageReport);

      const result = runInPackage(path.join(packageDir(), "report.json"));

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(SURVIVOR_LINE);
    },
    TIMEOUT,
  );

  it(
    "reads the default reports of the package and exits 1 for a survivor",
    () => {
      writePackageJson("mutation-gate.json", {
        critical: ["src/manifest/"],
        allowed: [],
      });
      writePackageJson("reports/mutation-task/mutation.json", packageReport);

      const result = runInPackage();

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(SURVIVOR_LINE);
    },
    TIMEOUT,
  );

  it(
    "passes with the OK line when the package's mutation-gate.json allows the survivor",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/manifest/"],
        allowed: [],
      });
      writePackageJson("mutation-gate.json", {
        critical: ["src/manifest/"],
        allowed: [packageAllowed],
      });
      writePackageJson("report.json", packageReport);
      const reportPath = path.join(packageDir(), "report.json");

      const result = runInPackage(reportPath);

      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toBe(
        `Mutation gate: OK (reports: ${reportPath}).\n`,
      );
    },
    TIMEOUT,
  );

  it(
    "does not treat the package as a light-mode project",
    () => {
      writePackageJson("mutation-gate.json", {
        critical: ["src/manifest/"],
        allowed: [],
      });
      writePackageJson("report.json", packageReport);

      const result = runInPackage(path.join(packageDir(), "report.json"));

      expect(result.stdout).not.toContain("task mode: light");
      expect(result.stdout).not.toContain("nothing to check");
      expect(result.stderr).not.toContain("is ignored in a project");
    },
    TIMEOUT,
  );

  it(
    "still exits 1 from the repository root of a git repository",
    () => {
      writeJson("mutation-gate.json", {
        critical: ["src/shared/lib/auth/"],
        allowed: [],
      });

      const result = runGate(gatoAndProjectFileReport);

      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "Untested mutant in a critical file: src/shared/lib/auth/x.ts:2 ConditionalExpression „a > 0” → „true” (Survived)",
      );
    },
    TIMEOUT,
  );
});

describe("scripts/mutation-gate.ts in a project in a subfolder of a git repository", () => {
  const frontendDir = () => path.join(workDir, "frontend");

  const runInFrontend = () => {
    const result = spawnSync(tsx, [script], {
      cwd: frontendDir(),
      encoding: "utf8",
      timeout: TIMEOUT,
    });
    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  };

  beforeEach(() => {
    makeProject();
    spawnSync("git", ["init", "-q", "-b", "main"], { cwd: workDir });
    writeReportAt("frontend/mutation-gate.project.json", {
      critical: ["src/a.ts"],
      allowed: [],
    });
  });

  it(
    "reads the strict task mode of the project folder and fails without a report",
    () => {
      writeReportAt("frontend/package.json", { name: "frontend" });
      fs.writeFileSync(
        path.join(frontendDir(), "AGENTS.project.md"),
        "# Project\n\nTask mode: strict\n",
      );

      const result = runInFrontend();

      expect(result.stderr).toBe(
        "No mutation report. Run npm run test:mutation:task -- <files> or npm run test:mutation first.\n",
      );
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
    },
    TIMEOUT,
  );

  it(
    "ignores a strict task mode set only at the repository root, outside the project",
    () => {
      writeReportAt("frontend/package.json", { name: "frontend" });
      writeAgentsProject("# Repository\n\nTask mode: strict\n");

      const result = runInFrontend();

      expect(result.stdout).toBe(
        "Mutation gate: no mutation report (task mode: light); run npm run test:mutation:task -- <files> to check src/a.ts.\n",
      );
      expect(result.status).toBe(0);
      expect(result.stderr).toBe("");
    },
    TIMEOUT,
  );
});
