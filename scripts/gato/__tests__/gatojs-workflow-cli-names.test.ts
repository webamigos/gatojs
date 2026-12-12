// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const workflow = readFileSync(
  path.resolve(import.meta.dirname, "../../../.github/workflows/gatojs.yml"),
  "utf8",
);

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

  it("creates the matrix app from the checkout with --source in both assemble jobs", () => {
    expect(linesWith("gato.mjs create")).toEqual([
      '        run: node .gato/bin/gato.mjs create "$RUNNER_TEMP/matrix-app" --yes --source "$GITHUB_WORKSPACE" --modules "${{ matrix.combo.modules }}"',
      '        run: node .gato/bin/gato.mjs create "$RUNNER_TEMP/matrix-app" --yes --source "$GITHUB_WORKSPACE" --modules "${{ matrix.combo.modules }}"',
    ]);
  });
});
