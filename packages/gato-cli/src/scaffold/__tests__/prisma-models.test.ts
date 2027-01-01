import { afterAll, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import {
  readHandWrittenPrismaModels,
  readPrismaModels,
  requiredColumns,
  type PrismaModelBlock,
} from "../prisma-models.js";
import { writeProjectFile } from "./fixture-project.js";

afterAll(async () => {
  await removeTempDirs();
});

const ORGANIZATIONS_PRISMA = `// the organizations
model Organization {
  id   String @id @default(uuid(7)) @db.Uuid
  name String

  // gato:relations:start
  apiKeys ApiKey[]
  // gato:relations:end

  @@map("organizations")
}

enum OrgKind {
  PERSONAL
  TEAM
}

// model Ghost {
//   id String @id
// }
`;

const NOTES_PRISMA = `view NoteStats {
  id String @id
}

model Note {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  title          String
  body           String?
  done           Boolean  @default(false)

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("notes")
}
`;

async function schemaProject(): Promise<string> {
  const dir = await makeTempDir("gato-prisma-models-");
  await writeProjectFile(
    dir,
    "prisma/schema/organizations.prisma",
    ORGANIZATIONS_PRISMA,
  );
  await writeProjectFile(dir, "prisma/schema/notes.prisma", NOTES_PRISMA);
  await writeProjectFile(dir, "prisma/schema/README.md", "model Fake {\n}\n");
  return dir;
}

function block(fields: [string, string, string][]): PrismaModelBlock {
  return {
    name: "Task",
    file: "prisma/schema/tasks.prisma",
    fields: fields.map(([name, type, attributes]) => ({
      name,
      type,
      attributes,
    })),
  };
}

describe("readPrismaModels", () => {
  it("returns every model block of every prisma file with its file", async () => {
    const models = await readPrismaModels(await schemaProject());
    expect(models.map((model) => [model.name, model.file]).sort()).toEqual([
      ["Note", "prisma/schema/notes.prisma"],
      ["Organization", "prisma/schema/organizations.prisma"],
    ]);
  });

  it("ignores enums, views, commented models and files that are not prisma", async () => {
    const names = (await readPrismaModels(await schemaProject())).map(
      (model) => model.name,
    );
    expect(names).not.toContain("OrgKind");
    expect(names).not.toContain("NoteStats");
    expect(names).not.toContain("Ghost");
    expect(names).not.toContain("Fake");
  });

  it("reads the fields with name, type and attributes, and skips block attributes, comments and blank lines", async () => {
    const models = await readPrismaModels(await schemaProject());
    const note = models.find((model) => model.name === "Note");
    expect(note?.fields).toEqual([
      {
        name: "id",
        type: "String",
        attributes: "@id @default(uuid(7)) @db.Uuid",
      },
      {
        name: "organizationId",
        type: "String",
        attributes: '@map("organization_id") @db.Uuid',
      },
      { name: "title", type: "String", attributes: "" },
      { name: "body", type: "String?", attributes: "" },
      { name: "done", type: "Boolean", attributes: "@default(false)" },
      {
        name: "organization",
        type: "Organization",
        attributes:
          "@relation(fields: [organizationId], references: [id], onDelete: Cascade)",
      },
    ]);
    const organization = models.find((model) => model.name === "Organization");
    expect(organization?.fields.map((field) => field.name)).toEqual([
      "id",
      "name",
      "apiKeys",
    ]);
    expect(organization?.fields[2]).toEqual({
      name: "apiKeys",
      type: "ApiKey[]",
      attributes: "",
    });
  });

  it("returns nothing when the project has no prisma schema folder", async () => {
    expect(await readPrismaModels(await makeTempDir("gato-empty-"))).toEqual(
      [],
    );
  });
});

describe("readHandWrittenPrismaModels", () => {
  it("leaves out the lines of every region of a file", async () => {
    const dir = await makeTempDir("gato-prisma-models-");
    await writeProjectFile(
      dir,
      "prisma/schema/a.prisma",
      `model Alpha {
  id String @id
  // gato:relations:start
  betas Beta[]
  // gato:relations:end
  name String
}

model Gamma {
  id String @id
  // gato:relations:start
  deltas Delta[]
  // gato:relations:end
  title String
}

model Plain {
  id String @id
}
`,
    );

    const models = await readHandWrittenPrismaModels(dir);

    expect(
      models.map(({ name, fields }) => [
        name,
        fields.map((field) => field.name),
      ]),
    ).toEqual([
      ["Alpha", ["id", "name"]],
      ["Gamma", ["id", "title"]],
      ["Plain", ["id"]],
    ]);
  });
});

describe("requiredColumns", () => {
  const fixedColumns: [string, string, string][] = [
    ["id", "String", "@id @default(uuid(7)) @db.Uuid"],
    ["organizationId", "String", '@map("organization_id") @db.Uuid'],
    ["createdAt", "DateTime", "@default(now())"],
    ["updatedAt", "DateTime", "@updatedAt"],
  ];

  it("keeps only plain required columns without a default", () => {
    const task = block([
      ...fixedColumns,
      ["title", "String", ""],
      ["body", "String?", ""],
      ["done", "Boolean", "@default(false)"],
      ["tags", "String[]", ""],
      ["authorId", "String", "@db.Uuid"],
      ["author", "User", "@relation(fields: [authorId], references: [id])"],
      [
        "organization",
        "Organization",
        "@relation(fields: [organizationId], references: [id], onDelete: Cascade)",
      ],
    ]);
    expect(requiredColumns(task, ["User", "Organization", "Task"])).toEqual([
      "title",
      "authorId",
    ]);
  });

  it("excludes a column maintained by @updatedAt under another name", () => {
    const task = block([
      ...fixedColumns,
      ["touchedAt", "DateTime", "@updatedAt"],
      ["title", "String", ""],
    ]);
    expect(requiredColumns(task, [])).toEqual(["title"]);
  });

  it("keeps a required enum column, because an enum is not a known model", () => {
    const task = block([
      ...fixedColumns,
      ["kind", "NoteKind", ""],
      ["owner", "User", "@relation(fields: [ownerId], references: [id])"],
    ]);
    expect(requiredColumns(task, ["User"])).toEqual(["kind"]);
  });

  it("returns an empty list for a block with only the fixed columns", () => {
    expect(requiredColumns(block(fixedColumns), [])).toEqual([]);
  });

  it("treats an optional column with a default as not required", () => {
    const task = block([["note", "String?", '@default("x")']]);
    expect(requiredColumns(task, [])).toEqual([]);
  });
});
