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

describe("the contacts manifest", () => {
  const manifest = () => readJson("gato/modules/contacts.json");

  it("names the module, is at 0.3.0 and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "contacts",
      version: "0.3.0",
      requires: [],
    });
  });

  it("requires the core at 0.129.2", () => {
    expect(manifest().requiresCore).toBe(">=0.129.2");
  });

  it("brings no dependencies and no variables", () => {
    expect(manifest()).toMatchObject({
      dependencies: {},
      devDependencies: {},
      env: [],
    });
  });

  it("owns its schema, its pages, its route and the feature", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/contacts.prisma",
      "src/app/[locale]/(app)/contacts/**",
      "src/app/api/contacts/**",
      "src/features/contacts/**",
    ]);
  });

  it("adds five relations to the organization and two to the user", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "contactCompanies Company[]" },
      { model: "Organization", field: "contactCompanyGroups CompanyGroup[]" },
      { model: "Organization", field: "contactPeople Person[]" },
      { model: "Organization", field: "contactCompanyPeople CompanyPerson[]" },
      { model: "Organization", field: "contactEntries ContactEntry[]" },
      { model: "User", field: "ownedCompanies Company[]" },
      { model: "User", field: "contactEntries ContactEntry[]" },
    ]);
  });

  it("is recorded in .gato/state.json", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules.contacts?.manifest).toMatchObject({
      name: "contacts",
      version: "0.3.0",
    });
  });
});

describe("contacts in the repository", () => {
  it.each(["gato/README.md", ".github/README.md"])(
    "has a row in the table of modules of %s",
    (readme) => {
      expect(readText(readme)).toMatch(/^\| `contacts`\s*\| \S/m);
    },
  );

  it("has the check of a company from another module under the mutation gate", () => {
    expect(readJson("mutation-gate.json").critical).toContain(
      "src/features/contacts/services/references.ts",
    );
  });
});
