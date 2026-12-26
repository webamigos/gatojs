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

function generatedRelations(schemaFile: string): string[] {
  const region = readText(schemaFile)
    .split("// gato:relations:start")[1]
    ?.split("// gato:relations:end")[0];
  return schemaLines(region ?? "");
}

describe("the workflows manifest", () => {
  const manifest = () => readJson("gato/modules/workflows.json");

  it("names the module, is at 0.1.0 and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "workflows",
      version: "0.1.0",
      requires: [],
    });
  });

  it("requires core 0.99.0 or newer", () => {
    expect(manifest().requiresCore).toBe(">=0.99.0");
  });

  it("owns the schema and the feature", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/workflows.prisma",
      "src/features/workflows/**",
    ]);
  });

  it("adds the history to an organization and to its actor", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "statusChanges StatusChange[]" },
      { model: "User", field: "statusChanges StatusChange[]" },
    ]);
  });
});

describe("workflows in the repository", () => {
  it("has a history that goes with the organization and outlives the actor", () => {
    expect(schemaLines(readText("prisma/schema/workflows.prisma"))).toEqual([
      "model StatusChange {",
      "id String @id @default(uuid(7)) @db.Uuid",
      'organizationId String @map("organization_id") @db.Uuid',
      "workflow String",
      'recordId String @map("record_id") @db.Uuid',
      "transition String?",
      'fromStatus String? @map("from_status")',
      'toStatus String @map("to_status")',
      "reason String?",
      'source String @default("user")',
      'actorUserId String? @map("actor_user_id") @db.Uuid',
      'serviceMode Boolean @default(false) @map("service_mode")',
      'impersonatedBy String? @map("impersonated_by") @db.Uuid',
      'createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz',
      "organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)",
      "actor User? @relation(fields: [actorUserId], references: [id], onDelete: SetNull)",
      "@@index([organizationId, workflow, recordId, createdAt])",
      "@@index([actorUserId])",
      '@@map("status_changes")',
      "}",
    ]);
  });

  it.each(["prisma/schema/organizations.prisma", "prisma/schema/auth.prisma"])(
    "has the generated relation in %s",
    (schemaFile) => {
      expect(generatedRelations(schemaFile)).toContain(
        "statusChanges StatusChange[]",
      );
    },
  );

  it("is recorded in .gato/state.json with its 0.1.0 manifest", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    expect(state.modules.workflows?.manifest).toMatchObject({
      name: "workflows",
      version: "0.1.0",
      requiresCore: ">=0.99.0",
    });
  });

  it("is an experimental module in the list of extension points", () => {
    expect(readJson("src/features/workflows/extension-points.json")).toEqual({
      stability: "experimental",
      description: expect.stringMatching(/\S/),
    });
    expect(readText("EXTENSION_POINTS.md")).toMatch(
      /^\| `workflows` \| workflows \| experimental \| \S.* \|$/m,
    );
  });
});
