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

  it("names the module and requires no other module", () => {
    expect(manifest()).toMatchObject({
      name: "workflows",
      version: expect.stringMatching(/^\d+\.\d+\.\d+$/),
      requires: [],
    });
  });

  it("requires a lowest version of the core", () => {
    expect(manifest().requiresCore).toMatch(/^>=\d+\.\d+\.\d+$/);
  });

  it("owns the schema, the feature and the waiting page", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/workflows.prisma",
      "src/features/workflows/**",
      "src/app/[locale]/(app)/waiting/**",
    ]);
  });

  it("adds the history and the mail settings to an organization and to a user", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "Organization", field: "statusChanges StatusChange[]" },
      { model: "User", field: "statusChanges StatusChange[]" },
      {
        model: "Organization",
        field: "workflowMailSettings WorkflowMailSetting[]",
      },
      { model: "User", field: "workflowMailSettings WorkflowMailSetting[]" },
    ]);
  });
});

describe("workflows in the repository", () => {
  it("has a history that outlives the actor and a mail setting that goes with the person", () => {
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
      'approvalRound String? @map("approval_round")',
      'approvalFor String[] @default([]) @map("approval_for")',
      'keptValues Json? @map("kept_values")',
      'importedAuthor String? @map("imported_author")',
      "organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)",
      "actor User? @relation(fields: [actorUserId], references: [id], onDelete: SetNull)",
      "@@unique([organizationId, approvalRound, actorUserId])",
      "@@index([organizationId, workflow, recordId, createdAt])",
      "@@index([actorUserId])",
      '@@map("status_changes")',
      "}",
      "model WorkflowMailSetting {",
      "id String @id @default(uuid(7)) @db.Uuid",
      'organizationId String @map("organization_id") @db.Uuid',
      'userId String @map("user_id") @db.Uuid',
      "enabled Boolean @default(true)",
      'lastSentAt DateTime? @map("last_sent_at") @db.Timestamptz',
      "organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)",
      "user User @relation(fields: [userId], references: [id], onDelete: Cascade)",
      "@@unique([organizationId, userId])",
      "@@index([userId])",
      '@@map("workflow_mail_settings")',
      "}",
    ]);
  });

  it.each(["prisma/schema/organizations.prisma", "prisma/schema/auth.prisma"])(
    "has the generated relations in %s",
    (schemaFile) => {
      expect(generatedRelations(schemaFile)).toEqual(
        expect.arrayContaining([
          "statusChanges StatusChange[]",
          "workflowMailSettings WorkflowMailSetting[]",
        ]),
      );
    },
  );

  it("is recorded in .gato/state.json with the same manifest", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<string, { manifest: Record<string, unknown> }>;
    };

    const { version, requiresCore, files } = readJson(
      "gato/modules/workflows.json",
    );
    expect(state.modules.workflows?.manifest).toMatchObject({
      name: "workflows",
      version,
      requiresCore,
      files,
    });
  });

  it("is an experimental module in the list of extension points", () => {
    expect(
      readJson("src/features/workflows/extension-points.json"),
    ).toMatchObject({
      stability: "experimental",
      description: expect.stringMatching(/\S/),
    });
    expect(readText("EXTENSION_POINTS.md")).toMatch(
      /^\| `workflows` \| workflows \| experimental \| \S.* \|$/m,
    );
  });

  it.each([
    "workflows.waiting-digest",
    "workflows.waiting-digest-daily",
    "workflows.expire",
    "workflows.expire-overdue",
  ])("has %s in the list of extension points", (name) => {
    const names = readText("EXTENSION_POINTS.md")
      .split("\n")
      .map((line) => line.split("|")[1]?.trim());

    expect(names).toContain(`\`${name}\``);
  });
});
