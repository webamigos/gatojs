// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const workflow = readFileSync(
  path.resolve(import.meta.dirname, "../../../.github/workflows/gatojs.yml"),
  "utf8",
);

interface WorkflowStep {
  name?: string;
  run?: string;
  "working-directory"?: string;
}

interface Combo {
  name?: string;
  modules?: string;
  flags?: string;
}

interface WorkflowJob {
  strategy?: { matrix?: { combo?: Combo[] } };
  steps?: WorkflowStep[];
}

const jobs = (parse(workflow) as { jobs: Record<string, WorkflowJob> }).jobs;

const localesJob = jobs["assemble-locales"];

function combos(job: WorkflowJob | undefined): Combo[] {
  return job?.strategy?.matrix?.combo ?? [];
}

function stepRuns(job: WorkflowJob | undefined): string[] {
  return (job?.steps ?? []).map((step) => step.run ?? "");
}

function linesWith(text: string): string[] {
  return workflow.split("\n").filter((line) => line.includes(text));
}

describe("gatojs.yml CLI names", () => {
  it("never passes the retired --kit flag", () => {
    expect(linesWith("--kit")).toEqual([]);
  });

  it("never runs kit sync", () => {
    expect(linesWith("kit sync")).toEqual([]);
  });

  it("syncs the state with state sync before generate", () => {
    expect(linesWith("npm run gato -- state sync")).toEqual([
      "        run: npm run gato -- state sync && npm run gato -- generate && git diff --exit-code",
    ]);
  });

  it("creates the project from the checkout with --source", () => {
    expect(linesWith('"$GATO" create')).toEqual([
      '          "$GATO" create "$RUNNER_TEMP/gato-app" --source "$GITHUB_WORKSPACE" --yes --no-install --no-git',
    ]);
  });

  it("lists modules from the checkout with --source", () => {
    expect(linesWith('"$GATO" list')).toEqual([
      '          "$GATO" list --source "$GITHUB_WORKSPACE"',
    ]);
  });

  it("creates the matrix app from the checkout with --source in all three assemble jobs", () => {
    expect(linesWith("gato.mjs create")).toEqual([
      '        run: node .gato/bin/gato.mjs create "$RUNNER_TEMP/matrix-app" --yes --source "$GITHUB_WORKSPACE" --modules "${{ matrix.combo.modules }}"',
      '        run: node .gato/bin/gato.mjs create "$RUNNER_TEMP/matrix-app" --yes --source "$GITHUB_WORKSPACE" --modules "${{ matrix.combo.modules }}" ${{ matrix.combo.flags }}',
      '        run: node .gato/bin/gato.mjs create "$RUNNER_TEMP/matrix-app" --yes --source "$GITHUB_WORKSPACE" --modules "${{ matrix.combo.modules }}" ${{ matrix.combo.flags }}',
    ]);
  });
});

describe("gatojs.yml assembled projects per locale set", () => {
  it("has an assemble-locales job", () => {
    expect(Object.keys(jobs)).toContain("assemble-locales");
  });

  it("runs exactly the pl, en and de-en combos", () => {
    expect(combos(localesJob).map((combo) => combo.name)).toEqual([
      "pl",
      "en",
      "de-en",
    ]);
  });

  it.each([
    {
      name: "pl",
      combo: {
        name: "pl",
        modules:
          "audit-logs,api-keys,storage,uploads,encryption,legal,jobs,mail-resend,mail-ses,webhooks,numbering,workflows,charts,feature-flags,list-export,share-links,contacts,catalog,quotes,inquiries,mcp",
        flags: "--locales pl",
      },
    },
    {
      name: "en",
      combo: {
        name: "en",
        modules:
          "audit-logs,api-keys,storage,uploads,encryption,legal,jobs,mail-resend,mail-ses,webhooks,numbering,workflows,charts,feature-flags,list-export,share-links,contacts,catalog,quotes,inquiries,mcp",
        flags: "",
      },
    },
    {
      name: "de-en",
      combo: {
        name: "de-en",
        modules:
          "audit-logs,api-keys,storage,uploads,encryption,legal,jobs,mail-resend,mail-ses,webhooks,numbering,workflows,charts,feature-flags,list-export,share-links,contacts,catalog,quotes,inquiries,mcp",
        flags: "--locales de,en --default-locale de",
      },
    },
  ])(
    "the $name combo creates the project with all modules and its locale flags",
    ({ name, combo }) => {
      const found = combos(localesJob).find(
        (candidate) => candidate.name === name,
      );

      expect(
        found,
        `assemble-locales combo ${name} is missing or wrong`,
      ).toEqual(combo);
    },
  );

  it("creates the project, checks generated files and verifies it like assemble, in that order", () => {
    const runs = stepRuns(localesJob);
    const create = runs.indexOf(
      'node .gato/bin/gato.mjs create "$RUNNER_TEMP/matrix-app" --yes --source "$GITHUB_WORKSPACE" --modules "${{ matrix.combo.modules }}" ${{ matrix.combo.flags }}',
    );
    const generate = runs.indexOf(
      "npm run gato -- generate && git diff --exit-code",
    );
    const verify = runs.indexOf("npm run verify");

    expect(create, "create step").toBeGreaterThanOrEqual(0);
    expect(generate, "generate step after create").toBeGreaterThan(create);
    expect(verify, "verify step after generate").toBeGreaterThan(generate);
  });

  it("runs generate and verify inside the created project", () => {
    const projectSteps = (localesJob?.steps ?? [])
      .filter(
        (step) =>
          step.run === "npm run gato -- generate && git diff --exit-code" ||
          step.run === "npm run verify",
      )
      .map((step) => step["working-directory"]);

    expect(projectSteps).toEqual([
      "${{ runner.temp }}/matrix-app",
      "${{ runner.temp }}/matrix-app",
    ]);
  });

  it("keeps the module assemble job on the default en locale without locale flags", () => {
    expect(combos(jobs.assemble).length).toBeGreaterThan(0);
    expect(JSON.stringify(jobs.assemble)).not.toContain("--locales");
    expect(JSON.stringify(jobs.assemble)).not.toContain("--default-locale");
    expect(JSON.stringify(jobs.assemble)).not.toContain("matrix.combo.flags");
  });
});
