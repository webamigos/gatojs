// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { rootWorkflow } from "../../../packages/gato-cli/src/generate/root-workflows";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

type Step = {
  id?: string;
  name?: string;
  env?: Record<string, unknown>;
  run?: string;
  if?: string;
  "working-directory"?: string;
  "continue-on-error"?: unknown;
};

type Job = {
  needs?: string | string[];
  if?: string;
  env?: Record<string, unknown>;
  outputs?: Record<string, string>;
  strategy?: { matrix?: { combo: { name: string; modules?: string }[] } };
  steps: Step[];
};

type Workflow = {
  env?: Record<string, unknown>;
  defaults?: { run?: { "working-directory"?: string } };
  jobs: Record<string, Job>;
};

function read(file: string): string {
  return readFileSync(path.join(repoRoot, file), "utf8");
}

function workflow(name: string): Workflow {
  return parse(read(`.github/workflows/${name}`)) as Workflow;
}

function rootCopyOf(name: string, project: string): Workflow {
  return parse(
    rootWorkflow(
      read(`.github/workflows/${name}`),
      `${project}/.github/workflows/${name}`,
      project,
    ),
  ) as Workflow;
}

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "project-tests-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("the test scripts of package.json", () => {
  const { scripts } = JSON.parse(read("package.json")) as {
    scripts: Record<string, string>;
  };

  it.each([
    ["test", "tsx scripts/run-tests.ts unit"],
    ["test:integration", "tsx scripts/run-tests.ts integration"],
    ["test:all", "vitest run"],
    ["test:integration:all", "vitest run -c vitest.integration.config.ts"],
  ])("%s is %s", (name, command) => {
    expect(scripts[name]).toBe(command);
  });

  it("verify runs the default tests, not all of them", () => {
    const commands = (scripts.verify ?? "").split(" && ");

    expect(commands).toContain("npm test");
    expect(commands).not.toContain("npm run test:all");
  });
});

describe("GATO_ALL_TESTS in the shipped ci.yml", () => {
  it.each([
    ["verify", "npm run verify"],
    ["integration", "npm run test:integration"],
  ])("%s takes it from the changes job", (name, command) => {
    const { env, jobs } = workflow("ci.yml");
    const job = jobs[name];
    const step = job?.steps.find(({ run }) => run?.trim() === command);

    expect(step).toBeDefined();
    expect([job?.needs].flat()).toContain("changes");
    expect({ ...env, ...job?.env, ...step?.env }.GATO_ALL_TESTS).toBe(
      "${{ needs.changes.outputs.all_tests != 'false' }}",
    );
  });

  it("the shell of the changes job reads the event only from variables", () => {
    const scripts = (workflow("ci.yml").jobs.changes?.steps ?? []).flatMap(
      ({ run }) => run ?? [],
    );

    expect(scripts.join("\n")).toContain("all_tests=");
    expect(scripts.join("\n")).not.toContain("${{");
  });
});

const STATE = ".gato/state.json";
const ZERO_SHA = "0000000000000000000000000000000000000000";
const UNKNOWN_SHA = "1234567890123456789012345678901234567890";

function state(gatoVersion: string, defaultLocale = "en"): string {
  return `${JSON.stringify(
    {
      gatoVersion,
      defaultLocale,
      modules: { core: { version: "3.0.0", files: {} } },
    },
    null,
    2,
  )}\n`;
}

function git(...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd: path.join(root, "repo"), stdio: "pipe", encoding: "utf8" },
  ).trim();
}

function commit(files: Record<string, string>): string {
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, "repo", file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  git("add", "-A");
  git("commit", "-q", "-m", "change");
  return git("rev-parse", "HEAD");
}

function repository(files: Record<string, string> = {}): string {
  mkdirSync(path.join(root, "repo"));
  git("init", "-q", "-b", "main");
  const base = commit({
    "package-lock.json": '{ "lockfileVersion": 3 }\n',
    "src/a.ts": "export const a = 1;\n",
    [STATE]: state("1.0.0"),
    ...files,
  });
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  return base;
}

type Event = { name: "pull_request" | "push"; base?: string; before?: string };

function resolve(expression: unknown, event: Event): string {
  const known: Record<string, string> = {
    "${{ github.event_name }}": event.name,
    "${{ github.base_ref }}": event.base ?? "",
    "${{ github.event.before }}": event.before ?? "",
    "${{ github.sha }}": git("rev-parse", "HEAD"),
  };
  const text = String(expression);
  const value = text.includes("${{") ? known[text] : text;
  if (value === undefined) {
    throw new Error(`The test does not know the expression ${text}`);
  }
  return value;
}

function classify(event: Event, project?: string): Record<string, string> {
  const { env, defaults, jobs } =
    project === undefined ? workflow("ci.yml") : rootCopyOf("ci.yml", project);
  const workingDirectory = defaults?.run?.["working-directory"] ?? ".";
  const job = jobs.changes as Job;
  const temp = path.join(root, "runner-temp");
  mkdirSync(temp, { recursive: true });
  const outputs: Record<string, string> = {};
  for (const [index, step] of job.steps.entries()) {
    if (step.run === undefined) {
      continue;
    }
    const outputFile = path.join(root, `output-${index}`);
    writeFileSync(outputFile, "");
    const variables = Object.entries({ ...env, ...job.env, ...step.env }).map(
      ([name, value]) => [name, resolve(value, event)],
    );
    execFileSync("bash", ["-e", "-c", step.run], {
      cwd: path.join(root, "repo", workingDirectory),
      stdio: "pipe",
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH ?? "",
        HOME: root,
        GITHUB_OUTPUT: outputFile,
        RUNNER_TEMP: temp,
        ...Object.fromEntries(variables),
      },
    });
    for (const line of readFileSync(outputFile, "utf8").split("\n")) {
      const separator = line.indexOf("=");
      if (separator > 0) {
        outputs[
          `\${{ steps.${step.id}.outputs.${line.slice(0, separator)} }}`
        ] = line.slice(separator + 1);
      }
    }
  }
  return Object.fromEntries(
    Object.entries(job.outputs ?? {}).map(([name, expression]) => [
      name,
      outputs[expression] ?? "",
    ]),
  );
}

describe("all_tests of a pull request", () => {
  const event: Event = { name: "pull_request", base: "main" };

  it.each<[string, Record<string, string>, string, string]>([
    [
      "package-lock.json changed",
      { "package-lock.json": "{}\n" },
      "true",
      "false",
    ],
    ["gatoVersion changed", { [STATE]: state("1.1.0") }, "true", "false"],
    [
      "only another field of the state changed",
      { [STATE]: state("1.0.0", "pl") },
      "false",
      "false",
    ],
    [
      "only the version of a module changed",
      { [STATE]: state("1.0.0").replace("3.0.0", "3.1.0") },
      "false",
      "false",
    ],
    ["the state is broken", { [STATE]: "<<<<<<< ours\n" }, "true", "false"],
    ["only src changed", { "src/a.ts": "changed\n" }, "false", "false"],
    [
      "only a file with a similar name changed",
      { "docs-old/package-lock.json.md": "x\n" },
      "false",
      "false",
    ],
    ["only docs/ changed", { "docs/a.md": "# A\n" }, "false", "true"],
    [
      "docs/ and package-lock.json changed",
      { "docs/a.md": "# A\n", "package-lock.json": "{}\n" },
      "true",
      "false",
    ],
  ])("when %s", (_name, files, allTests, docsOnly) => {
    repository();
    git("checkout", "-q", "-b", "feature");
    commit(files);

    expect(classify(event)).toEqual({
      all_tests: allTests,
      docs_only: docsOnly,
    });
  });

  it("sees a change in an earlier commit of the pull request", () => {
    repository();
    git("checkout", "-q", "-b", "feature");
    commit({ "package-lock.json": "{}\n" });
    commit({ "src/a.ts": "changed\n" });

    expect(classify(event)).toEqual({ all_tests: "true", docs_only: "false" });
  });

  it("ignores an update that only the base branch got", () => {
    repository();
    git("checkout", "-q", "-b", "feature");
    commit({ "src/a.ts": "changed\n" });
    git("checkout", "-q", "main");
    commit({ "package-lock.json": "{}\n", [STATE]: state("1.1.0") });
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("merge", "-q", "--no-edit", "feature");

    expect(classify(event)).toEqual({ all_tests: "false", docs_only: "false" });
  });

  it("is true when the base had no state", () => {
    mkdirSync(path.join(root, "repo"));
    git("init", "-q", "-b", "main");
    commit({ "src/a.ts": "export const a = 1;\n" });
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("checkout", "-q", "-b", "feature");
    commit({ [STATE]: state("1.0.0") });

    expect(classify(event)).toEqual({ all_tests: "true", docs_only: "false" });
  });

  it("is true when the base branch cannot be found", () => {
    repository();
    git("checkout", "-q", "-b", "feature");
    commit({ "src/a.ts": "changed\n" });

    expect(classify({ ...event, base: "no-such-branch" })).toEqual({
      all_tests: "true",
      docs_only: "false",
    });
  });
});

describe("all_tests of a project whose base state is not JSON", () => {
  it("is true at the root of the repository", () => {
    repository({ [STATE]: "<<<<<<< ours\n" });
    git("checkout", "-q", "-b", "feature");
    commit({ [STATE]: state("1.0.0") });

    expect(classify({ name: "pull_request", base: "main" }).all_tests).toBe(
      "true",
    );
  });
});

function repositoryWithFrontend(files: Record<string, string> = {}): string {
  mkdirSync(path.join(root, "repo"));
  git("init", "-q", "-b", "main");
  const base = commit({
    "backend/a.py": "print(1)\n",
    "frontend/package-lock.json": '{ "lockfileVersion": 3 }\n',
    "frontend/src/a.ts": "export const a = 1;\n",
    "frontend/.gato/state.json": state("0.1.0"),
    ...files,
  });
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  return base;
}

describe("all_tests of a project in frontend/", () => {
  it.each<[string, Record<string, string>, string]>([
    ["only its code changed", { "frontend/src/a.ts": "changed\n" }, "false"],
    ["only the backend changed", { "backend/a.py": "print(2)\n" }, "false"],
    [
      "its gatoVersion changed from 0.1.0 to 0.2.0",
      { "frontend/.gato/state.json": state("0.2.0") },
      "true",
    ],
    [
      "its package-lock.json changed",
      { "frontend/package-lock.json": "{}\n" },
      "true",
    ],
    [
      "only the package-lock.json of the repository root changed",
      { "package-lock.json": "{}\n" },
      "false",
    ],
    [
      "only the state of the repository root changed",
      { ".gato/state.json": state("9.9.9") },
      "false",
    ],
    [
      "its state became broken",
      { "frontend/.gato/state.json": "<<<<<<< ours\n" },
      "true",
    ],
  ])("of a pull request when %s", (_name, files, allTests) => {
    repositoryWithFrontend();
    git("checkout", "-q", "-b", "feature");
    commit(files);

    expect(
      classify({ name: "pull_request", base: "main" }, "frontend").all_tests,
    ).toBe(allTests);
  });

  it("is true when its state in the base is not JSON", () => {
    repositoryWithFrontend({ "frontend/.gato/state.json": "<<<<<<< ours\n" });
    git("checkout", "-q", "-b", "feature");
    commit({ "frontend/.gato/state.json": state("0.1.0") });

    expect(
      classify({ name: "pull_request", base: "main" }, "frontend").all_tests,
    ).toBe("true");
  });

  it.each<[string, Record<string, string>, string]>([
    ["only its code changed", { "frontend/src/a.ts": "x\n" }, "false"],
    [
      "its gatoVersion changed",
      { "frontend/.gato/state.json": state("0.2.0") },
      "true",
    ],
  ])("of a push when %s", (_name, files, allTests) => {
    const before = repositoryWithFrontend();
    commit(files);

    expect(classify({ name: "push", before }, "frontend").all_tests).toBe(
      allTests,
    );
  });
});

describe("all_tests of a push", () => {
  it.each<[string, Record<string, string>, string]>([
    ["package-lock.json changed", { "package-lock.json": "{}\n" }, "true"],
    ["gatoVersion changed", { [STATE]: state("1.1.0") }, "true"],
    [
      "only another field of the state changed",
      { [STATE]: state("1.0.0", "pl") },
      "false",
    ],
    ["only src changed", { "src/a.ts": "changed\n" }, "false"],
    ["only docs/ changed", { "docs/a.md": "# A\n" }, "false"],
  ])("when %s", (_name, files, allTests) => {
    const before = repository();
    commit(files);
    git("update-ref", "refs/remotes/origin/main", "HEAD");

    expect(classify({ name: "push", before })).toEqual({
      all_tests: allTests,
      docs_only: "false",
    });
  });

  it("compares with the commit before the push, not with the last commit", () => {
    const before = repository();
    commit({ "package-lock.json": "{}\n" });
    commit({ "src/a.ts": "changed\n" });
    git("update-ref", "refs/remotes/origin/main", "HEAD");

    expect(classify({ name: "push", before }).all_tests).toBe("true");
  });

  it.each([
    ["zero", ZERO_SHA],
    ["not in the repository", UNKNOWN_SHA],
    ["empty", ""],
  ])("is true when the commit before the push is %s", (_name, before) => {
    repository();
    commit({ "src/a.ts": "changed\n" });

    expect(classify({ name: "push", before })).toEqual({
      all_tests: "true",
      docs_only: "false",
    });
  });
});

describe("the assembled projects of the GatoJS repository", () => {
  it("run every test in each step of gatojs.yml that verifies one", () => {
    const { env, jobs } = workflow("gatojs.yml");
    const steps = Object.entries(jobs).flatMap(([jobId, job]) =>
      job.steps
        .filter(({ run }) =>
          ["npm run verify", "npm run test:integration"].includes(
            run?.trim() ?? "",
          ),
        )
        .map((step) => ({
          step: `${jobId}: ${step.name}`,
          allTests: String({ ...env, ...job.env, ...step.env }.GATO_ALL_TESTS),
        })),
    );

    expect(steps).toEqual([
      { step: "assemble: Verify project", allTests: "true" },
      { step: "assemble: Integration tests", allTests: "true" },
      { step: "assemble-locales: Verify project", allTests: "true" },
    ]);
  });

  it("run the default npm test once, in the assembled core project", () => {
    const { env, jobs } = workflow("gatojs.yml");
    const steps = Object.values(jobs).flatMap((job) =>
      job.steps
        .filter(({ run }) =>
          run?.split("\n").some((line) => line.trim() === "npm test"),
        )
        .map((step) => ({
          directory: step["working-directory"],
          onlyCore: step.if,
          mayFail: step["continue-on-error"],
          allTests: { ...env, ...job.env, ...step.env }.GATO_ALL_TESTS,
          setsAllTestsItself: step.run?.includes("GATO_ALL_TESTS"),
          combos: job.strategy?.matrix?.combo.filter(
            ({ name }) => name === "core",
          ),
        })),
    );

    expect(steps).toEqual([
      {
        directory: "${{ runner.temp }}/matrix-app",
        onlyCore: "matrix.combo.name == 'core'",
        mayFail: undefined,
        allTests: undefined,
        setsAllTestsItself: false,
        combos: [expect.objectContaining({ name: "core", modules: "" })],
      },
    ]);
  });

  it("run every test in assemble-fixtures.sh", () => {
    const calls = path.join(root, "calls");
    const bin = path.join(root, "bin");
    mkdirSync(bin);
    mkdirSync(path.join(root, "project/.gato"), { recursive: true });
    writeFileSync(path.join(root, "project/.gato/state.json"), "{}\n");
    for (const command of ["npm", "npx", "git"]) {
      writeFileSync(
        path.join(bin, command),
        [
          "#!/usr/bin/env bash",
          'echo "$(basename "$0") $* GATO_ALL_TESTS=${GATO_ALL_TESTS:-}" >> "$CALLS_FILE"',
          'case "$*" in *"doctor --files"*) echo "GatoJS files: no changes" ;; esac',
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
    }

    const { status, stderr } = spawnSync(
      "bash",
      [path.join(repoRoot, "scripts/gato/ci/assemble-fixtures.sh"), "requests"],
      {
        cwd: path.join(root, "project"),
        encoding: "utf8",
        env: {
          NODE_ENV: "test",
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          HOME: root,
          GITHUB_WORKSPACE: repoRoot,
          CALLS_FILE: calls,
        },
      },
    );

    expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
    expect(
      readFileSync(calls, "utf8")
        .split("\n")
        .filter((call) => /^npm (test|run test:integration)\b/.test(call)),
    ).toEqual([
      "npm test GATO_ALL_TESTS=true",
      "npm run test:integration GATO_ALL_TESTS=true",
    ]);
  });
});
