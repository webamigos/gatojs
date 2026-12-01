// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function exists(relativePath: string): boolean {
  return existsSync(path.join(repoRoot, relativePath));
}

describe("the repository layout after the rename", () => {
  it.each([
    "gato/gato.json",
    "gato/modules/core.json",
    "gato/release/set-gato-version.mjs",
    "gato/release/release.config.mjs",
    "gato/egress-check",
    "scripts/gato/run-manifest-sync.ts",
    "scripts/gato/sync-manifest-deps.ts",
    ".github/workflows/gatojs.yml",
    ".github/workflows/gatojs-mutation.yml",
    "kit/kit.json",
    "kit/modules/core.json",
  ])("%s exists", (relativePath) => {
    expect(exists(relativePath)).toBe(true);
  });

  it.each([
    "scripts/kit",
    "kit/release",
    "kit/egress-check",
    "gato/kit.json",
    ".github/workflows/kit.yml",
    ".github/workflows/kit-mutation.yml",
  ])("%s is gone", (relativePath) => {
    expect(exists(relativePath)).toBe(false);
  });

  it("tsconfig.json keeps gato/** and kit/** out of the typecheck", () => {
    const { exclude } = JSON.parse(read("tsconfig.json")) as {
      exclude: string[];
    };
    expect(exclude).toContain("gato/**");
    expect(exclude).toContain("kit/**");
  });

  it("vitest.config.ts keeps gato/** and kit/** out of the unit project", () => {
    const text = read("vitest.config.ts");
    expect(text).toContain('"gato/**"');
    expect(text).toContain('"kit/**"');
  });

  it("eslint.config.mjs ignores gato/** and kit/**", () => {
    const text = read("eslint.config.mjs");
    expect(text).toContain('"gato/**"');
    expect(text).toContain('"kit/**"');
  });

  it(".dockerignore keeps gato and kit out of the image context", () => {
    const lines = read(".dockerignore").split("\n");
    expect(lines).toContain("gato");
    expect(lines).toContain("kit");
  });

  it("release.yml reads the version from gato/gato.json and runs gato/release", () => {
    const text = read(".github/workflows/release.yml");
    expect(text).toContain("require('./gato/gato.json').version");
    expect(text).toContain("npm ci --prefix gato/release");
    expect(text).not.toContain("kit/kit.json");
    expect(text).not.toContain("kit/release");
  });

  it("release.config.mjs writes the version through set-gato-version.mjs", () => {
    const text = read("gato/release/release.config.mjs");
    expect(text).toContain("node gato/release/set-gato-version.mjs");
    expect(text).not.toContain("set-kit-version");
  });

  it("gatojs.yml syncs manifests through scripts/gato", () => {
    const text = read(".github/workflows/gatojs.yml");
    expect(text).toContain("scripts/gato/sync-manifest-deps.ts");
    expect(text).toContain("npm ci --prefix gato/release");
    expect(text).not.toContain("scripts/kit/");
  });

  it("gatojs-mutation.yml names its concurrency group and artifact after gatojs-mutation", () => {
    const text = read(".github/workflows/gatojs-mutation.yml");
    expect(text).toContain("gatojs-mutation-");
    expect(text).toContain("name: gatojs-mutation-report");
  });

  it("egress-check.yml watches gato/egress-check", () => {
    const text = read(".github/workflows/egress-check.yml");
    expect(text).toContain("gato/egress-check/**");
    expect(text).not.toContain("kit/egress-check");
  });
});
