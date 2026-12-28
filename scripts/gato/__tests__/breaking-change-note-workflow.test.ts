// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const WORKFLOW = ".github/workflows/breaking-change-note.yml";

type Step = {
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  if?: string;
  "continue-on-error"?: boolean;
};

type Job = {
  name?: string;
  if?: string;
  env?: Record<string, string>;
  steps: Step[];
  "continue-on-error"?: boolean;
};

type Workflow = {
  on: Record<string, { branches?: string[]; types?: string[] }>;
  permissions: Record<string, string>;
  env?: Record<string, string>;
  jobs: Record<string, Job>;
};

const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8");
const workflow = () => parse(read(WORKFLOW)) as Workflow;
const job = () => Object.values(workflow().jobs)[0];
const checkStep = () =>
  job().steps.find((step) =>
    step.run?.includes("gato/release/breaking-note.mjs"),
  );

describe("breaking-change-note.yml", () => {
  it("runs for pull requests to main, also after an edit of the title or the text", () => {
    const { on } = workflow();

    expect(Object.keys(on)).toEqual(["pull_request"]);
    expect(on.pull_request.branches).toEqual(["main"]);
    expect([...(on.pull_request.types ?? [])].sort()).toEqual([
      "edited",
      "opened",
      "reopened",
      "synchronize",
    ]);
  });

  it("has one job, with the name that the rules of the main branch ask for", () => {
    expect(Object.values(workflow().jobs).map(({ name }) => name)).toEqual([
      "Breaking change note",
    ]);
  });

  it("may only read the repository, and has its whole history", () => {
    const checkout = job().steps.find((step) =>
      step.uses?.startsWith("actions/checkout@"),
    );

    expect(workflow().permissions).toEqual({ contents: "read" });
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });

  it("gives the title and the text to the check in the environment", () => {
    const env = { ...workflow().env, ...job().env, ...checkStep()?.env };

    expect(env.PR_TITLE).toBe("${{ github.event.pull_request.title }}");
    expect(env.PR_BODY).toBe("${{ github.event.pull_request.body }}");
  });

  it("never puts the title or the text into a shell line", () => {
    const shellLines = Object.values(workflow().jobs).flatMap(({ steps }) =>
      steps.map((step) => step.run ?? ""),
    );

    expect(shellLines.join("\n")).toContain("breaking-note.mjs");
    expect(shellLines.join("\n")).not.toMatch(
      /github\.event\.pull_request\.(title|body)/,
    );
  });

  it("neither skips the check nor ignores its failure", () => {
    expect(checkStep()).toBeDefined();
    expect(checkStep()?.if).toBeUndefined();
    expect(checkStep()?.["continue-on-error"]).toBeUndefined();
    expect(job().if).toBeUndefined();
    expect(job()["continue-on-error"]).toBeUndefined();
    expect(checkStep()?.run).not.toContain("||");
  });

  it("stays in this repository", () => {
    const { gatoOnly } = JSON.parse(read("gato/gato.json")) as {
      gatoOnly: string[];
    };

    expect(gatoOnly).toContain(WORKFLOW);
  });
});
