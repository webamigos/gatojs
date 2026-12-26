// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const readme = readFileSync(path.join(repoRoot, "README.md"), "utf8");

const POLISH_DIACRITICS = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;

function lineContaining(fragment: string): string {
  return readme.split("\n").find((line) => line.includes(fragment)) ?? "";
}

describe("seed README", () => {
  it.each([
    "docker compose --profile s3 up -d",
    "`worker:build`",
    "`worker:start`",
    "npx gato doctor --jobs",
    "/admin/jobs",
    "https://docs.gatojs.com/modules/jobs",
  ])("mentions %s", (literal) => {
    expect(readme).toContain(literal);
  });

  it("writes the S3 profile line only for projects with the storage module", () => {
    const line = lineContaining("--profile s3");

    expect(line).toContain("if you have the `storage` module");
    expect(line).not.toContain("`uploads`");
    expect(line).not.toContain("if you don't have");
  });

  it("writes the jobs line conditionally", () => {
    expect(lineContaining("`worker:start`")).toContain(
      "if you have the `jobs` module",
    );
  });

  it("explains that migrate deploy only applies existing migrations", () => {
    expect(readme).toContain("prisma migrate deploy");
    expect(readme).toContain("No pending migrations");
  });

  it("does not say that a project has no migrations", () => {
    expect(readme).not.toContain("The project ships without migrations");
  });

  it("applies the migrations in step 3 and creates the first one only when there is none", () => {
    const lines = readme.split("\n");
    const start = lines.findIndex((line) => line.startsWith("3. "));
    const end = lines.findIndex((line) => line.startsWith("4. "));
    const step = lines.slice(start, end).join(" ");

    expect(step).toMatch(/^3\. `npx prisma migrate dev` /);
    expect(step).toContain("applies the migrations in `prisma/migrations`");
    expect(step).toContain("none yet");
    expect(step).toContain("`--name init`");
    expect(step).toContain("commit the");
  });

  it("keeps the first migration in the two command blocks for a new project", () => {
    expect(
      readme
        .split("\n")
        .filter((line) => line === "npx prisma migrate dev --name init"),
    ).toHaveLength(2);
  });

  it("keeps the project name placeholder in the title", () => {
    expect(readme.split("\n")[0]).toBe("# Gato Project");
    expect(readme).toContain("gato_project_e2e");
  });

  it.each([
    "## Getting started",
    "## Environment variables",
    "## Commands",
    "### E2E",
    "## Railway",
    "## GatoJS modules",
    "## GatoJS",
  ])("has the section heading %s", (heading) => {
    expect(readme.split("\n")).toContain(heading);
  });

  it("is written in English, without Polish diacritics", () => {
    expect(readme).not.toMatch(POLISH_DIACRITICS);
  });

  it("never uses the npm run form for worker scripts", () => {
    expect(readme).not.toMatch(/npm run worker:/);
  });

  it("never mentions the old wa-worker image name", () => {
    expect(readme).not.toContain("wa-worker");
  });

  it("opens Getting started with what the wizard already did", () => {
    const lines = readme.split("\n");
    const heading = lines.indexOf("## Getting started");
    expect(lines.slice(heading + 1).find((line) => line !== "")).toBe(
      "Created with `npm create gato-app`? Follow the “Next steps” the wizard printed: they finish any remaining setup and start the app. Your ports are in `.env`.",
    );
  });

  it("marks the rest of Getting started as the manual setup", () => {
    const lines = readme.split("\n");
    const heading = lines.indexOf("## Getting started");
    const manual = lines.indexOf(
      "### Manual setup (cloned without the wizard)",
    );
    expect(manual).toBeGreaterThan(heading);
    expect(lines.indexOf("## Environment variables")).toBeGreaterThan(manual);
  });

  it("states the Node requirement from engines", () => {
    expect(readme.split("\n")).toContain(
      "Requirements: Node `^22.12 || ^24 || ^26` (`engines` in `package.json`), npm, Docker.",
    );
    expect(readme).not.toContain("Requirements: Node 22,");
  });

  it("says the tests read ports the wizard moved from .env", () => {
    expect(readme).toContain(
      "`npm run test:integration` and `npm run test:e2e` read the moved ports from `.env`.",
    );
  });

  it("tells contributors to the GatoJS repository to run npm ci before npx gato", () => {
    const lines = readme.split("\n");
    const firstCliExample = lines.findIndex((line) =>
      line.includes("npx gato "),
    );
    const note = lines.indexOf(
      "Working in the GatoJS repository itself? Run `npm ci` first; `npx gato <command>` then works there too.",
    );
    expect(note).toBeGreaterThan(firstCliExample);
    expect(note - firstCliExample).toBeLessThanOrEqual(2);
  });

  it("uses npx gato for gato commands; npm run gato appears only as the equivalent without node_modules", () => {
    expect(readme.split("\n")).toContain(
      "`npx gato <command>` runs the project's gato-cli; `npm run gato -- <command>` does the same without `node_modules`.",
    );
    expect(readme.match(/npm run gato --/g)).toHaveLength(1);
    expect(readme).toContain("npx gato generate");
    expect(readme).toContain("npx gato list");
    expect(readme).toContain("npx gato add <module>");
    expect(readme).toContain("npx gato locales <codes>");
  });
});
