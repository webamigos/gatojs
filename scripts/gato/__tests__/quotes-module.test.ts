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

describe("the quotes manifest", () => {
  const manifest = () => readJson("gato/modules/quotes.json");

  it("is at 0.5.0 and requires the core at 0.129.3 and five modules", () => {
    expect(manifest()).toMatchObject({
      name: "quotes",
      version: "0.5.0",
      requiresCore: ">=0.129.3",
      requires: [
        "contacts",
        "catalog",
        "numbering",
        "workflows",
        "share-links",
      ],
    });
  });

  it("brings no dependencies and no variables", () => {
    expect(manifest()).toMatchObject({
      dependencies: {},
      devDependencies: {},
      env: [],
    });
  });

  it("owns its schema, its route, its pages with the one for a customer, and the feature", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/quotes.prisma",
      "src/app/api/quotes/**",
      "src/app/[locale]/(app)/quotes/**",
      "src/app/[locale]/(shared)/shared/quotes/**",
      "src/features/quotes/**",
    ]);
  });

  it("adds its relations to the organization, users, contacts and the catalog", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "quotes Quote[]" },
      { model: "Organization", field: "quoteVersions QuoteVersion[]" },
      { model: "Organization", field: "quoteItems QuoteItem[]" },
      { model: "Organization", field: "quoteAnswers QuoteAnswer[]" },
      { model: "Organization", field: "quoteSettings QuoteSettings?" },
      { model: "User", field: "ownedQuotes Quote[]" },
      {
        model: "User",
        field:
          'createdQuoteVersions QuoteVersion[] @relation("QuoteVersionCreator")',
      },
      {
        model: "User",
        field:
          'submittedQuoteVersions QuoteVersion[] @relation("QuoteVersionSubmitter")',
      },
      {
        model: "User",
        field:
          'recordedQuoteAnswers QuoteAnswer[] @relation("QuoteAnswerRecorder")',
      },
      { model: "Company", field: "quotes Quote[]" },
      { model: "Person", field: "quotes Quote[]" },
      { model: "ProductVariant", field: "quoteItems QuoteItem[]" },
      { model: "TaxRate", field: "quoteItems QuoteItem[]" },
    ]);
  });

  it("is recorded in .gato/state.json", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules.quotes?.manifest).toMatchObject({
      name: "quotes",
      version: "0.5.0",
    });
  });
});

describe("the quotes in the repository", () => {
  it.each(["gato/README.md", ".github/README.md"])(
    "have a row in the table of modules of %s",
    (readme) => {
      expect(readText(readme)).toMatch(/^\| `quotes`\s*\| \S/m);
    },
  );
});
