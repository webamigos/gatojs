// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const json = (relative: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(repoRoot, relative), "utf8")) as Record<
    string,
    unknown
  >;

const coreFiles = (): string[] =>
  json("gato/modules/core.json").files as string[];

describe("the core root files release", () => {
  it("has core at 0.109.0", () => {
    expect(json("gato/modules/core.json").version).toBe("0.109.0");
  });

  it("records core 0.109.0 in the repository's state", () => {
    const modules = json(".gato/state.json").modules as Record<
      string,
      { version: string }
    >;
    expect(modules.core.version).toBe("0.109.0");
  });

  it("does not ship the CodeRabbit config to projects", () => {
    expect(coreFiles()).not.toContain(".coderabbit.yaml");
  });

  it("keeps the CodeRabbit config in the GatoJS repository", () => {
    expect(fs.existsSync(path.join(repoRoot, ".coderabbit.yaml"))).toBe(true);
  });

  it("does not ship railway.toml to projects", () => {
    expect(coreFiles()).not.toContain("railway.toml");
  });

  it("removes railway.toml from the GatoJS repository", () => {
    expect(fs.existsSync(path.join(repoRoot, "railway.toml"))).toBe(false);
  });

  it("keeps the project CI and tooling files in core", () => {
    expect(coreFiles()).toEqual(
      expect.arrayContaining([
        ".github/workflows/ci.yml",
        ".github/workflows/docker-publish.yml",
        ".github/workflows/helm.yml",
        "Dockerfile",
        "docker-compose.yml",
        "tsconfig.json",
        "eslint.config.mjs",
      ]),
    );
  });
});
