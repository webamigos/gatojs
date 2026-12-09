// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const readSource = (relative: string) =>
  fs.readFileSync(path.join(repoRoot, relative), "utf8");

const importStatement = /^\s*(import|export)\b[^;]*?\bfrom\s+["']/m;
const bareImport = /^\s*import\s+["']/m;
const dynamicImport = /\bimport\s*\(/;
const requireCall = /\brequire\s*\(/;

describe.each([
  "src/shared/lib/devtools/probe.ts",
  "src/shared/lib/devtools/kinds.ts",
])("%s stays isomorphic", (file) => {
  it("exists", () => {
    expect(fs.existsSync(path.join(repoRoot, file))).toBe(true);
  });

  it("has no import or export-from statement", () => {
    const source = readSource(file);

    expect(source).not.toMatch(importStatement);
    expect(source).not.toMatch(bareImport);
  });

  it("has no dynamic import and no require call", () => {
    const source = readSource(file);

    expect(source).not.toMatch(dynamicImport);
    expect(source).not.toMatch(requireCall);
  });
});
