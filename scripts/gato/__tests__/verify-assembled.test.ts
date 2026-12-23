// @vitest-environment node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkCitedPaths } from "../../lib/architecture/cited-paths";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relative: string) =>
  fs.readFileSync(path.join(repoRoot, relative), "utf8");

const COMMAND = "npx tsx scripts/gato/verify-assembled.ts";

const stepFive =
  read(".agents/skills/gato-ship/SKILL.md")
    .split("\n")
    .find((line) => line.startsWith("5. ")) ?? "";

describe("the assembled check", () => {
  it("is a script of the GatoJS repository", () => {
    expect(
      fs.existsSync(path.join(repoRoot, "scripts/gato/verify-assembled.ts")),
    ).toBe(true);
  });

  it("is in no root package.json script, because projects get all of them", () => {
    const { scripts } = JSON.parse(read("package.json")) as {
      scripts: Record<string, string>;
    };
    expect(JSON.stringify(scripts)).not.toMatch(/verify[-:]assembled/);
  });
});

describe("the assembled check with a bad argument", () => {
  it("exits with 1, quotes the argument and creates no project directory", () => {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "bad-argument-"));
    try {
      const result = spawnSync(
        path.join(repoRoot, "node_modules/.bin/tsx"),
        [path.join(repoRoot, "scripts/gato/verify-assembled.ts"), "../x"],
        {
          encoding: "utf8",
          env: { ...process.env, TMPDIR: temporary },
          timeout: 10_000,
        },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('"../x"');
      expect(
        fs
          .readdirSync(temporary)
          .filter((entry) => entry.startsWith("gato-assembled-")),
      ).toEqual([]);
    } finally {
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  });
});

describe("step 5 of the gato-ship skill", () => {
  let project: string;

  beforeEach(() => {
    project = fs.mkdtempSync(path.join(os.tmpdir(), "ship-step-"));
  });

  afterEach(() => {
    fs.rmSync(project, { recursive: true, force: true });
  });

  it("names the command of the assembled check", () => {
    expect(stepFive).toContain(COMMAND);
  });

  it("limits the assembled check to the GatoJS repository", () => {
    expect(stepFive).toContain("GatoJS repository");
    expect(stepFive).toContain("`gato/gato.json`");
  });

  it("cites no missing path in a project without scripts/gato", () => {
    const skill = path.join(project, ".agents/skills/gato-ship/SKILL.md");
    fs.mkdirSync(path.dirname(skill), { recursive: true });
    fs.writeFileSync(skill, stepFive);
    expect(stepFive).toContain(COMMAND);
    expect(checkCitedPaths(project)).toEqual([]);
  });
});
