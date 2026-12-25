import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readSourceConfig } from "../config.js";

function findRepositoryRoot(start: string): string | null {
  let dir = resolve(start);
  while (!existsSync(join(dir, "gato/gato.json"))) {
    const parent = dirname(dir);
    if (parent === dir) {
      return null;
    }
    dir = parent;
  }
  return dir;
}

describe("the repository's own gato/gato.json", () => {
  const repositoryRoot = findRepositoryRoot(import.meta.dirname) ?? "";

  it("is format 27", async () => {
    expect((await readSourceConfig(repositoryRoot)).gatoFormat).toBe(27);
  });

  it("lists the four DX4 seed files in seedFiles", async () => {
    expect((await readSourceConfig(repositoryRoot)).seedFiles).toEqual(
      expect.arrayContaining([
        "src/gato.config.ts",
        "src/gato.proxy.ts",
        "src/gato.next.ts",
        "src/gato.fonts.ts",
      ]),
    );
  });

  it("lists src/public-files.generated.ts in generatedFiles", async () => {
    expect((await readSourceConfig(repositoryRoot)).generatedFiles).toContain(
      "src/public-files.generated.ts",
    );
  });

  it("lists src/nav-icons.generated.ts in generatedFiles", async () => {
    expect((await readSourceConfig(repositoryRoot)).generatedFiles).toContain(
      "src/nav-icons.generated.ts",
    );
  });

  it("ignores src/nav-icons.generated.ts in .prettierignore and in the eslint globalIgnores", async () => {
    const prettierIgnore = (
      await readFile(join(repositoryRoot, ".prettierignore"), "utf8")
    ).split("\n");
    expect(prettierIgnore).toContain("src/nav-icons.generated.ts");
    const eslintConfig = await readFile(
      join(repositoryRoot, "eslint.config.mjs"),
      "utf8",
    );
    expect(eslintConfig).toContain('"src/nav-icons.generated.ts"');
  });

  it("lists src/mcp-tools.generated.ts in generatedFiles", async () => {
    expect((await readSourceConfig(repositoryRoot)).generatedFiles).toContain(
      "src/mcp-tools.generated.ts",
    );
  });

  it("ignores src/mcp-tools.generated.ts in .prettierignore and in the eslint globalIgnores", async () => {
    const prettierIgnore = (
      await readFile(join(repositoryRoot, ".prettierignore"), "utf8")
    ).split("\n");
    expect(prettierIgnore).toContain("src/mcp-tools.generated.ts");
    const eslintConfig = await readFile(
      join(repositoryRoot, "eslint.config.mjs"),
      "utf8",
    );
    expect(eslintConfig).toContain('"src/mcp-tools.generated.ts"');
  });

  it("lists src/devtools.generated.ts in generatedFiles", async () => {
    expect((await readSourceConfig(repositoryRoot)).generatedFiles).toContain(
      "src/devtools.generated.ts",
    );
  });

  it("ignores src/devtools.generated.ts in .prettierignore and in the eslint globalIgnores", async () => {
    const prettierIgnore = (
      await readFile(join(repositoryRoot, ".prettierignore"), "utf8")
    ).split("\n");
    expect(prettierIgnore).toContain("src/devtools.generated.ts");
    const eslintConfig = await readFile(
      join(repositoryRoot, "eslint.config.mjs"),
      "utf8",
    );
    expect(eslintConfig).toContain('"src/devtools.generated.ts"');
  });

  it.each([
    "gato/**",
    "scripts/gato/**",
    ".gato/state.json",
    ".github/workflows/gatojs.yml",
    ".github/workflows/gatojs-mutation.yml",
  ])("keeps %s out of the projects through gatoOnly", async (pattern) => {
    expect((await readSourceConfig(repositoryRoot)).gatoOnly).toContain(
      pattern,
    );
  });

  it.each([
    "kit/**",
    ".wa/**",
    ".gato/**",
    ".wa/kit.json",
    ".github/workflows/kit.yml",
  ])("does not list %s in gatoOnly", async (pattern) => {
    expect((await readSourceConfig(repositoryRoot)).gatoOnly).not.toContain(
      pattern,
    );
  });
});
