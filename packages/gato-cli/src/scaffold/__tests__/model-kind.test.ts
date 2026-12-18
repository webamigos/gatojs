import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { usage, type CliDistribution } from "../../cli.js";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
import { readState } from "../../manifest/state.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";

const ORGANIZATIONS_PRISMA = `model Organization {
  id   String @id @default(uuid(7)) @db.Uuid
  name String

  // gato:relations:start
  apiKeys ApiKey[]
  // gato:relations:end

  @@map("organizations")
}
`;

const LEGACY_PRISMA = `model Legacy {
  id String @id @default(uuid(7)) @db.Uuid
}
`;

const NOTE_BLOCK = `model Note {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("notes")
}
`;

const TAG_BLOCK = `model Tag {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("tags")
}
`;

const NOTE_ITEMS_BLOCK = `model Note {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("note_items")
}
`;

const API_KEY_BLOCK = NOTE_BLOCK.replace("model Note", "model ApiKey").replace(
  '@@map("notes")',
  '@@map("api_keys")',
);

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

type ProjectOptions = {
  projectModules?: Record<string, unknown>;
  modules?: Record<string, unknown>;
  withOrganizations?: boolean;
};

async function makeModelProject(options: ProjectOptions = {}): Promise<string> {
  const dir = await makeTempDir("gato-model-");
  const state = {
    ...FIXTURE_STATE,
    modules: { ...FIXTURE_STATE.modules, ...options.modules },
    projectModules: {
      ...FIXTURE_STATE.projectModules,
      ...options.projectModules,
    },
  };
  await writeProjectFile(
    dir,
    ".gato/state.json",
    `${JSON.stringify(state, null, 2)}\n`,
  );
  await writeProjectFile(
    dir,
    "src/features/notes/module.ts",
    'export default { key: "notes" };\n',
  );
  if (options.withOrganizations !== false) {
    await writeProjectFile(
      dir,
      "prisma/schema/organizations.prisma",
      ORGANIZATIONS_PRISMA,
    );
  }
  return dir;
}

beforeEach(async () => {
  projectDir = await makeModelProject();
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

async function run(
  argv: string[],
  options: { dir?: string; distribution?: CliDistribution } = {},
) {
  return runNew({
    argv,
    projectDir: options.dir ?? projectDir,
    distribution: options.distribution ?? "bundle",
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
}

async function runJson(argv: string[], dir?: string) {
  const outcome = await run([...argv, "--json"], { dir });
  return { outcome, report: JSON.parse(outcome.stdout) };
}

function read(path: string, dir = projectDir): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function manifestOf(feature: string, dir = projectDir) {
  const state = await readState(dir);
  return state.projectModules[feature]?.manifest;
}

async function expectRefusal(
  argv: string[],
  message: string,
  dir = projectDir,
) {
  const before = await snapshotDir(dir, []);
  const outcome = await run(argv, { dir });
  expect(outcome.exitCode).toBe(1);
  expect(outcome.stderr).toBe(`Nothing was written:\n- ${message}\n`);
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new model: the first model of a feature", () => {
  it("creates prisma/schema/<feature>.prisma with the exact model block and updates only the state", async () => {
    const { outcome, report } = await runJson(["model", "notes", "Note"]);
    expect(outcome.exitCode).toBe(0);
    expect(report.ok).toBe(true);
    expect(report.created).toEqual(["prisma/schema/notes.prisma"]);
    expect(report.updated).toEqual([".gato/state.json"]);
    expect(await read("prisma/schema/notes.prisma")).toBe(NOTE_BLOCK);
  });

  it("registers the file and the back-relation on Organization in the feature manifest", async () => {
    await run(["model", "notes", "Note"]);
    const manifest = await manifestOf("notes");
    expect(manifest?.files).toEqual([
      "src/features/notes/**",
      "prisma/schema/notes.prisma",
    ]);
    expect(manifest?.schemaRelations).toEqual([
      { model: "Organization", field: "notes Note[]" },
    ]);
  });

  it("keeps the other project modules and the GatoJS modules in the state untouched", async () => {
    await run(["model", "notes", "Note"]);
    const state = await readState(projectDir);
    expect(Object.keys(state.projectModules)).toEqual(["notes"]);
    expect(Object.keys(state.modules).sort()).toEqual(["api-keys", "core"]);
    expect(state.modules.core?.manifest.schemaRelations).toEqual([]);
  });

  it("runs gato generate once, because the relation region of Organization must be refreshed", async () => {
    await run(["model", "notes", "Note"]);
    expect(runGenerate).toHaveBeenCalledTimes(1);
    expect(runGenerate).toHaveBeenCalledWith(projectDir);
  });

  it("does not touch the organizations schema file itself", async () => {
    await run(["model", "notes", "Note"]);
    expect(await read("prisma/schema/organizations.prisma")).toBe(
      ORGANIZATIONS_PRISMA,
    );
  });

  it("maps a multi word model to a snake case plural table and a camel case relation field", async () => {
    await run(["model", "notes", "ApiKey"]);
    expect(await read("prisma/schema/notes.prisma")).toBe(API_KEY_BLOCK);
    expect((await manifestOf("notes"))?.schemaRelations).toEqual([
      { model: "Organization", field: "apiKeys ApiKey[]" },
    ]);
  });

  it("names the migration and the client generation in the next steps and lists no tests", async () => {
    const { report } = await runJson(["model", "notes", "Note"]);
    expect(report.nextSteps).toEqual([
      "npx prisma migrate dev --name add-note",
      "npm run db:generate",
    ]);
    expect(report.tests).toEqual([]);
    expect(report.toTranslate).toEqual([]);
    expect(report.skipped).toEqual([]);
  });

  it("derives the migration name from a multi word model in kebab case", async () => {
    const { report } = await runJson(["model", "notes", "ApiKey"]);
    expect(report.nextSteps).toEqual([
      "npx prisma migrate dev --name add-api-key",
      "npm run db:generate",
    ]);
  });

  it("with --no-generate leaves generate to the user and puts it first in the next steps", async () => {
    const { report } = await runJson([
      "model",
      "notes",
      "Note",
      "--no-generate",
    ]);
    expect(runGenerate).not.toHaveBeenCalled();
    expect(report.nextSteps).toEqual([
      "npm run gato -- generate",
      "npx prisma migrate dev --name add-note",
      "npm run db:generate",
    ]);
  });

  it("with --dry-run reports the plan and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const { outcome, report } = await runJson([
      "model",
      "notes",
      "Note",
      "--dry-run",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(report.dryRun).toBe(true);
    expect(report.created).toEqual(["prisma/schema/notes.prisma"]);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("writes no assembly placeholder", async () => {
    await run(["model", "notes", "Note"]);
    for (const path of ["prisma/schema/notes.prisma", ".gato/state.json"]) {
      const content = await read(path);
      expect(content).not.toContain("Gato Project");
      expect(content).not.toContain("gato-project");
      expect(content).not.toContain("gato_project");
    }
  });
});

describe("gato new model: a second model in the same feature", () => {
  it("keeps the first block byte for byte, adds one empty line and the new block", async () => {
    await run(["model", "notes", "Note"]);
    const outcome = await run(["model", "notes", "Tag"]);
    expect(outcome.exitCode).toBe(0);
    expect(await read("prisma/schema/notes.prisma")).toBe(
      `${NOTE_BLOCK}\n${TAG_BLOCK}`,
    );
  });

  it("adds a second back-relation and lists the file once", async () => {
    await run(["model", "notes", "Note"]);
    await run(["model", "notes", "Tag"]);
    const manifest = await manifestOf("notes");
    expect(manifest?.files).toEqual([
      "src/features/notes/**",
      "prisma/schema/notes.prisma",
    ]);
    expect(manifest?.schemaRelations).toEqual([
      { model: "Organization", field: "notes Note[]" },
      { model: "Organization", field: "tags Tag[]" },
    ]);
  });

  it("reports the file as updated and not as created", async () => {
    await run(["model", "notes", "Note"]);
    const { report } = await runJson(["model", "notes", "Tag"]);
    expect(report.created).toEqual([]);
    expect([...report.updated].sort()).toEqual([
      ".gato/state.json",
      "prisma/schema/notes.prisma",
    ]);
  });

  it("refuses the same model twice and leaves the file as it was", async () => {
    await run(["model", "notes", "Note"]);
    runGenerate.mockClear();
    await expectRefusal(
      ["model", "notes", "Note"],
      "Model Note already exists in prisma/schema/notes.prisma",
    );
  });
});

describe("gato new model: --table", () => {
  it("writes the given table into @@map", async () => {
    await run(["model", "notes", "Note", "--table", "note_items"]);
    expect(await read("prisma/schema/notes.prisma")).toBe(NOTE_ITEMS_BLOCK);
  });

  it("accepts a table with digits and underscores", async () => {
    const outcome = await run([
      "model",
      "notes",
      "Note",
      "--table",
      "note_items_2",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(await read("prisma/schema/notes.prisma")).toContain(
      '@@map("note_items_2")',
    );
  });

  it.each(["Notes", "1notes", "note-items", "_notes", "", "note items"])(
    "refuses the table %j and writes nothing",
    async (table) => {
      await expectRefusal(
        ["model", "notes", "Note", "--table", table],
        `Table name "${table}": use lowercase letters, digits and underscores, start with a letter`,
      );
    },
  );
});

describe("gato new model: refusals", () => {
  it("refuses a model that already exists in another schema file", async () => {
    await expectRefusal(
      ["model", "notes", "Organization"],
      "Model Organization already exists in prisma/schema/organizations.prisma",
    );
  });

  it("finds an existing model in a schema file of any name", async () => {
    await writeProjectFile(
      projectDir,
      "prisma/schema/legacy.prisma",
      LEGACY_PRISMA,
    );
    await expectRefusal(
      ["model", "notes", "Legacy"],
      "Model Legacy already exists in prisma/schema/legacy.prisma",
    );
  });

  it("refuses a model name that does not start with a capital letter", async () => {
    await expectRefusal(
      ["model", "notes", "note"],
      'Model name "note": start with a capital letter, then letters and digits, 2 to 50 characters',
    );
  });

  it.each(["N", "Note-Item", "Note_Item", "Note Item"])(
    "refuses the model name %j",
    async (name) => {
      await expectRefusal(
        ["model", "notes", name],
        `Model name "${name}": start with a capital letter, then letters and digits, 2 to 50 characters`,
      );
    },
  );

  it("refuses a feature that is not a project feature", async () => {
    await expectRefusal(
      ["model", "billing", "Invoice"],
      "Feature billing is not a project feature; run: npm run gato -- new feature billing",
    );
  });

  it("refuses a GatoJS module as the feature", async () => {
    await expectRefusal(
      ["model", "api-keys", "Token"],
      "Feature api-keys is not a project feature; run: npm run gato -- new feature api-keys",
    );
  });

  it("refuses an invalid feature name", async () => {
    await expectRefusal(
      ["model", "Notes", "Note"],
      'Feature name "Notes": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
    );
  });

  it("reports every problem at once", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["model", "billing", "note", "--table", "Notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe(
      'Nothing was written:\n- Feature billing is not a project feature; run: npm run gato -- new feature billing\n- Model name "note": start with a capital letter, then letters and digits, 2 to 50 characters\n- Table name "Notes": use lowercase letters, digits and underscores, start with a letter\n',
    );
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses a run without the model name", async () => {
    const outcome = await run(["model", "notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("Specify the Name\n");
  });

  it("refuses a run without arguments", async () => {
    const outcome = await run(["model"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("Specify the feature\n");
  });

  it("refuses an extra positional and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["model", "notes", "Note", "Extra"]);
    expect(outcome.exitCode).toBe(1);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("refuses an unknown option and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["model", "notes", "Note", "--soft-delete"]);
    expect(outcome.exitCode).toBe(1);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });

  it("returns a refusal as JSON with --json", async () => {
    const { outcome, report } = await runJson(["model", "notes", "note"]);
    expect(outcome.exitCode).toBe(1);
    expect(report).toEqual({
      ok: false,
      problems: [
        'Model name "note": start with a capital letter, then letters and digits, 2 to 50 characters',
      ],
    });
  });

  it("refuses a feature name that tries to leave the schema folder", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["model", "../x", "Note"]);
    expect(outcome.exitCode).toBe(1);
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });
});

describe("gato new model: a relation field another module already declares", () => {
  const billingDeclaring = (field: string, model = "Organization") => ({
    billing: {
      manifest: {
        name: "billing",
        version: "0.1.0",
        description: "Billing",
        files: ["src/features/billing/**"],
        schemaRelations: [{ model, field }],
      },
    },
  });

  it("refuses when a project module declares Organization.notes", async () => {
    const dir = await makeModelProject({
      projectModules: billingDeclaring("notes Memo[]"),
    });
    await expectRefusal(
      ["model", "notes", "Note"],
      "Relation field Organization.notes is already declared by module billing; pass another model name",
      dir,
    );
  });

  it("refuses when an installed GatoJS module declares the field", async () => {
    const dir = await makeModelProject({
      modules: {
        reports: {
          version: "1.0.0",
          manifest: {
            name: "reports",
            version: "1.0.0",
            description: "Reports",
            files: ["src/features/reports/**"],
            schemaRelations: [{ model: "Organization", field: "tags Tag[]" }],
          },
          files: {},
        },
      },
    });
    await expectRefusal(
      ["model", "notes", "Tag"],
      "Relation field Organization.tags is already declared by module reports; pass another model name",
      dir,
    );
  });

  it("compares the field name, not the whole line", async () => {
    const dir = await makeModelProject({
      projectModules: billingDeclaring("notes Note[]"),
    });
    await expectRefusal(
      ["model", "notes", "Note"],
      "Relation field Organization.notes is already declared by module billing; pass another model name",
      dir,
    );
  });

  it("does not refuse when the same field name is declared on another model", async () => {
    const dir = await makeModelProject({
      projectModules: billingDeclaring("notes Memo[]", "User"),
    });
    const outcome = await run(["model", "notes", "Note"], { dir });
    expect(outcome.exitCode).toBe(0);
  });

  it("does not refuse when another module declares a different field", async () => {
    const dir = await makeModelProject({
      projectModules: billingDeclaring("invoices Invoice[]"),
    });
    const outcome = await run(["model", "notes", "Note"], { dir });
    expect(outcome.exitCode).toBe(0);
    expect((await manifestOf("billing", dir))?.schemaRelations).toEqual([
      { model: "Organization", field: "invoices Invoice[]" },
    ]);
  });

  it("does not refuse on the first line of the field name being a prefix of another", async () => {
    const dir = await makeModelProject({
      projectModules: billingDeclaring("notesArchive NoteArchive[]"),
    });
    const outcome = await run(["model", "notes", "Note"], { dir });
    expect(outcome.exitCode).toBe(0);
  });
});

describe("gato new model: no process is spawned", () => {
  it("keeps child_process out of the scaffold sources", async () => {
    const scaffoldDir = dirname(dirname(fileURLToPath(import.meta.url)));
    const sources: string[] = [];
    async function collect(relative: string): Promise<void> {
      const entries = await readdir(join(scaffoldDir, relative), {
        withFileTypes: true,
      });
      for (const entry of entries) {
        const path = join(relative, entry.name);
        if (entry.isDirectory() && entry.name !== "__tests__") {
          await collect(path);
        } else if (entry.name.endsWith(".ts")) {
          sources.push(path);
        }
      }
    }
    await collect(".");
    expect(sources.length).toBeGreaterThan(0);
    for (const path of sources) {
      const content = await readFile(join(scaffoldDir, path), "utf8");
      expect(content, path).not.toContain("child_process");
      expect(content, path).not.toContain("Gato Project");
      expect(content, path).not.toContain("gato-project");
      expect(content, path).not.toContain("gato_project");
    }
    expect(existsSync(join(scaffoldDir, "kinds", "model.ts"))).toBe(true);
  });
});

describe("usage of new model", () => {
  it("the bundle distribution lists the model kind with its option", () => {
    expect(usage("bundle")).toContain(
      "npm run gato -- new model <feature> <Name> [--table <name>]",
    );
  });

  it("the npm distribution lists the model kind with gato", () => {
    expect(usage("npm")).toContain(
      "gato new model <feature> <Name> [--table <name>]",
    );
  });

  it("registers model as a kind of gato new next to feature", async () => {
    expect(SCAFFOLD_KINDS.map((kind) => kind.name).slice(0, 3)).toEqual([
      "feature",
      "model",
      "page",
    ]);
    const model = SCAFFOLD_KINDS.find((kind) => kind.name === "model");
    expect(model?.positionals).toEqual(["feature", "Name"]);
  });
});
