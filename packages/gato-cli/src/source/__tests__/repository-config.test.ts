import { existsSync } from "node:fs";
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

  it("is format 14", async () => {
    expect((await readSourceConfig(repositoryRoot)).gatoFormat).toBe(14);
  });

  it.each([
    "kit/**",
    ".wa/**",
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

  it.each([".gato/**", ".wa/kit.json", ".github/workflows/kit.yml"])(
    "does not list %s in gatoOnly",
    async (pattern) => {
      expect((await readSourceConfig(repositoryRoot)).gatoOnly).not.toContain(
        pattern,
      );
    },
  );
});
