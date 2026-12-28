// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const workflowPath = path.join(repoRoot, ".github/workflows/gatojs.yml");
const scriptPath = path.join(repoRoot, "scripts/gato/ci/scaffold-smoke.sh");
const fixtureRelative =
  "scripts/gato/ci/scaffold-fixture/notes-isolation.integration.test.ts";
const fixturePath = path.join(repoRoot, fixtureRelative);
const copiedFixture =
  "src/features/notes/services/__tests__/notes-isolation.integration.test.ts";

const archiveFixtureRelative =
  "scripts/gato/ci/scaffold-fixture/shop-archive.integration.test.ts";
const archiveFixturePath = path.join(repoRoot, archiveFixtureRelative);
const copiedArchiveFixture =
  "src/features/shop/services/__tests__/shop-archive.integration.test.ts";

const transitionFixtureRelative =
  "scripts/gato/ci/scaffold-fixture/invoice-transition.integration.test.ts";
const transitionFixturePath = path.join(repoRoot, transitionFixtureRelative);
const copiedTransitionFixture =
  "src/features/invoices/services/__tests__/invoice-transition.integration.test.ts";

interface Step {
  name?: string;
  if?: string;
  run?: string;
  "working-directory"?: string;
  "continue-on-error"?: unknown;
}

interface Combo {
  name?: string;
  modules?: string;
}

interface Job {
  strategy?: { matrix?: { combo?: Combo[] } };
  steps?: Step[];
}

interface TestProject {
  test: { name: string; include: string[]; exclude: string[] };
}

const jobs = (
  parse(readFileSync(workflowPath, "utf8")) as { jobs: Record<string, Job> }
).jobs;
const assembleSteps: Step[] = jobs.assemble?.steps ?? [];

function stepIndex(name: string): number {
  return assembleSteps.findIndex((step) => step.name === name);
}

function scaffoldStep(): Step | undefined {
  return assembleSteps.find((step) => step.name === "Scaffold every kind");
}

function readScript(): string {
  return existsSync(scriptPath) ? readFileSync(scriptPath, "utf8") : "";
}

function scriptLines(): string[] {
  return readScript()
    .split("\n")
    .map((line) => line.trim());
}

function lastLineIndex(line: string): number {
  return scriptLines().lastIndexOf(line);
}

const EIGHT_COMMAND_LINES = [
  "npm run gato -- new feature notes",
  "npm run gato -- new model notes Note",
  "npm run gato -- new query notes list-notes",
  "npm run gato -- new query notes get-note --kind get",
  "npm run gato -- new command notes create-note",
  "npm run gato -- new command notes delete-note --kind delete",
  "npm run gato -- new command notes archive-notes --kind custom",
  "npm run gato -- new page notes 'notes/[id]' --query get-note",
];

const UPDATE_COMMAND_LINE =
  "npm run gato -- new command notes rename-note --kind update";

const TOOL_COMMAND_LINES = [
  "npm run gato -- new mcp-tool notes list",
  "npm run gato -- new mcp-tool notes get --kind get",
  "npm run gato -- new mcp-tool notes find --query get-note",
];

const ARCHIVE_COMMAND_LINES = [
  "npm run gato -- new feature shop",
  "npm run gato -- new model shop Order --archivable --archive-reason",
  "npm run gato -- new command shop delete-order --kind delete",
  "npm run gato -- new command shop archive-order --kind archive --reason required",
  "npm run gato -- new command shop restore-order --kind restore",
];

const WORKFLOW_COMMAND_LINES = [
  'npm run gato -- add workflows --source "$GITHUB_WORKSPACE"',
  "npm run gato -- new feature invoices",
  "npm run gato -- new model invoices Invoice",
  "npm run gato -- new command invoices create-invoice",
  "npm run gato -- new workflow invoices invoice",
];

describe("gatojs.yml Assemble job: Scaffold every kind", () => {
  it("has exactly one step named Scaffold every kind", () => {
    expect(
      assembleSteps.filter((step) => step.name === "Scaffold every kind"),
    ).toHaveLength(1);
  });

  it("runs the step only in the core combo", () => {
    expect(scaffoldStep()?.if).toBe("matrix.combo.name == 'core'");
  });

  it("matches exactly one combo of the matrix with its condition, the core one with no modules", () => {
    const condition = /^matrix\.combo\.name == '([^']+)'$/.exec(
      scaffoldStep()?.if ?? "",
    );
    const matching = (jobs.assemble?.strategy?.matrix?.combo ?? []).filter(
      (combo) => combo.name === condition?.[1],
    );

    expect(matching).toEqual([{ name: "core", modules: "" }]);
  });

  it("runs the smoke script from the checked-out repository with bash", () => {
    expect(scaffoldStep()?.run?.trim()).toBe(
      'bash "$GITHUB_WORKSPACE/scripts/gato/ci/scaffold-smoke.sh"',
    );
  });

  it("runs in the created project", () => {
    expect(scaffoldStep()?.["working-directory"]).toBe(
      "${{ runner.temp }}/matrix-app",
    );
  });

  it("does not continue on error", () => {
    expect(scaffoldStep()).toBeDefined();
    expect(scaffoldStep()?.["continue-on-error"]).toBeUndefined();
  });

  it("comes after No placeholders left in the project", () => {
    const placeholders = stepIndex("No placeholders left in the project");

    expect(placeholders).toBeGreaterThanOrEqual(0);
    expect(stepIndex("Scaffold every kind")).toBeGreaterThan(placeholders);
  });

  it("comes before Validate schema, so migrate, generate diff, verify and integration run on the scaffold", () => {
    const scaffold = stepIndex("Scaffold every kind");

    expect(scaffold).toBeGreaterThanOrEqual(0);
    expect(scaffold).toBeLessThan(stepIndex("Validate schema"));
    expect(scaffold).toBeLessThan(stepIndex("Migrate"));
    expect(scaffold).toBeLessThan(stepIndex("Generated files are up to date"));
    expect(scaffold).toBeLessThan(stepIndex("Verify project"));
    expect(scaffold).toBeLessThan(stepIndex("Integration tests"));
  });

  it("is the only step in the workflow that runs scaffold-smoke.sh", () => {
    const runners = Object.entries(jobs).flatMap(([jobId, job]) =>
      (job.steps ?? [])
        .filter((step) => (step.run ?? "").includes("scaffold-smoke.sh"))
        .map((step) => `${jobId}: ${step.name}`),
    );

    expect(runners).toEqual(["assemble: Scaffold every kind"]);
  });
});

describe("scaffold-smoke.sh text", () => {
  it("exists", () => {
    expect(existsSync(scriptPath)).toBe(true);
  });

  it("starts with the env bash shebang", () => {
    expect(readScript().startsWith("#!/usr/bin/env bash\n")).toBe(true);
  });

  it("has set -euo pipefail as its first command line", () => {
    const firstCommand = scriptLines()
      .slice(1)
      .find((line) => line !== "" && !line.startsWith("#"));

    expect(firstCommand).toBe("set -euo pipefail");
  });

  it.each(EIGHT_COMMAND_LINES)("has the line %s", (line) => {
    expect(scriptLines()).toContain(line);
  });

  it("runs the eight gato new lines in the order of the plan", () => {
    const positions = EIGHT_COMMAND_LINES.map((line) =>
      scriptLines().indexOf(line),
    );

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it("has the update command line", () => {
    expect(scriptLines()).toContain(UPDATE_COMMAND_LINE);
  });

  it("runs the update command after the eighth gato new line and before npx prisma generate", () => {
    const eighth = scriptLines().indexOf(
      "npm run gato -- new page notes 'notes/[id]' --query get-note",
    );
    const update = scriptLines().indexOf(UPDATE_COMMAND_LINE);

    expect(update).toBeGreaterThan(eighth);
    expect(update).toBeLessThan(lastLineIndex("npx prisma generate"));
  });

  it("has the three mcp-tool lines in order, after the update command and before npx prisma generate", () => {
    const positions = TOOL_COMMAND_LINES.map((line) =>
      scriptLines().indexOf(line),
    );

    expect(positions[0]).toBeGreaterThan(
      scriptLines().indexOf(UPDATE_COMMAND_LINE),
    );
    expect(positions[1]).toBeGreaterThan(positions[0]);
    expect(positions[2]).toBeGreaterThan(positions[1]);
    expect(positions[2]).toBeLessThan(lastLineIndex("npx prisma generate"));
  });

  it("has the archivable model with its three commands in order, after the mcp-tool lines and before npx prisma generate", () => {
    const positions = ARCHIVE_COMMAND_LINES.map((line) =>
      scriptLines().indexOf(line),
    );

    expect(positions[0]).toBeGreaterThan(
      scriptLines().indexOf(
        "npm run gato -- new mcp-tool notes find --query get-note",
      ),
    );
    expect(positions[1]).toBeGreaterThan(positions[0]);
    expect(positions[2]).toBeGreaterThan(positions[1]);
    expect(positions[3]).toBeGreaterThan(positions[2]);
    expect(positions[4]).toBeGreaterThan(positions[3]);
    expect(positions[4]).toBeLessThan(lastLineIndex("npx prisma generate"));
  });

  it("adds the module workflows, then a feature with a model, a command and a workflow, after the archive commands and before npx prisma generate", () => {
    const positions = WORKFLOW_COMMAND_LINES.map((line) =>
      scriptLines().indexOf(line),
    );

    expect(positions[0]).toBeGreaterThan(
      scriptLines().indexOf(
        "npm run gato -- new command shop restore-order --kind restore",
      ),
    );
    expect(positions[1]).toBeGreaterThan(positions[0]);
    expect(positions[2]).toBeGreaterThan(positions[1]);
    expect(positions[3]).toBeGreaterThan(positions[2]);
    expect(positions[4]).toBeGreaterThan(positions[3]);
    expect(positions[4]).toBeLessThan(lastLineIndex("npx prisma generate"));
  });

  it("does not dry-run a command named rename-note, which the update line already created", () => {
    expect(readScript()).not.toContain("rename-note --kind custom");
  });

  it("runs npx prisma generate after the eighth gato new line", () => {
    const eighth = scriptLines().indexOf(
      "npm run gato -- new page notes 'notes/[id]' --query get-note",
    );

    expect(eighth).toBeGreaterThanOrEqual(0);
    expect(lastLineIndex("npx prisma generate")).toBeGreaterThan(eighth);
  });

  it("stages with git add -A after npx prisma generate", () => {
    const generate = lastLineIndex("npx prisma generate");

    expect(generate).toBeGreaterThanOrEqual(0);
    expect(lastLineIndex("git add -A")).toBeGreaterThan(generate);
  });

  it.each(["Gato Project", "gato-project", "gato_project"])(
    "does not contain the placeholder %s",
    (placeholder) => {
      expect(existsSync(scriptPath)).toBe(true);
      expect(readScript()).not.toContain(placeholder);
    },
  );
});

describe("scaffold-fixture notes isolation test", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const fixture = existsSync(fixturePath)
    ? readFileSync(fixturePath, "utf8")
    : "";

  it("exists", () => {
    expect(existsSync(fixturePath)).toBe(true);
  });

  it.each([
    ["listNotesQuery", "@/features/notes/services/queries/list-notes-query"],
    ["getNoteQuery", "@/features/notes/services/queries/get-note-query"],
    [
      "createNoteCommand",
      "@/features/notes/services/commands/create-note-command",
    ],
    [
      "deleteNoteCommand",
      "@/features/notes/services/commands/delete-note-command",
    ],
    ["mcpTools", "@/features/notes/mcp-tools"],
  ])("imports %s from %s", (name, specifier) => {
    const imports = new RegExp(
      `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"${specifier.replace(/[/.]/g, "\\$&")}"`,
    );

    expect(fixture).toMatch(imports);
  });

  it("expects the not-found code of the delete command for another organization's note", () => {
    expect(fixture).toContain('"notes.delete-note-not-found"');
  });

  it.each(["Gato Project", "gato-project", "gato_project"])(
    "does not contain the placeholder %s",
    (placeholder) => {
      expect(fixture).not.toBe("");
      expect(fixture).not.toContain(placeholder);
    },
  );

  it("has no comments other than WHY lines and tool directives", () => {
    const comments = fixture
      .split("\n")
      .map((line) => line.trim())
      .filter(
        (line) =>
          (line.startsWith("//") || line.startsWith("/*")) &&
          !line.startsWith("// WHY:") &&
          !line.startsWith("// @vitest-environment") &&
          !line.startsWith("// @ts-expect-error") &&
          !line.startsWith("// eslint-disable"),
      );

    expect(fixture).not.toBe("");
    expect(comments).toEqual([]);
  });

  it.each([fixtureRelative, archiveFixtureRelative, transitionFixtureRelative])(
    "%s is not collected by the repository's own integration run",
    async (relative) => {
      vi.stubEnv(
        "INTEGRATION_DATABASE_URL",
        "postgresql://127.0.0.1:1/shop_test",
      );
      vi.stubEnv("INTEGRATION_REDIS_URL", "redis://127.0.0.1:1/15");
      const { default: loadConfig } =
        await import("../../../vitest.integration.config");
      const config = await loadConfig({ command: "serve", mode: "test" });
      const projects = (config.test?.projects ?? []) as TestProject[];
      const matchesFixture = (pattern: string) =>
        path.posix.matchesGlob(relative, pattern);
      const collecting = projects.filter(
        ({ test }) =>
          test.include.some(matchesFixture) &&
          !test.exclude.some(matchesFixture),
      );

      expect(existsSync(path.join(repoRoot, relative))).toBe(true);
      expect(projects.map(({ test }) => test.name)).toEqual([
        "integration",
        "integration-alone",
      ]);
      expect(collecting.map(({ test }) => test.name)).toEqual([]);
    },
    20_000,
  );
});

describe("scaffold-fixture shop archive test", () => {
  const fixture = readFileSync(archiveFixturePath, "utf8");

  it.each([
    "@/features/shop/services/commands/archive-order-command",
    "@/features/shop/services/commands/delete-order-command",
    "@/features/shop/services/commands/restore-order-command",
  ])("imports %s", (specifier) => {
    expect(fixture).toContain(`from "${specifier}";`);
  });

  it.each(["Gato Project", "gato-project", "gato_project"])(
    "does not contain the placeholder %s",
    (placeholder) => {
      expect(fixture).not.toContain(placeholder);
    },
  );
});

describe("scaffold-fixture invoice transition test", () => {
  const fixture = readFileSync(transitionFixturePath, "utf8");

  it("imports the generated command", () => {
    expect(fixture).toContain(
      'from "@/features/invoices/services/commands/transition-invoice-command";',
    );
  });

  it.each(["Gato Project", "gato-project", "gato_project"])(
    "does not contain the placeholder %s",
    (placeholder) => {
      expect(fixture).not.toContain(placeholder);
    },
  );
});

describe("packages/gato-cli mutation gate", () => {
  it("lists src/scaffold/ as critical", () => {
    const gate = JSON.parse(
      readFileSync(
        path.join(repoRoot, "packages/gato-cli/mutation-gate.json"),
        "utf8",
      ),
    ) as { critical: string[] };

    expect(gate.critical).toContain("src/scaffold/");
  });
});

const FAKE_GATO = `import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_LOG, JSON.stringify(["gato", ...args]) + "\\n");
if (args[0] !== "new") process.exit(0);

const valued = new Set(["--kind", "--query", "--icon", "--permission", "--reason"]);
const positionals = [];
for (let index = 1; index < args.length; index += 1) {
  if (valued.has(args[index])) { index += 1; continue; }
  if (args[index].startsWith("--")) continue;
  positionals.push(args[index]);
}
const key = positionals.join(" ");
const dryRun = args.includes("--dry-run");
const json = args.includes("--json");
const statePath = process.env.FAKE_STATE;
const created = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : [];

function write(relative, content) {
  mkdirSync(path.dirname(relative), { recursive: true });
  writeFileSync(relative, content);
}

function refuse(problem) {
  if (process.env.FAKE_GATO_REFUSAL_WRITES === "1") write("stray-" + created.length + ".txt", "stray\\n");
  if (json) console.log(JSON.stringify({ ok: false, problems: [problem] }, null, 2));
  else console.error(problem);
  process.exit(1);
}

if (process.env.FAKE_GATO_FAIL_KEY === key) refuse("forced failure: " + key);
if (positionals[0] !== "feature" && !created.includes("feature " + positionals[1])) refuse("feature " + positionals[1] + " does not exist");
if (created.includes(key) && process.env.FAKE_GATO_ACCEPT_DUPLICATE_KEY !== key) refuse(key + " already exists");

const [kind, feature, name] = positionals;
const targets = {
  feature: ["src/features/" + feature + "/module.ts", "src/app/[locale]/(app)/" + feature + "/page.tsx"],
  model: ["prisma/schema/" + feature + ".prisma"],
  query: ["src/features/" + feature + "/services/queries/" + name + "-query.ts"],
  command: ["src/features/" + feature + "/services/commands/" + name + "-command.ts"],
  page: ["src/app/[locale]/(app)/" + name + "/page.tsx"],
  "mcp-tool": ["src/features/" + feature + "/mcp-tools.ts"],
  workflow: ["src/features/" + feature + "/" + name + "-workflow.ts", "src/features/" + feature + "/__tests__/" + name + "-workflow.test.ts"],
}[kind] ?? [];

if (dryRun) {
  if (process.env.FAKE_GATO_DRY_RUN_WRITES === "1") write("src/features/" + feature + "/dry-run.txt", "dry\\n");
  const report = { ok: process.env.FAKE_GATO_DRY_RUN_OK !== "false", dryRun: true, created: targets, updated: [], skipped: [], toTranslate: [], nextSteps: [], tests: [] };
  if (json) console.log(JSON.stringify(report, null, 2));
  else console.log("Would create " + targets.join(", "));
  process.exit(0);
}

for (const target of targets) write(target, "export {};\\n");
if (kind === "feature") {
  const state = JSON.parse(readFileSync(".gato/state.json", "utf8"));
  state.projectModules[feature] = { manifest: { name: feature } };
  writeFileSync(".gato/state.json", JSON.stringify(state, null, 2) + "\\n");
}
created.push(key);
writeFileSync(statePath, JSON.stringify(created));
console.log("Created " + targets.join(", "));
`;

const FAKE_NPM = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");

const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_LOG, JSON.stringify(["npm", ...args]) + "\\n");
if (args[0] !== "run" && args[0] !== "run-script") process.exit(0);

let silent = false;
const rest = [];
for (let index = 1; index < args.length; index += 1) {
  const arg = args[index];
  if (rest.length === 0 && (arg === "--silent" || arg === "-s" || arg === "--loglevel=silent")) { silent = true; continue; }
  if (rest.length === 0 && arg === "--loglevel") { silent = args[index + 1] === "silent"; index += 1; continue; }
  rest.push(arg);
}
const [script, ...scriptArgs] = rest;
if (script !== "gato") process.exit(0);
const gatoArgs = scriptArgs[0] === "--" ? scriptArgs.slice(1) : scriptArgs;
if (!silent) process.stdout.write("\\n> app@0.1.0 gato\\n> node .gato/bin/gato.mjs " + gatoArgs.join(" ") + "\\n\\n");
const result = spawnSync(process.execPath, [".gato/bin/gato.mjs", ...gatoArgs], { stdio: "inherit" });
process.exit(result.status ?? 1);
`;

const FAKE_NPX = `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");

const args = process.argv.slice(2);
const tool = args.filter((arg) => arg !== "--no-install" && arg !== "--no" && arg !== "--yes" && arg !== "-y");
appendFileSync(process.env.FAKE_LOG, JSON.stringify(["npx", ...tool]) + "\\n");
if (tool[0] === "prettier" && process.env.FAKE_PRETTIER_FAIL === "1") {
  console.error("[warn] Code style issues found");
  process.exit(1);
}
process.exit(0);
`;

function fakeGit(realGit: string): string {
  return `#!/usr/bin/env node
const { appendFileSync } = require("node:fs");
const { spawnSync } = require("node:child_process");

const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_LOG, JSON.stringify(["git", ...args]) + "\\n");
const result = spawnSync(${JSON.stringify(realGit)}, args, { stdio: "inherit" });
process.exit(result.status ?? 1);
`;
}

describe("scaffold-smoke.sh run in a project with a stubbed CLI", () => {
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const gitEnv = {
    GIT_AUTHOR_NAME: "Tester",
    GIT_AUTHOR_EMAIL: "tester@example.com",
    GIT_COMMITTER_NAME: "Tester",
    GIT_COMMITTER_EMAIL: "tester@example.com",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
  };
  let sandbox = "";

  afterEach(() => {
    if (sandbox) {
      rmSync(sandbox, { recursive: true, force: true });
      sandbox = "";
    }
  });

  function git(cwd: string, ...args: string[]): string {
    return execFileSync(realGit, args, {
      cwd,
      env: { ...process.env, ...gitEnv },
      encoding: "utf8",
    }).trim();
  }

  function writeExecutable(file: string, content: string) {
    writeFileSync(file, content);
    chmodSync(file, 0o755);
  }

  function createProject(): { project: string; bin: string; log: string } {
    sandbox = mkdtempSync(path.join(os.tmpdir(), "scaffold-smoke-"));
    const project = path.join(sandbox, "matrix-app");
    const bin = path.join(sandbox, "bin");
    mkdirSync(path.join(project, ".gato/bin"), { recursive: true });
    mkdirSync(bin);
    writeFileSync(
      path.join(project, ".gato/state.json"),
      '{\n  "projectModules": {}\n}\n',
    );
    writeFileSync(path.join(project, ".gato/bin/gato.mjs"), FAKE_GATO);
    writeFileSync(
      path.join(project, "package.json"),
      '{\n  "name": "app",\n  "version": "0.1.0"\n}\n',
    );
    writeExecutable(path.join(bin, "npm"), FAKE_NPM);
    writeExecutable(path.join(bin, "npx"), FAKE_NPX);
    writeExecutable(path.join(bin, "git"), fakeGit(realGit));
    git(project, "init", "-q", "-b", "main");
    git(project, "add", "-A");
    git(project, "commit", "-q", "--no-verify", "-m", "chore: created project");
    return { project, bin, log: path.join(sandbox, "calls.log") };
  }

  function runSmoke(faults: Record<string, string> = {}) {
    const { project, bin, log } = createProject();
    const result = spawnSync("bash", [scriptPath], {
      cwd: project,
      env: {
        ...process.env,
        ...gitEnv,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        GITHUB_WORKSPACE: repoRoot,
        FAKE_LOG: log,
        FAKE_STATE: path.join(sandbox, "created.json"),
        ...faults,
      },
      encoding: "utf8",
      timeout: 60_000,
    });
    const calls: string[][] = existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => JSON.parse(line) as string[])
      : [];
    return { project, status: result.status, calls };
  }

  function indexOfCall(calls: string[][], call: string[]): number {
    return calls.findIndex(
      (entry) => JSON.stringify(entry) === JSON.stringify(call),
    );
  }

  function lastIndexOfCall(calls: string[][], call: string[]): number {
    return calls.findLastIndex(
      (entry) => JSON.stringify(entry) === JSON.stringify(call),
    );
  }

  function gatoNewCalls(calls: string[][]): string[][] {
    return calls
      .filter((entry) => entry[0] === "gato" && entry[1] === "new")
      .map((entry) => entry.slice(1));
  }

  function ranTheEight(calls: string[][]): boolean {
    return (
      indexOfCall(calls, [
        "gato",
        "new",
        "page",
        "notes",
        "notes/[id]",
        "--query",
        "get-note",
      ]) >= 0
    );
  }

  it("exits 0 when every gato new command behaves as the plan says", () => {
    expect(runSmoke().status).toBe(0);
  }, 90_000);

  it("runs the eight gato new commands first, in this order", () => {
    const { calls } = runSmoke();

    expect(gatoNewCalls(calls).slice(0, 8)).toEqual([
      ["new", "feature", "notes"],
      ["new", "model", "notes", "Note"],
      ["new", "query", "notes", "list-notes"],
      ["new", "query", "notes", "get-note", "--kind", "get"],
      ["new", "command", "notes", "create-note"],
      ["new", "command", "notes", "delete-note", "--kind", "delete"],
      ["new", "command", "notes", "archive-notes", "--kind", "custom"],
      ["new", "page", "notes", "notes/[id]", "--query", "get-note"],
    ]);
  }, 90_000);

  it("runs the update command ninth, right after the eight", () => {
    const { calls } = runSmoke();

    expect(gatoNewCalls(calls)[8]).toEqual([
      "new",
      "command",
      "notes",
      "rename-note",
      "--kind",
      "update",
    ]);
  }, 90_000);

  it("runs the mcp-tool commands next: two with a new query, one on an existing query", () => {
    const { calls } = runSmoke();

    expect(gatoNewCalls(calls).slice(9, 12)).toEqual([
      ["new", "mcp-tool", "notes", "list"],
      ["new", "mcp-tool", "notes", "get", "--kind", "get"],
      ["new", "mcp-tool", "notes", "find", "--query", "get-note"],
    ]);
  }, 90_000);

  it("runs the archivable model with its delete, archive and restore commands next", () => {
    const { calls } = runSmoke();

    expect(gatoNewCalls(calls).slice(12, 17)).toEqual([
      ["new", "feature", "shop"],
      ["new", "model", "shop", "Order", "--archivable", "--archive-reason"],
      ["new", "command", "shop", "delete-order", "--kind", "delete"],
      [
        "new",
        "command",
        "shop",
        "archive-order",
        "--kind",
        "archive",
        "--reason",
        "required",
      ],
      ["new", "command", "shop", "restore-order", "--kind", "restore"],
    ]);
  }, 90_000);

  it("adds the module workflows and runs the feature, model, command and workflow last", () => {
    const { calls } = runSmoke();

    expect(gatoNewCalls(calls).slice(17, 21)).toEqual([
      ["new", "feature", "invoices"],
      ["new", "model", "invoices", "Invoice"],
      ["new", "command", "invoices", "create-invoice"],
      ["new", "workflow", "invoices", "invoice"],
    ]);
    const added = indexOfCall(calls, [
      "gato",
      "add",
      "workflows",
      "--source",
      repoRoot,
    ]);
    expect(added).toBeGreaterThanOrEqual(0);
    expect(added).toBeLessThan(
      indexOfCall(calls, ["gato", "new", "feature", "invoices"]),
    );
  }, 90_000);

  it("runs the refusal checks and the dry-run JSON check after the twelve commands", () => {
    const { calls } = runSmoke();

    expect(gatoNewCalls(calls).slice(12)).toEqual(
      expect.arrayContaining([
        ["new", "feature", "notes"],
        ["new", "query", "notes", "list-notes", "--dry-run"],
        ["new", "workflow", "invoices", "invoice"],
        [
          "new",
          "command",
          "notes",
          "tag-note",
          "--kind",
          "custom",
          "--dry-run",
          "--json",
        ],
      ]),
    );
  }, 90_000);

  it("runs npx prisma generate after the eighth gato new command", () => {
    const { calls } = runSmoke();
    const eighth = indexOfCall(calls, [
      "gato",
      "new",
      "page",
      "notes",
      "notes/[id]",
      "--query",
      "get-note",
    ]);

    expect(eighth).toBeGreaterThanOrEqual(0);
    expect(
      lastIndexOfCall(calls, ["npx", "prisma", "generate"]),
    ).toBeGreaterThan(eighth);
  }, 90_000);

  it("checks formatting of the feature and its pages with prettier", () => {
    const { calls } = runSmoke();

    expect(
      indexOfCall(calls, [
        "npx",
        "prettier",
        "--check",
        "src/features/notes",
        "src/app/[locale]/(app)/notes",
      ]),
    ).toBeGreaterThanOrEqual(0);
  }, 90_000);

  it("checks formatting of the archivable feature and its pages with prettier", () => {
    const { calls } = runSmoke();
    const checked = calls
      .filter(([tool, name]) => tool === "npx" && name === "prettier")
      .flat();

    expect(checked).toContain("src/features/shop");
    expect(checked).toContain("src/app/[locale]/(app)/shop");
  }, 90_000);

  it("checks formatting of the feature with a workflow and its pages with prettier", () => {
    const { calls } = runSmoke();
    const checked = calls
      .filter(([tool, name]) => tool === "npx" && name === "prettier")
      .flat();

    expect(checked).toContain("src/features/invoices");
    expect(checked).toContain("src/app/[locale]/(app)/invoices");
  }, 90_000);

  it("runs git add -A after npx prisma generate", () => {
    const { calls } = runSmoke();
    const generate = lastIndexOfCall(calls, ["npx", "prisma", "generate"]);

    expect(generate).toBeGreaterThanOrEqual(0);
    expect(lastIndexOfCall(calls, ["git", "add", "-A"])).toBeGreaterThan(
      generate,
    );
  }, 90_000);

  it("copies the isolation fixture into the notes feature unchanged", () => {
    const { project } = runSmoke();

    expect(readFileSync(path.join(project, copiedFixture), "utf8")).toBe(
      readFileSync(fixturePath, "utf8"),
    );
  }, 90_000);

  it("copies the archive fixture into the shop feature unchanged", () => {
    const { project } = runSmoke();

    expect(existsSync(path.join(project, copiedArchiveFixture))).toBe(true);
    expect(readFileSync(path.join(project, copiedArchiveFixture), "utf8")).toBe(
      readFileSync(archiveFixturePath, "utf8"),
    );
  }, 90_000);

  it("copies the transition fixture into the invoices feature unchanged", () => {
    const { project } = runSmoke();

    expect(existsSync(path.join(project, copiedTransitionFixture))).toBe(true);
    expect(
      readFileSync(path.join(project, copiedTransitionFixture), "utf8"),
    ).toBe(readFileSync(transitionFixturePath, "utf8"));
  }, 90_000);

  it("leaves the working tree equal to the index, so the job's git diff --exit-code passes", () => {
    const { project, status } = runSmoke();

    expect(status).toBe(0);
    expect(git(project, "diff", "--name-only")).toBe("");
    expect(git(project, "ls-files", "--others", "--exclude-standard")).toBe("");
  }, 90_000);

  it("stages the scaffold, the state edit and the fixture", () => {
    const { project } = runSmoke();

    expect(
      git(project, "diff", "--cached", "--name-only").split("\n").sort(),
    ).toEqual([
      ".gato/state.json",
      "prisma/schema/invoices.prisma",
      "prisma/schema/notes.prisma",
      "prisma/schema/shop.prisma",
      "src/app/[locale]/(app)/invoices/page.tsx",
      "src/app/[locale]/(app)/notes/[id]/page.tsx",
      "src/app/[locale]/(app)/notes/page.tsx",
      "src/app/[locale]/(app)/shop/page.tsx",
      "src/features/invoices/__tests__/invoice-workflow.test.ts",
      "src/features/invoices/invoice-workflow.ts",
      "src/features/invoices/module.ts",
      "src/features/invoices/services/__tests__/invoice-transition.integration.test.ts",
      "src/features/invoices/services/commands/create-invoice-command.ts",
      "src/features/notes/mcp-tools.ts",
      "src/features/notes/module.ts",
      "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
      "src/features/notes/services/commands/archive-notes-command.ts",
      "src/features/notes/services/commands/create-note-command.ts",
      "src/features/notes/services/commands/delete-note-command.ts",
      "src/features/notes/services/commands/rename-note-command.ts",
      "src/features/notes/services/queries/get-note-query.ts",
      "src/features/notes/services/queries/list-notes-query.ts",
      "src/features/shop/module.ts",
      "src/features/shop/services/__tests__/shop-archive.integration.test.ts",
      "src/features/shop/services/commands/archive-order-command.ts",
      "src/features/shop/services/commands/delete-order-command.ts",
      "src/features/shop/services/commands/restore-order-command.ts",
    ]);
  }, 90_000);

  it("fails and stops before prisma generate when one of the eight commands fails", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_FAIL_KEY: "command notes create-note",
    });

    expect(
      indexOfCall(calls, ["gato", "new", "command", "notes", "create-note"]),
    ).toBeGreaterThanOrEqual(0);
    expect(status).not.toBe(0);
    expect(indexOfCall(calls, ["npx", "prisma", "generate"])).toBe(-1);
  }, 90_000);

  it("fails and stops before prisma generate when the update command fails", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_FAIL_KEY: "command notes rename-note",
    });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
    expect(indexOfCall(calls, ["npx", "prisma", "generate"])).toBe(-1);
  }, 90_000);

  it("fails and stops before prisma generate when an mcp-tool command fails", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_FAIL_KEY: "mcp-tool notes find",
    });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
    expect(indexOfCall(calls, ["npx", "prisma", "generate"])).toBe(-1);
  }, 90_000);

  it("fails and stops before prisma generate when the archive command fails", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_FAIL_KEY: "command shop archive-order",
    });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
    expect(indexOfCall(calls, ["npx", "prisma", "generate"])).toBe(-1);
  }, 90_000);

  it("fails and stops before prisma generate when the workflow command fails", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_FAIL_KEY: "workflow invoices invoice",
    });

    expect(ranTheEight(calls)).toBe(true);
    expect(
      indexOfCall(calls, ["gato", "new", "workflow", "invoices", "invoice"]),
    ).toBeGreaterThanOrEqual(0);
    expect(status).not.toBe(0);
    expect(indexOfCall(calls, ["npx", "prisma", "generate"])).toBe(-1);
  }, 90_000);

  it("fails when a second new workflow invoices invoice is accepted", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_ACCEPT_DUPLICATE_KEY: "workflow invoices invoice",
    });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
  }, 90_000);

  it("fails when a second new feature notes is accepted", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_ACCEPT_DUPLICATE_KEY: "feature notes",
    });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
  }, 90_000);

  it("fails when new query notes list-notes --dry-run is accepted for an existing query", () => {
    const { status, calls } = runSmoke({
      FAKE_GATO_ACCEPT_DUPLICATE_KEY: "query notes list-notes",
    });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
  }, 90_000);

  it("fails when a refused command changes git status", () => {
    const { status, calls } = runSmoke({ FAKE_GATO_REFUSAL_WRITES: "1" });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
  }, 90_000);

  it("fails when the dry-run JSON report says ok is false", () => {
    const { status, calls } = runSmoke({ FAKE_GATO_DRY_RUN_OK: "false" });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
  }, 90_000);

  it("fails when the dry run writes a file", () => {
    const { status, calls } = runSmoke({ FAKE_GATO_DRY_RUN_WRITES: "1" });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
  }, 90_000);

  it("fails when prettier finds unformatted scaffold files", () => {
    const { status, calls } = runSmoke({ FAKE_PRETTIER_FAIL: "1" });

    expect(ranTheEight(calls)).toBe(true);
    expect(status).not.toBe(0);
  }, 90_000);
});
