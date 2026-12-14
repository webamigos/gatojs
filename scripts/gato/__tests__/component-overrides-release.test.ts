// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const read = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const json = (relative: string): Record<string, unknown> =>
  JSON.parse(read(relative)) as Record<string, unknown>;

const atLeast = (version: unknown, minimum: string): boolean => {
  const actual = String(version).split(".").map(Number);
  const lower = minimum.split(".").map(Number);
  for (let index = 0; index < lower.length; index += 1) {
    if (actual[index] !== lower[index]) {
      return actual[index] > lower[index];
    }
  }
  return true;
};

describe("the component overrides release note", () => {
  const note = read(
    "docs/notes/2026-12-14-component-overrides-release-note.md",
  );

  it.each([
    "src/gato.components.ts",
    "defineGatoComponents",
    "npm run gato -- generate",
  ])("states %s", (literal) => {
    expect(note).toContain(literal);
  });
});

describe("the versions of the component overrides release", () => {
  it("has core at 0.67.0 or later", () => {
    expect(atLeast(json("gato/modules/core.json").version, "0.67.0")).toBe(
      true,
    );
  });

  it("has gato-cli at 0.30.0 or later", () => {
    expect(
      atLeast(json("packages/gato-cli/package.json").version, "0.30.0"),
    ).toBe(true);
  });

  it("has create-gato-app at 0.4.14 or later pinning the gato-cli of the workspace", () => {
    const creator = json("packages/create-gato-app/package.json");
    expect(atLeast(creator.version, "0.4.14")).toBe(true);
    expect((creator.dependencies as Record<string, string>)["gato-cli"]).toBe(
      json("packages/gato-cli/package.json").version,
    );
  });
});
