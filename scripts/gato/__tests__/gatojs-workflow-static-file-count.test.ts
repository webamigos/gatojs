// @vitest-environment node
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

interface Step {
  name?: string;
  if?: string;
  run?: string;
  "working-directory"?: string;
  "continue-on-error"?: unknown;
}

const { jobs } = parse(
  readFileSync(path.join(repoRoot, ".github/workflows/gatojs.yml"), "utf8"),
) as { jobs: Record<string, { steps?: Step[] }> };
const steps = jobs.assemble?.steps ?? [];
const countIndex = steps.findIndex(
  (step) => step.run?.includes(".next/static") === true,
);
const countStep = steps[countIndex];

const tmpDirs: string[] = [];

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function exitCodeWith(files: { js: number; maps?: number } | null) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "gato-static-count-"));
  tmpDirs.push(dir);
  if (files !== null) {
    const chunks = path.join(dir, ".next/static/chunks/app");
    mkdirSync(chunks, { recursive: true });
    for (let index = 0; index < files.js; index += 1) {
      const target = index % 2 === 0 ? chunks : path.dirname(chunks);
      writeFileSync(path.join(target, `${index}.js`), "");
    }
    for (let index = 0; index < (files.maps ?? 0); index += 1) {
      writeFileSync(path.join(chunks, `${index}.js.map`), "");
      writeFileSync(path.join(chunks, `${index}.css`), "");
    }
  }
  const script = countStep?.run ?? "exit 99";
  return spawnSync("bash", ["-e", "-c", script], { cwd: dir }).status;
}

describe("the assemble job counts the files of .next/static", () => {
  it("after Verify project, in the generated project, for every combination", () => {
    const verifyIndex = steps.findIndex(
      (step) => step.name === "Verify project",
    );
    expect(verifyIndex).toBeGreaterThan(-1);
    expect(countIndex).toBeGreaterThan(verifyIndex);
    expect(countStep?.["working-directory"]).toBe(
      "${{ runner.temp }}/matrix-app",
    );
    expect(countStep?.if).toBeUndefined();
    expect(countStep?.["continue-on-error"]).toBeUndefined();
  });

  it("passes with 199 JavaScript files", () => {
    expect(exitCodeWith({ js: 199 })).toBe(0);
  });

  it("fails with 200 JavaScript files", () => {
    expect(exitCodeWith({ js: 200 })).toBe(1);
  });

  it("counts neither source maps nor styles", () => {
    expect(exitCodeWith({ js: 40, maps: 200 })).toBe(0);
  });

  it("fails when the build left no .next/static", () => {
    expect(exitCodeWith(null)).toBe(1);
  });
});
