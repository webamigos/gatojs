// @vitest-environment node
import { execFileSync } from "node:child_process";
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
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
  "working-directory"?: string;
};

type Job = {
  needs?: string | string[];
  outputs?: Record<string, string>;
  steps: Step[];
};

type Workflow = {
  defaults?: { run?: { "working-directory"?: string } };
  jobs: Record<string, Job>;
};

const SOURCE = readFileSync(
  path.join(repoRoot, ".github/workflows/docker-publish.yml"),
  "utf8",
);

const WORKFLOWS: [string, Workflow][] = [
  ["docker-publish.yml", parse(SOURCE) as Workflow],
  [
    "its root copy for frontend/",
    parse(
      rootWorkflow(
        SOURCE,
        "frontend/.github/workflows/docker-publish.yml",
        "frontend",
      ),
    ) as Workflow,
  ],
];

const CHECKOUT_JOBS = ["build", "build-worker", "detect-worker"];
const REVISION_OUTPUT = /^\$\{\{ needs\.([\w-]+)\.outputs\.([\w-]+) \}\}$/;

let root: string;
let commit: string;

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

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "docker-revision-"));
  mkdirSync(path.join(root, "repo/frontend"), { recursive: true });
  git("init", "-q", "-b", "main");
  writeFileSync(path.join(root, "repo/frontend/package.json"), "{}\n");
  git("add", "-A");
  git("commit", "-q", "-m", "built");
  commit = git("rev-parse", "HEAD");
  git("commit", "-q", "--allow-empty", "-m", "newer");
  git("checkout", "-q", commit);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function usesAction(step: Step, action: string): boolean {
  return step.uses?.startsWith(`${action}@`) ?? false;
}

function jobOf(workflow: Workflow, name: string): Job {
  const job = workflow.jobs[name];
  if (job === undefined) {
    throw new Error(`docker-publish.yml has no job ${name}`);
  }
  return job;
}

function needsOf(job: Job): string[] {
  return [job.needs ?? []].flat();
}

function checkoutRefs(job: Job): unknown[] {
  return job.steps
    .filter((step) => usesAction(step, "actions/checkout"))
    .map((step) => step.with?.ref);
}

function resolverName(workflow: Workflow): string {
  const [ref] = checkoutRefs(jobOf(workflow, "build"));
  const name = REVISION_OUTPUT.exec(String(ref))?.[1];
  if (name === undefined) {
    throw new Error(
      `build checks out ${String(ref)}, not the output of a job that resolves the commit`,
    );
  }
  return name;
}

function withValues(text: string, values: Record<string, string>): string {
  return text.replace(
    /\$\{\{ ([^}]+) \}\}/g,
    (expression, name: string) => values[name] ?? expression,
  );
}

function pairsIn(file: string): [string, string][] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.includes("="))
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]);
}

function runSteps(
  workflow: Workflow,
  steps: Step[],
  known: Record<string, string>,
): Record<string, string> {
  const values = { ...known };
  const environment: Record<string, string> = {};
  for (const [index, step] of steps.entries()) {
    if (usesAction(step, "actions/checkout")) {
      values[`steps.${step.id}.outputs.commit`] = commit;
    }
    if (step.run === undefined) {
      continue;
    }
    const outputFile = path.join(root, `output-${index}`);
    const environmentFile = path.join(root, `environment-${index}`);
    writeFileSync(outputFile, "");
    writeFileSync(environmentFile, "");
    execFileSync("bash", ["-e", "-c", withValues(step.run, values)], {
      cwd: path.join(
        root,
        "repo",
        step["working-directory"] ??
          workflow.defaults?.run?.["working-directory"] ??
          ".",
      ),
      stdio: "pipe",
      env: {
        NODE_ENV: "test",
        PATH: process.env.PATH ?? "",
        HOME: root,
        ...environment,
        ...Object.fromEntries(
          Object.entries(step.env ?? {}).map(([name, value]) => [
            name,
            withValues(String(value), values),
          ]),
        ),
        GITHUB_OUTPUT: outputFile,
        GITHUB_ENV: environmentFile,
      },
    });
    for (const [name, value] of pairsIn(outputFile)) {
      values[`steps.${step.id}.outputs.${name}`] = value;
    }
    for (const [name, value] of pairsIn(environmentFile)) {
      environment[name] = value;
      values[`env.${name}`] = value;
    }
  }
  return values;
}

function revisionOutputs(workflow: Workflow): Record<string, string> {
  const name = resolverName(workflow);
  const job = jobOf(workflow, name);
  const values = runSteps(workflow, job.steps, {});
  return Object.fromEntries(
    Object.entries(job.outputs ?? {}).map(([output, expression]) => [
      `needs.${name}.outputs.${output}`,
      withValues(expression, values),
    ]),
  );
}

function metadataInput(
  workflow: Workflow,
  jobName: string,
  input: "tags" | "labels",
): string {
  const job = jobOf(workflow, jobName);
  const index = job.steps.findIndex((step) => step.id === "meta");
  const before = job.steps
    .slice(0, index)
    .filter((step) => step.name !== "Image name");
  const known = needsOf(job).includes(resolverName(workflow))
    ? revisionOutputs(workflow)
    : {};
  return withValues(
    String(job.steps[index]?.with?.[input] ?? ""),
    runSteps(workflow, before, known),
  );
}

describe.each(WORKFLOWS)("the built revision in %s", (_name, workflow) => {
  it("is resolved by one job that waits for no other job", () => {
    const name = resolverName(workflow);
    expect(CHECKOUT_JOBS).not.toContain(name);
    expect(needsOf(jobOf(workflow, name))).toEqual([]);
  });

  it("is the full hash of the checked out commit", () => {
    const [ref] = checkoutRefs(jobOf(workflow, "build"));
    resolverName(workflow);
    expect(withValues(String(ref), revisionOutputs(workflow))).toBe(commit);
  });

  it.each(CHECKOUT_JOBS)("is what %s waits for and checks out", (name) => {
    const resolver = resolverName(workflow);
    const job = jobOf(workflow, name);
    expect(needsOf(job)).toContain(resolver);
    expect(checkoutRefs(job)).toEqual(checkoutRefs(jobOf(workflow, "build")));
  });

  it("is checked out by every job except the one that resolves it", () => {
    const resolver = resolverName(workflow);
    const refs = Object.entries(workflow.jobs)
      .filter(([name]) => name !== resolver)
      .flatMap(([, job]) => checkoutRefs(job));
    expect(refs).toHaveLength(3);
    expect(new Set(refs).size).toBe(1);
  });

  it("is resolved from inputs.ref in the only checkout of the caller's ref", () => {
    const users = Object.entries(workflow.jobs)
      .filter(([, job]) => checkoutRefs(job).includes("${{ inputs.ref }}"))
      .map(([name]) => name);
    expect(users).toEqual([resolverName(workflow)]);
    expect(checkoutRefs(jobOf(workflow, resolverName(workflow)))).toHaveLength(
      1,
    );
  });

  it.each(["merge", "merge-worker"])(
    "names the sha- tag of %s with its first 7 characters",
    (name) => {
      const lines = metadataInput(workflow, name, "tags").trim().split("\n");
      const enabled =
        ",enable=${{ !inputs.version && startsWith(github.ref, 'refs/heads/') }}";
      const shaTags = lines.filter((line) => line.includes("sha-"));
      expect(shaTags).toHaveLength(1);
      expect(shaTags[0]).toContain(enabled);
      const attributes = Object.fromEntries(
        String(shaTags[0])
          .replace(enabled, "")
          .split(",")
          .map((attribute) => attribute.split("=")),
      ) as Record<string, string>;
      expect(attributes.type).toBe("raw");
      expect(`${attributes.prefix ?? ""}${attributes.value}`).toBe(
        `sha-${commit.slice(0, 7)}`,
      );
    },
  );

  it.each(["merge", "merge-worker"])(
    "leaves the other tags of %s as they are",
    (name) => {
      const meta = jobOf(workflow, name).steps.find(
        (step) => step.id === "meta",
      );
      expect(
        String(meta?.with?.tags)
          .trim()
          .split("\n")
          .filter((line) => !line.includes("sha-")),
      ).toEqual([
        "type=edge,branch=main,enable=${{ !inputs.version }}",
        "type=semver,pattern={{version}},value=${{ inputs.version }}",
        "type=semver,pattern={{major}}.{{minor}},value=${{ inputs.version }}",
        "type=raw,value=latest,enable=${{ inputs.version != '' || startsWith(github.ref, 'refs/tags/v') }}",
      ]);
    },
  );

  it.each(["build", "build-worker"])(
    "is the revision label of the image of %s",
    (name) => {
      expect(metadataInput(workflow, name, "labels").split("\n")).toContain(
        `org.opencontainers.image.revision=${commit}`,
      );
      const push = jobOf(workflow, name).steps.find((step) =>
        usesAction(step, "docker/build-push-action"),
      );
      expect(String(push?.with?.labels)).toContain(
        "${{ steps.meta.outputs.labels }}",
      );
    },
  );

  it("reads only outputs of jobs it waits for", () => {
    const unknown = Object.entries(workflow.jobs).flatMap(([name, job]) =>
      [...JSON.stringify(job).matchAll(/needs\.([\w-]+)\.outputs\.([\w-]+)/g)]
        .filter(
          ([, needed = "", output = ""]) =>
            !needsOf(job).includes(needed) ||
            workflow.jobs[needed]?.outputs?.[output] === undefined,
        )
        .map(([reference]) => `${name}: ${reference}`),
    );
    expect(unknown).toEqual([]);
  });
});
