// @vitest-environment node
import { PrismaPg } from "@prisma/adapter-pg";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { withRelationCardinality } from "../relation-cardinality";
import type { ScopeDataModel, ScopeField } from "../tenant-scope";
import { readScopeDataModel } from "../tenant-scope-extension";

const DATA_MODEL: ScopeDataModel = {
  Invoice: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "tags", kind: "scalar", type: "String" },
      { name: "customer", kind: "object", type: "Customer" },
      { name: "lines", kind: "object", type: "InvoiceLine" },
    ],
  },
  InvoiceLine: {
    fields: [{ name: "invoice", kind: "object", type: "Invoice" }],
  },
};

const PLAN_SCHEMA =
  "model Invoice {\n  customer Customer? @relation(fields: [customerId], references: [id])\n  lines InvoiceLine[]\n}";

function fieldOf(
  dataModel: ScopeDataModel,
  model: string,
  name: string,
): ScopeField | undefined {
  return dataModel[model]?.fields.find((field) => field.name === name);
}

function invoiceCardinality(inlineSchema: string) {
  const dataModel = withRelationCardinality(DATA_MODEL, inlineSchema);
  return {
    customer: fieldOf(dataModel, "Invoice", "customer")?.isList,
    lines: fieldOf(dataModel, "Invoice", "lines")?.isList,
  };
}

describe("withRelationCardinality", () => {
  it("tells a to-one relation from a list", () => {
    expect(invoiceCardinality(PLAN_SCHEMA)).toEqual({
      customer: false,
      lines: true,
    });
  });

  it.each([
    [
      "a required relation",
      "model Invoice {\n  customer Customer @relation(fields: [customerId], references: [id])\n  lines InvoiceLine[]\n}",
    ],
    [
      "aligned columns",
      "model Invoice {\n  customer   Customer?     @relation(fields: [customerId], references: [id])\n  lines      InvoiceLine[]\n}",
    ],
    [
      "a commented line before the field",
      "model Invoice {\n  // customer Customer[]\n  customer Customer?\n  // lines InvoiceLine?\n  lines InvoiceLine[]\n}",
    ],
    [
      "a doc comment before the field",
      "model Invoice {\n  /// customer Customer[]\n  customer Customer?\n  lines InvoiceLine[]\n}",
    ],
    [
      "brackets in a comment after the field",
      "model Invoice {\n  customer Customer? // was Customer[]\n  lines InvoiceLine[] // was InvoiceLine?\n}",
    ],
    [
      "a brace in a default value before the relations",
      'model Invoice {\n  data Json @default("{}")\n  customer Customer?\n  lines InvoiceLine[]\n}',
    ],
    [
      "the same field names in other models",
      "model InvoiceDraft {\n  customer Customer[]\n  lines InvoiceLine?\n}\n\nmodel Invoice {\n  customer Customer?\n  lines InvoiceLine[]\n}\n\nmodel Archive {\n  customer Customer[]\n  lines InvoiceLine?\n}",
    ],
  ])("reads the schema text with %s", (_label, inlineSchema) => {
    expect(invoiceCardinality(inlineSchema)).toEqual({
      customer: false,
      lines: true,
    });
  });

  it.each([
    ["the text is empty", ""],
    ["the model is missing", "model Customer {\n  id String @id\n}"],
    ["the field is missing", "model Invoice {\n  id String @id\n}"],
    [
      "the field is only in a comment",
      "model Invoice {\n  id String @id\n  // customer Customer?\n  // lines InvoiceLine[]\n}",
    ],
    [
      "only another model has the field",
      "model Archive {\n  customer Customer?\n  lines InvoiceLine[]\n}",
    ],
  ])("sets no isList when %s", (_label, inlineSchema) => {
    expect(invoiceCardinality(inlineSchema)).toEqual({
      customer: undefined,
      lines: undefined,
    });
  });

  it.each([
    [
      "a list in a block comment before them",
      "model Invoice {\n  /*\n  customer Customer[]\n  lines InvoiceLine[]\n  */\n  customer Customer?\n  lines InvoiceLine?\n}",
    ],
    [
      "a list in a block comment after them",
      "model Invoice {\n  customer Customer?\n  lines InvoiceLine?\n  /*\n  customer Customer[]\n  lines InvoiceLine[]\n  */\n}",
    ],
  ])("reads both fields as to-one with %s", (_label, inlineSchema) => {
    expect(invoiceCardinality(inlineSchema)).toEqual({
      customer: false,
      lines: false,
    });
  });

  it.each([
    [
      "a to-one relation in block comments around the fields",
      "model Invoice {\n  /*\n  customer Customer?\n  lines InvoiceLine?\n  */\n  customer Customer[]\n  lines InvoiceLine[]\n  /*\n  customer Customer\n  lines InvoiceLine\n  */\n}",
    ],
  ])("reads both fields as lists with %s", (_label, inlineSchema) => {
    expect(invoiceCardinality(inlineSchema)).toEqual({
      customer: true,
      lines: true,
    });
  });

  it.each([
    [
      "a commented model line inside the model",
      "model Invoice {\n  // model Archive {\n  customer Customer?\n  lines InvoiceLine[]\n}",
    ],
    [
      "a model line in a block comment inside the model",
      "model Invoice {\n  /*\n  model Archive {\n  */\n  customer Customer?\n  lines InvoiceLine[]\n}",
    ],
    [
      "a brace in a block comment that starts after a field",
      "model Invoice {\n  id String @id /* old\n  customer Customer[]\n  lines InvoiceLine\n  }\n  */\n  customer Customer?\n  lines InvoiceLine[]\n}",
    ],
    [
      "fields on the lines where block comments end",
      "model Invoice {\n  /*\n  customer Customer[]\n  */ customer Customer?\n  /*\n  lines InvoiceLine\n  */ lines InvoiceLine[]\n}",
    ],
    [
      "a block comment between the name and the type",
      "model Invoice {\n  customer /* Customer[] */ Customer?\n  lines /* InvoiceLine */ InvoiceLine[]\n}",
    ],
    [
      "a line comment that holds the start of a block comment",
      "model Invoice {\n  // files in src/*\n  customer Customer?\n  lines InvoiceLine[]\n  /* the end */\n}",
    ],
    [
      "comment signs inside default values",
      'model Invoice {\n  path String @default("/*")\n  customer Customer?\n  lines InvoiceLine[]\n  cron String @default("*/5 * * * *")\n  url String @default("https://example.com")\n}',
    ],
    [
      "an escaped quote in a default value",
      'model Invoice {\n  quote String @default("\\"")\n  brace String @default("}")\n  customer Customer?\n  lines InvoiceLine[]\n}',
    ],
    [
      "a brace before an escaped quote",
      'model Invoice {\n  brace String @default("} \\"")\n  customer Customer?\n  lines InvoiceLine[]\n}',
    ],
    [
      "a comment sign before an escaped quote",
      'model Invoice {\n  path String @default("/* \\"")\n  customer Customer?\n  lines InvoiceLine[]\n  end String @default("*/")\n}',
    ],
    [
      "an escaped backslash at the end of a string",
      'model Invoice {\n  path String @default("\\\\")\n  brace String @default("}")\n  customer Customer?\n  lines InvoiceLine[]\n}',
    ],
  ])("reads the fields next to %s", (_label, inlineSchema) => {
    expect(invoiceCardinality(inlineSchema)).toEqual({
      customer: false,
      lines: true,
    });
  });

  it("does not read a model from a block comment", () => {
    expect(
      invoiceCardinality(
        "/*\nmodel Invoice {\n  customer Customer?\n  lines InvoiceLine[]\n}\n*/\nmodel Archive {\n  id String @id\n}",
      ),
    ).toEqual({ customer: undefined, lines: undefined });
  });

  it("keeps a to-one relation that a block comment repeats as to-one", () => {
    expect(
      invoiceCardinality(
        "model Invoice {\n  /*\n  customer Customer\n  */\n  customer Customer?\n  lines InvoiceLine[]\n}",
      ),
    ).toEqual({ customer: false, lines: true });
  });

  it("does not describe a relation named undefined that the text does not have", () => {
    const dataModel = withRelationCardinality(
      {
        Invoice: {
          fields: [{ name: "undefined", kind: "object", type: "Customer" }],
        },
      },
      "model Invoice {\n  id String @id\n\n  @@index([id])\n}",
    );

    expect(fieldOf(dataModel, "Invoice", "undefined")).toEqual({
      name: "undefined",
      kind: "object",
      type: "Customer",
    });
  });

  it("finds the other side of a self relation whose key field comes first", () => {
    const dataModel = withRelationCardinality(
      {
        Organization: {
          fields: [
            {
              name: "parent",
              kind: "object",
              type: "Organization",
              relationName: "tree",
            },
            {
              name: "child",
              kind: "object",
              type: "Organization",
              relationName: "tree",
            },
          ],
        },
      },
      'model Organization {\n  parent Organization? @relation("tree", fields: [parentId], references: [id])\n  child Organization? @relation("tree")\n}',
    );

    expect(fieldOf(dataModel, "Organization", "parent")?.opposite).toEqual({
      isList: false,
      holdsForeignKey: false,
      holdsOrganizationKey: false,
    });
    expect(fieldOf(dataModel, "Organization", "child")?.opposite).toEqual({
      isList: false,
      holdsForeignKey: true,
      holdsOrganizationKey: false,
    });
  });

  it("finds the other side when both models name the field alike", () => {
    const dataModel = withRelationCardinality(
      {
        Left: { fields: [{ name: "pair", kind: "object", type: "Right" }] },
        Right: { fields: [{ name: "pair", kind: "object", type: "Left" }] },
      },
      "model Left {\n  pair Right?\n}\n\nmodel Right {\n  pair Left @relation(fields: [leftId], references: [id])\n}",
    );

    expect(fieldOf(dataModel, "Left", "pair")?.opposite).toEqual({
      isList: false,
      holdsForeignKey: true,
      holdsOrganizationKey: false,
    });
  });

  it("does not describe a scalar list as a relation", () => {
    const dataModel = withRelationCardinality(
      DATA_MODEL,
      "model Invoice {\n  tags String[]\n  customer Customer?\n}",
    );

    expect(fieldOf(dataModel, "Invoice", "tags")).toEqual({
      name: "tags",
      kind: "scalar",
      type: "String",
    });
  });

  it("does not change the data model of the client", () => {
    withRelationCardinality(DATA_MODEL, PLAN_SCHEMA);

    expect(DATA_MODEL.Invoice?.fields).toEqual([
      { name: "id", kind: "scalar", type: "String" },
      { name: "tags", kind: "scalar", type: "String" },
      { name: "customer", kind: "object", type: "Customer" },
      { name: "lines", kind: "object", type: "InvoiceLine" },
    ]);
  });

  test.prop([fc.stringMatching(/^[ -~]*$/)])(
    "ignores any text of a comment line",
    (comment) => {
      expect(
        invoiceCardinality(
          `model Invoice {\n  // ${comment}\n  customer Customer?\n  lines InvoiceLine[]\n}`,
        ),
      ).toEqual({ customer: false, lines: true });
    },
  );
});

describe("whether a field is optional", () => {
  const MODEL: ScopeDataModel = {
    Invoice: {
      fields: [
        { name: "archivedAt", kind: "scalar", type: "DateTime" },
        { name: "customer", kind: "object", type: "Customer" },
        { name: "lines", kind: "object", type: "InvoiceLine" },
      ],
    },
  };

  function isOptional(name: string, line: string): boolean {
    const dataModel = withRelationCardinality(
      MODEL,
      `model Draft {\n  archivedAt DateTime\n}\n\nmodel Invoice {\n  id String @id\n  ${line}\n  note String?\n}`,
    );
    return fieldOf(dataModel, "Invoice", name)?.isOptional === true;
  }

  it.each([
    ["archivedAt", "archivedAt DateTime?"],
    ["archivedAt", "archivedAt   DateTime?   @db.Timestamptz"],
    ["archivedAt", 'archivedAt DateTime? @map("archived_at")'],
    ["archivedAt", "archivedAt /* DateTime */ DateTime?"],
    ["customer", "customer Customer? @relation(fields: [a], references: [id])"],
  ])("is read for %s from %s", (name, line) => {
    expect(isOptional(name, line)).toBe(true);
  });

  it.each([
    ["archivedAt", "archivedAt DateTime"],
    ["archivedAt", "archivedAt DateTime @default(now())"],
    ["archivedAt", "archivedAt DateTime // was DateTime?"],
    ["archivedAt", 'archivedAt DateTime @map("archived?")'],
    ["archivedAt", "// archivedAt DateTime?"],
    ["customer", "customer Customer @relation(fields: [a], references: [id])"],
    ["lines", "lines InvoiceLine[]"],
  ])("is not claimed for %s from %s", (name, line) => {
    expect(isOptional(name, line)).toBe(false);
  });

  it("keeps the name, the kind and the type of a scalar field", () => {
    expect(
      fieldOf(
        withRelationCardinality(
          MODEL,
          "model Invoice {\n  archivedAt DateTime?\n}",
        ),
        "Invoice",
        "archivedAt",
      ),
    ).toMatchObject({ name: "archivedAt", kind: "scalar", type: "DateTime" });
  });
});

describe("the cardinality of the generated client", () => {
  function clientSeenByAnExtension(): unknown {
    let seen: unknown;
    new PrismaClient({
      adapter: new PrismaPg({ host: "localhost" }),
    }).$extends(
      Prisma.defineExtension((client) => {
        seen = client;
        return client.$extends({});
      }),
    );
    return seen;
  }

  function generatedModel(): ScopeDataModel {
    const client = clientSeenByAnExtension();
    const { inlineSchema } = (
      client as { _engineConfig: { inlineSchema: string } }
    )._engineConfig;
    return withRelationCardinality(readScopeDataModel(client), inlineSchema);
  }

  it("is known for every relation", () => {
    const relations = Object.entries(generatedModel()).flatMap(
      ([model, { fields }]) =>
        fields
          .filter((field) => field.kind === "object")
          .map((field) => ({
            relation: `${model}.${field.name}`,
            isList: field.isList,
          })),
    );

    expect(relations.length).toBeGreaterThan(8);
    expect(
      relations.filter(({ isList }) => typeof isList !== "boolean"),
    ).toEqual([]);
  });

  it.each([
    ["Organization", "members", true],
    ["Organization", "invitations", true],
    ["User", "members", true],
    ["Member", "organization", false],
    ["Member", "user", false],
    ["OrganizationModuleSetup", "organization", false],
  ])("of %s.%s is isList %s", (model, field, isList) => {
    expect(fieldOf(generatedModel(), model, field)?.isList).toBe(isList);
  });
});
