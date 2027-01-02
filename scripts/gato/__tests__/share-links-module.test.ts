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

describe("the share-links manifest", () => {
  const manifest = () => readJson("gato/modules/share-links.json");

  it("names the module, is at 0.2.1 and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "share-links",
      version: "0.2.1",
      requires: [],
    });
  });

  it("requires the core at 0.129.0", () => {
    expect(manifest().requiresCore).toBe(">=0.129.0");
  });

  it("brings no dependencies and no variables", () => {
    expect(manifest()).toMatchObject({
      dependencies: {},
      devDependencies: {},
      env: [],
    });
  });

  it("owns its schema, the feature and the frame of public pages", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/share-links.prisma",
      "src/app/[locale]/(shared)/error.tsx",
      "src/app/[locale]/(shared)/layout.tsx",
      "src/app/[locale]/(shared)/not-found.tsx",
      "src/features/share-links/**",
    ]);
  });

  it("adds two relations to the user and two to the organization", () => {
    expect(manifest().schemaRelations).toEqual([
      {
        model: "User",
        field: 'createdShareLinks ShareLink[] @relation("ShareLinkCreator")',
      },
      {
        model: "User",
        field: 'revokedShareLinks ShareLink[] @relation("ShareLinkRevoker")',
      },
      { model: "Organization", field: "shareLinks ShareLink[]" },
      { model: "Organization", field: "shareLinkOpenings ShareLinkOpening[]" },
    ]);
  });

  it("is recorded in .gato/state.json", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules["share-links"]?.manifest).toMatchObject({
      name: "share-links",
      version: "0.2.1",
    });
  });
});

describe("share-links in the repository", () => {
  it.each(["gato/README.md", ".github/README.md"])(
    "has a row in the table of modules of %s",
    (readme) => {
      expect(readText(readme)).toMatch(/^\| `share-links`\s*\| \S/m);
    },
  );

  it("is under the mutation gate", () => {
    expect(readJson("mutation-gate.json").critical).toContain(
      "src/features/share-links/",
    );
  });
});
