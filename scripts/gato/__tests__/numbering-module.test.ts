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

function schemaLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter((line) => line !== "");
}

describe("the numbering manifest", () => {
  const manifest = () => readJson("gato/modules/numbering.json");

  it("names the module, is at 0.1.0 and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "numbering",
      version: "0.1.0",
      requires: [],
    });
  });

  it("requires core 0.89.1 or newer", () => {
    expect(manifest().requiresCore).toBe(">=0.89.1");
  });

  it("owns the schema and the feature", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/numbering.prisma",
      "src/features/numbering/**",
    ]);
  });

  it("adds only the counters of an organization to the core schema", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "numberSequences NumberSequence[]" },
    ]);
  });
});

describe("numbering in the repository", () => {
  it("has one counter for each organization, key and period, deleted with the organization", () => {
    expect(schemaLines(readText("prisma/schema/numbering.prisma"))).toEqual([
      "model NumberSequence {",
      "id String @id @default(uuid(7)) @db.Uuid",
      'organizationId String @map("organization_id") @db.Uuid',
      "key String",
      "period String",
      'lastValue Int @map("last_value")',
      'updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz',
      "organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)",
      "@@unique([organizationId, key, period])",
      '@@map("number_sequences")',
      "}",
    ]);
  });

  it("has the generated Organization relation", () => {
    const region = readText("prisma/schema/organizations.prisma")
      .split("// gato:relations:start")[1]
      ?.split("// gato:relations:end")[0];

    expect(schemaLines(region ?? "")).toContain(
      "numberSequences NumberSequence[]",
    );
  });

  it("is recorded in .gato/state.json with its 0.1.0 manifest", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules.numbering?.manifest).toMatchObject({
      name: "numbering",
      version: "0.1.0",
      requiresCore: ">=0.89.1",
    });
  });
});
