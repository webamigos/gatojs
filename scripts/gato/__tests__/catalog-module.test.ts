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

describe("the catalog manifest", () => {
  const manifest = () => readJson("gato/modules/catalog.json");

  it("is at 0.1.0 and requires the core at 0.129.0 and no other module", () => {
    expect(manifest()).toMatchObject({
      name: "catalog",
      version: "0.1.0",
      requiresCore: ">=0.129.0",
      requires: [],
    });
  });

  it("brings no dependencies and no variables", () => {
    expect(manifest()).toMatchObject({
      dependencies: {},
      devDependencies: {},
      env: [],
    });
  });

  it("owns its schema, its pages and the feature", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/catalog.prisma",
      "src/app/[locale]/(app)/catalog/**",
      "src/features/catalog/**",
    ]);
  });

  it("adds five relations to the organization", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "catalogUnits CatalogUnit[]" },
      { model: "Organization", field: "catalogTaxRates TaxRate[]" },
      { model: "Organization", field: "catalogSettings CatalogSettings?" },
      { model: "Organization", field: "catalogProducts Product[]" },
      {
        model: "Organization",
        field: "catalogProductVariants ProductVariant[]",
      },
    ]);
  });

  it("is recorded in .gato/state.json", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules.catalog?.manifest).toMatchObject({
      name: "catalog",
      version: "0.1.0",
    });
  });
});

describe("the catalog in the repository", () => {
  it.each(["gato/README.md", ".github/README.md"])(
    "has a row in the table of modules of %s",
    (readme) => {
      expect(readText(readme)).toMatch(/^\| `catalog`\s*\| \S/m);
    },
  );
});
