// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(repoRoot, relativePath), "utf8"),
  ) as Record<string, unknown>;
}

describe("the charts manifest", () => {
  const manifest = () => readJson("gato/modules/charts.json");

  it("names the module, is at 0.1.0 and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "charts",
      version: "0.1.0",
      requires: [],
    });
  });

  it("requires the core with the number formats", () => {
    expect(manifest().requiresCore).toBe(">=0.121.0");
  });

  it("owns only the feature", () => {
    expect(manifest()).toMatchObject({
      files: ["src/features/charts/**"],
      schemaRelations: [],
      env: [],
    });
  });

  it("is recorded in .gato/state.json", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules.charts?.manifest).toMatchObject({
      name: "charts",
      version: "0.1.0",
    });
  });
});
