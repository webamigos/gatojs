import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import {
  makeDataProject,
  NOTE_BLOCK,
  ORGANIZATIONS_PRISMA,
  TAG_BLOCK,
} from "./data-project.js";

const ORGANIZATIONS_WITH_MODULE_SETUPS = `model Organization {
  id           String @id @default(uuid(7)) @db.Uuid
  name         String

  moduleSetups ModuleSetup[]

  @@map("organizations")
}
`;

const ORGANIZATIONS_WITHOUT_NOTES = `model Organization {
  id   String @id @default(uuid(7)) @db.Uuid
  name String

  @@map("organizations")
}
`;

const ORGANIZATIONS_THEN_OTHER = `model Organization {
  id   String @id @default(uuid(7)) @db.Uuid
  name String

  @@map("organizations")
}

model Other {
  id    String @id @default(uuid(7)) @db.Uuid
  notes Note[]

  @@map("others")
}
`;

const OTHER_THEN_ORGANIZATION = `model Other {
  id String @id @default(uuid(7)) @db.Uuid

  @@map("others")
}

model Organization {
  id           String @id @default(uuid(7)) @db.Uuid
  name         String

  moduleSetups ModuleSetup[]

  @@map("organizations")
}
`;

const LEGACY_WITH_TABLE = (table: string): string =>
  `model Legacy {
  id String @id @default(uuid(7)) @db.Uuid

  @@map("${table}")
}
`;

let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(() => {
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function expectRefusal(dir: string, argv: string[], problem: string) {
  const before = await snapshotDir(dir, []);
  const outcome = await runNew({
    argv,
    projectDir: dir,
    distribution: "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
  expect(outcome.exitCode).toBe(1);
  expect(outcome.stderr).toBe(`Nothing was written:\n- ${problem}\n`);
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new model: a relation field Organization already declares", () => {
  it("refuses ModuleSetup when organizations.prisma declares moduleSetups", async () => {
    const dir = await makeDataProject({
      notesPrisma: null,
      files: {
        "prisma/schema/organizations.prisma": ORGANIZATIONS_WITH_MODULE_SETUPS,
      },
    });
    await expectRefusal(
      dir,
      ["model", "notes", "ModuleSetup"],
      "Relation field Organization.moduleSetups already exists in prisma/schema/organizations.prisma; pass another model name",
    );
  });

  it("does not refuse a model whose field the schema does not declare", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    const outcome = await runNew({
      argv: ["model", "notes", "ModuleSetup"],
      projectDir: dir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.exitCode).toBe(0);
  });
});

describe("gato new model: a schema file with two models", () => {
  it("does not clash when only the other model declares the field", async () => {
    const dir = await makeDataProject({
      notesPrisma: null,
      files: { "prisma/schema/organizations.prisma": ORGANIZATIONS_THEN_OTHER },
    });
    const outcome = await runNew({
      argv: ["model", "notes", "Note"],
      projectDir: dir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.stderr).toBe("");
    expect(outcome.exitCode).toBe(0);
  });

  it("still finds the clash when Organization is the second block", async () => {
    const dir = await makeDataProject({
      notesPrisma: null,
      files: { "prisma/schema/organizations.prisma": OTHER_THEN_ORGANIZATION },
    });
    await expectRefusal(
      dir,
      ["model", "notes", "ModuleSetup"],
      "Relation field Organization.moduleSetups already exists in prisma/schema/organizations.prisma; pass another model name",
    );
  });
});

describe("gato new model: a table another model already maps", () => {
  it("refuses a --table that another model maps with @@map", async () => {
    const dir = await makeDataProject({
      notesPrisma: null,
      files: { "prisma/schema/legacy.prisma": LEGACY_WITH_TABLE("note_items") },
    });
    await expectRefusal(
      dir,
      ["model", "notes", "Note", "--table", "note_items"],
      "Table note_items is already mapped by model Legacy in prisma/schema/legacy.prisma; pass another --table",
    );
  });

  it("refuses the default table when another model maps it", async () => {
    const dir = await makeDataProject({
      notesPrisma: null,
      files: { "prisma/schema/legacy.prisma": LEGACY_WITH_TABLE("notes") },
    });
    await expectRefusal(
      dir,
      ["model", "notes", "Note"],
      "Table notes is already mapped by model Legacy in prisma/schema/legacy.prisma; pass another --table",
    );
  });

  it("allows a table no model maps", async () => {
    const dir = await makeDataProject({
      notesPrisma: null,
      files: {
        "prisma/schema/organizations.prisma": ORGANIZATIONS_WITHOUT_NOTES,
        "prisma/schema/legacy.prisma": LEGACY_WITH_TABLE("legacies"),
      },
    });
    const outcome = await runNew({
      argv: ["model", "notes", "Note", "--table", "note_items"],
      projectDir: dir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.exitCode).toBe(0);
  });
});

describe("gato new model: appending to a schema file that ends in a blank line", () => {
  it("leaves exactly one blank line between the blocks", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n`,
      files: { "prisma/schema/organizations.prisma": ORGANIZATIONS_PRISMA },
    });
    const outcome = await runNew({
      argv: ["model", "notes", "Tag"],
      projectDir: dir,
      distribution: "bundle",
      kinds: SCAFFOLD_KINDS,
      runGenerate,
    });
    expect(outcome.exitCode).toBe(0);
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    expect(
      await readFile(join(dir, "prisma/schema/notes.prisma"), "utf8"),
    ).toBe(`${NOTE_BLOCK}\n${TAG_BLOCK}`);
  });
});
