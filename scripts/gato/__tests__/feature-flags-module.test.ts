// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function readText(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(readText(relativePath)) as Record<string, unknown>;
}

describe("the feature-flags manifest", () => {
  const manifest = () => readJson("gato/modules/feature-flags.json");

  it("names the module, is at 0.4.0 and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "feature-flags",
      version: "0.4.0",
      requires: [],
    });
  });

  it("requires the core at 0.122.0", () => {
    expect(manifest().requiresCore).toBe(">=0.122.0");
  });

  it("brings no dependencies", () => {
    expect(manifest().dependencies).toEqual({});
    expect(manifest().devDependencies).toEqual({});
  });

  it("owns its schema, the feature and its pages", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/feature-flags.prisma",
      "src/features/feature-flags/**",
      "src/app/[locale]/(app)/admin/flags/**",
    ]);
  });

  it("adds two relations to the user and one to the organization", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "User", field: "updatedFlagValues FeatureFlagValue[]" },
      {
        model: "User",
        field: "updatedOrganizationFlagValues FeatureFlagOrganizationValue[]",
      },
      {
        model: "Organization",
        field: "featureFlagValues FeatureFlagOrganizationValue[]",
      },
    ]);
  });

  it("is recorded in .gato/state.json", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules["feature-flags"]?.manifest).toMatchObject({
      name: "feature-flags",
      version: "0.4.0",
    });
  });
});

describe("the tables of modules", () => {
  it.each(["gato/README.md", ".github/README.md"])(
    "in %s have a row for feature-flags",
    (readme) => {
      expect(readText(readme)).toMatch(/^\| `feature-flags`\s*\| \S/m);
    },
  );
});
