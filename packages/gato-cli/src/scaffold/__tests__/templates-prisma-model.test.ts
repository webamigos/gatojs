import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  modelTemplate,
  relationFieldName,
  snakePlural,
} from "../templates/prisma-model.js";

const NOTE_BLOCK = `model Note {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("notes")
}
`;

const API_KEY_BLOCK = `model ApiKey {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("note_items")
}
`;

describe("modelTemplate", () => {
  it("writes a native uuid v7 id, a required organization column with its index, timestamps and a cascading relation", () => {
    expect(modelTemplate({ model: "Note", table: "notes" })).toBe(NOTE_BLOCK);
  });

  it("uses the model name in the block and the given table in @@map", () => {
    expect(modelTemplate({ model: "ApiKey", table: "note_items" })).toBe(
      API_KEY_BLOCK,
    );
  });
});

describe("snakePlural", () => {
  it.each([
    ["Note", "notes"],
    ["ApiKey", "api_keys"],
    ["Category", "categories"],
    ["Day", "days"],
    ["Box", "boxes"],
    ["Match", "matches"],
    ["Status", "statuses"],
    ["OrderItem", "order_items"],
  ])("turns %s into %s", (model, table) => {
    expect(snakePlural(model)).toBe(table);
  });
});

describe("relationFieldName", () => {
  it.each([
    ["Note", "notes"],
    ["ApiKey", "apiKeys"],
    ["Category", "categories"],
    ["OrderItem", "orderItems"],
    ["Status", "statuses"],
  ])("turns %s into %s", (model, field) => {
    expect(relationFieldName(model)).toBe(field);
  });
});

const regularWord = fc
  .stringMatching(/^[a-z]{1,8}[bdfgkmnprtu]$/)
  .filter((word) => word.length >= 2);

describe("naming invariants", () => {
  test.prop([regularWord])(
    "a regular word becomes its lower case form plus s",
    (word) => {
      const model = `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
      expect(snakePlural(model)).toBe(`${word}s`);
      expect(relationFieldName(model)).toBe(`${word}s`);
    },
  );

  test.prop([fc.stringMatching(/^[A-Z][A-Za-z0-9]{1,20}$/)])(
    "the table is always a valid table name",
    (model) => {
      expect(snakePlural(model)).toMatch(/^[a-z][a-z0-9_]*$/);
    },
  );

  test.prop([fc.stringMatching(/^[A-Z][A-Za-z0-9]{1,20}$/)])(
    "the relation field starts with a lower case letter",
    (model) => {
      expect(relationFieldName(model)).toMatch(/^[a-z][A-Za-z0-9]*$/);
    },
  );
});
