import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { usage, type CliDistribution } from "../../cli.js";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import {
  ARCHIVE_NOTES_COMMAND,
  CREATE_NOTE_COMMAND,
  CREATE_NOTE_COMMAND_WITH_PERMISSION,
  DELETE_NOTE_COMMAND,
  FEATURE_CATALOG,
  FEATURE_MODULE,
  makeDataProject,
  MODULE_WITH_PERMISSION,
  NOTE_BLOCK,
  NOTE_WITH_OPTIONAL_BLOCK,
  NOTE_WITH_TITLE_BLOCK,
  TAG_BLOCK,
  UPDATE_NOTE_COMMAND,
} from "./data-project.js";

const COMMANDS_DIR = "src/features/notes/services/commands";
const CREATE_PATH = `${COMMANDS_DIR}/create-note-command.ts`;
const SCHEMAS_PATH = "src/features/notes/contracts/notes.schemas.ts";
const MODULE_PATH = "src/features/notes/module.ts";
const CATALOG_PATH = "src/features/notes/extension-points.json";
const EVENTS_PATH = "src/features/notes/events.ts";
const EN_PATH = "src/features/notes/i18n/en.json";
const PL_PATH = "src/features/notes/i18n/pl.json";

const MESSAGES_AFTER_CREATE = `{
  "nav": "Notes",
  "title": "Notes",
  "empty": "No notes yet",
  "errors": {
    "create-note-failed": "Could not create note",
    "create-note-denied": "You do not have access to this action",
    "create-note-invalid": "Check the entered data"
  }
}
`;

const MESSAGES_AFTER_CREATE_AND_DELETE = `{
  "nav": "Notes",
  "title": "Notes",
  "empty": "No notes yet",
  "errors": {
    "create-note-failed": "Could not create note",
    "create-note-denied": "You do not have access to this action",
    "create-note-invalid": "Check the entered data",
    "delete-note-failed": "Could not delete note",
    "delete-note-denied": "You do not have access to this action",
    "delete-note-invalid": "Check the entered data",
    "delete-note-not-found": "Note not found"
  }
}
`;

const CATALOG_AFTER_CREATE = `{
  "stability": "experimental",
  "description": "Notes",
  "nav": {
    "notes.home": {
      "stability": "experimental",
      "description": "Notes link in the sidebar"
    }
  },
  "events": {
    "notes.created": {
      "stability": "experimental",
      "description": "Note created"
    }
  },
  "commands": {
    "notes.create-note": {
      "stability": "experimental",
      "description": "Create note"
    }
  }
}
`;

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(async () => {
  projectDir = await makeDataProject();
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

async function expectRefusal(
  argv: string[],
  message: string,
  options: { dir?: string; distribution?: CliDistribution } = {},
) {
  const dir = options.dir ?? projectDir;
  const before = await snapshotDir(dir, []);
  const outcome = await run(argv, { ...options, dir });
  expect(outcome.exitCode).toBe(1);
  expect(outcome.stderr).toBe(`Nothing was written:\n- ${message}\n`);
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

function moduleWithCommands(line: string): string {
  return FEATURE_MODULE.replace("  commands: [],\n", line);
}

describe("gato new command: create (the default kind)", () => {
  it("writes the exact command file and the input schema", async () => {
    const outcome = await run(["command", "notes", "create-note"]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(CREATE_PATH)).toBe(CREATE_NOTE_COMMAND);
    expect(await read(SCHEMAS_PATH)).toBe(
      'import { z } from "zod";\n\nexport const createNoteSchema = z.object({});\n',
    );
  });

  it("starts with use server and returns runCommand with the confirmation", async () => {
    await run(["command", "notes", "create-note"]);
    const source = await read(CREATE_PATH);
    expect(source.split("\n")[0]).toBe('"use server";');
    expect(source).toContain(
      "export async function createNoteCommand(\n  input: unknown,\n  confirmation?: unknown,\n): Promise<CreateNoteResult> {\n  return runCommand(createNote, input, confirmation);\n}\n",
    );
  });

  it("declares the command key in the commands array of module.ts", async () => {
    await run(["command", "notes", "create-note"]);
    expect(await read(MODULE_PATH)).toBe(
      moduleWithCommands('  commands: ["notes.create-note"],\n'),
    );
  });

  it("adds experimental catalogue entries for the command and its event", async () => {
    await run(["command", "notes", "create-note"]);
    expect(await read(CATALOG_PATH)).toBe(CATALOG_AFTER_CREATE);
  });

  it("adds the English error texts to every locale file", async () => {
    await run(["command", "notes", "create-note"]);
    expect(await read(EN_PATH)).toBe(MESSAGES_AFTER_CREATE);
    expect(await read(PL_PATH)).toBe(MESSAGES_AFTER_CREATE);
  });

  it("reports created and updated files, pl.json to translate, the test hints and verify", async () => {
    const { outcome, report } = await runJson([
      "command",
      "notes",
      "create-note",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect([...report.created].sort()).toEqual([
      SCHEMAS_PATH,
      EVENTS_PATH,
      CREATE_PATH,
    ]);
    expect([...report.updated].sort()).toEqual([
      CATALOG_PATH,
      EN_PATH,
      PL_PATH,
      MODULE_PATH,
    ]);
    expect(report.toTranslate).toEqual([
      {
        path: PL_PATH,
        keys: [
          "errors.create-note-failed",
          "errors.create-note-denied",
          "errors.create-note-invalid",
        ],
      },
    ]);
    expect(report.tests).toEqual([
      {
        kind: "isolation",
        path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
        subjects: ["createNoteCommand"],
      },
      {
        kind: "unit",
        path: "src/features/notes/services/commands/__tests__/create-note-command.test.ts",
        subjects: ["createNoteCommand"],
      },
    ]);
    expect(report.nextSteps).toEqual([
      "Add the fields a subscriber needs to notes.created in src/features/notes/events.ts",
      "npm run verify",
    ]);
    expect(report.skipped).toEqual([]);
  });

  it("runs gato generate once, because module.ts and the catalogue changed", async () => {
    await run(["command", "notes", "create-note"]);
    expect(runGenerate).toHaveBeenCalledTimes(1);
    expect(runGenerate).toHaveBeenCalledWith(projectDir);
  });

  it("with --no-generate lists gato generate before verify", async () => {
    const { report } = await runJson([
      "command",
      "notes",
      "create-note",
      "--no-generate",
    ]);
    expect(runGenerate).not.toHaveBeenCalled();
    expect(report.nextSteps).toEqual([
      "npm run gato -- generate",
      "Add the fields a subscriber needs to notes.created in src/features/notes/events.ts",
      "npm run verify",
    ]);
  });

  it("keeps an existing error text and reports it as skipped", async () => {
    const dir = await makeDataProject({
      englishMessages:
        '{\n  "nav": "Notes",\n  "title": "Notes",\n  "empty": "No notes yet",\n  "errors": {\n    "create-note-failed": "Oops"\n  }\n}\n',
    });
    const { outcome, report } = await runJson(
      ["command", "notes", "create-note"],
      dir,
    );
    expect(outcome.exitCode).toBe(0);
    expect(JSON.parse(await read(EN_PATH, dir)).errors).toEqual({
      "create-note-failed": "Oops",
      "create-note-denied": "You do not have access to this action",
      "create-note-invalid": "Check the entered data",
    });
    expect(report.skipped).toEqual([
      {
        path: EN_PATH,
        reason: 'key errors.create-note-failed has different text: kept "Oops"',
      },
    ]);
  });

  it("accepts a model whose extra columns are optional or have a default", async () => {
    const dir = await makeDataProject({
      notesPrisma: NOTE_WITH_OPTIONAL_BLOCK,
    });
    const outcome = await run(["command", "notes", "create-note"], { dir });
    expect(outcome.exitCode).toBe(0);
  });
});

describe("gato new command: a second and a third command", () => {
  it("appends to the commands array, the catalogue and the errors", async () => {
    await run(["command", "notes", "create-note"]);
    const outcome = await run([
      "command",
      "notes",
      "delete-note",
      "--kind",
      "delete",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(MODULE_PATH)).toBe(
      moduleWithCommands(
        '  commands: ["notes.create-note", "notes.delete-note"],\n',
      ),
    );
    expect(await read(EN_PATH)).toBe(MESSAGES_AFTER_CREATE_AND_DELETE);
    expect(await read(PL_PATH)).toBe(MESSAGES_AFTER_CREATE_AND_DELETE);
    expect(JSON.parse(await read(CATALOG_PATH)).commands).toEqual({
      "notes.create-note": {
        stability: "experimental",
        description: "Create note",
      },
      "notes.delete-note": {
        stability: "experimental",
        description: "Delete note",
      },
    });
    expect(await read(SCHEMAS_PATH)).toBe(
      'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const createNoteSchema = z.object({});\n\nexport const deleteNoteSchema = z.object({ id: idSchema });\n',
    );
  });

  it("breaks the commands array one item per line when it no longer fits in 80 columns", async () => {
    await run(["command", "notes", "create-note"]);
    await run(["command", "notes", "delete-note", "--kind", "delete"]);
    const outcome = await run([
      "command",
      "notes",
      "archive-notes-older-than-a-year",
      "--kind",
      "custom",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(MODULE_PATH)).toBe(
      moduleWithCommands(
        '  commands: [\n    "notes.create-note",\n    "notes.delete-note",\n    "notes.archive-notes-older-than-a-year",\n  ],\n',
      ),
    );
  });
});

describe("gato new command: delete, update and custom", () => {
  it("writes the exact delete command, its id schema and the not-found text", async () => {
    const { outcome, report } = await runJson([
      "command",
      "notes",
      "delete-note",
      "--kind",
      "delete",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(`${COMMANDS_DIR}/delete-note-command.ts`)).toBe(
      DELETE_NOTE_COMMAND,
    );
    expect(await read(SCHEMAS_PATH)).toBe(
      'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const deleteNoteSchema = z.object({ id: idSchema });\n',
    );
    expect(JSON.parse(await read(PL_PATH)).errors).toEqual({
      "delete-note-failed": "Could not delete note",
      "delete-note-denied": "You do not have access to this action",
      "delete-note-invalid": "Check the entered data",
      "delete-note-not-found": "Note not found",
    });
    expect(report.toTranslate).toEqual([
      {
        path: PL_PATH,
        keys: [
          "errors.delete-note-failed",
          "errors.delete-note-denied",
          "errors.delete-note-invalid",
          "errors.delete-note-not-found",
        ],
      },
    ]);
  });

  it("writes the exact update command with an id schema and the not-found text", async () => {
    const outcome = await run([
      "command",
      "notes",
      "update-note",
      "--kind",
      "update",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(`${COMMANDS_DIR}/update-note-command.ts`)).toBe(
      UPDATE_NOTE_COMMAND,
    );
    expect(await read(SCHEMAS_PATH)).toBe(
      'import { z } from "zod";\nimport { idSchema } from "@/shared/lib/ids";\n\nexport const updateNoteSchema = z.object({ id: idSchema });\n',
    );
    expect(
      JSON.parse(await read(EN_PATH)).errors["update-note-not-found"],
    ).toBe("Note not found");
  });

  it("filters delete and update by id and organization", async () => {
    await run(["command", "notes", "delete-note", "--kind", "delete"]);
    await run(["command", "notes", "update-note", "--kind", "update"]);
    for (const name of ["delete-note", "update-note"]) {
      const source = await read(`${COMMANDS_DIR}/${name}-command.ts`);
      expect(source).toContain(
        "where: { id, organizationId: context.organizationId },",
      );
      expect(source).not.toContain("where: { id },");
    }
  });

  it("writes the exact custom command without Prisma and still declares it", async () => {
    const outcome = await run([
      "command",
      "notes",
      "archive-notes",
      "--kind",
      "custom",
    ]);
    expect(outcome.exitCode).toBe(0);
    const source = await read(`${COMMANDS_DIR}/archive-notes-command.ts`);
    expect(source).toBe(ARCHIVE_NOTES_COMMAND);
    expect(source).not.toContain("prisma");
    expect(await read(SCHEMAS_PATH)).toBe(
      'import { z } from "zod";\n\nexport const archiveNotesSchema = z.object({});\n',
    );
    expect(await read(MODULE_PATH)).toBe(
      moduleWithCommands('  commands: ["notes.archive-notes"],\n'),
    );
    expect(JSON.parse(await read(CATALOG_PATH)).commands).toEqual({
      "notes.archive-notes": {
        stability: "experimental",
        description: "Archive notes",
      },
    });
  });

  it("allows a custom command in a feature with no model", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    const outcome = await run(
      ["command", "notes", "archive-notes", "--kind", "custom"],
      { dir },
    );
    expect(outcome.exitCode).toBe(0);
    expect(await read(`${COMMANDS_DIR}/archive-notes-command.ts`, dir)).toBe(
      ARCHIVE_NOTES_COMMAND,
    );
  });

  it("allows a custom command in a feature with several models and no --model", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n${TAG_BLOCK}`,
    });
    const outcome = await run(
      ["command", "notes", "archive-notes", "--kind", "custom"],
      { dir },
    );
    expect(outcome.exitCode).toBe(0);
  });
});

describe("gato new command: model binding", () => {
  it("refuses a create command when the feature has no model", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    await expectRefusal(
      ["command", "notes", "create-note"],
      "Feature notes has no model; run: npm run gato -- new model notes <Name>, or use --kind custom",
      { dir },
    );
  });

  it("refuses update and delete when the feature has no model", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    for (const kind of ["update", "delete"]) {
      await expectRefusal(
        ["command", "notes", `${kind}-note`, "--kind", kind],
        "Feature notes has no model; run: npm run gato -- new model notes <Name>, or use --kind custom",
        { dir },
      );
    }
  });

  it("names the npm command in the no-model refusal of the npm distribution", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    await expectRefusal(
      ["command", "notes", "create-note"],
      "Feature notes has no model; run: gato new model notes <Name>, or use --kind custom",
      { dir, distribution: "npm" },
    );
  });

  it("asks for --model when the feature has several models", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n${TAG_BLOCK}`,
    });
    await expectRefusal(
      ["command", "notes", "create-note"],
      "Feature notes has several models (Note, Tag); pass --model <Name>",
      { dir },
    );
  });

  it("binds to the model given with --model", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n${TAG_BLOCK}`,
    });
    const outcome = await run(
      ["command", "notes", "delete-tag", "--kind", "delete", "--model", "Tag"],
      { dir },
    );
    expect(outcome.exitCode).toBe(0);
    const source = await read(`${COMMANDS_DIR}/delete-tag-command.ts`, dir);
    expect(source).toContain(
      "const { count } = await prisma.tag.deleteMany({\n      where: { id, organizationId: context.organizationId },\n    });",
    );
    expect(
      JSON.parse(await read(EN_PATH, dir)).errors["delete-tag-not-found"],
    ).toBe("Tag not found");
  });

  it("refuses a model that is not in the feature's schema file", async () => {
    await expectRefusal(
      ["command", "notes", "create-memo", "--model", "Memo"],
      "Model Memo is not in prisma/schema/notes.prisma",
    );
  });

  it("refuses a model of another schema file, so a command cannot write to Organization", async () => {
    await expectRefusal(
      [
        "command",
        "notes",
        "delete-org",
        "--kind",
        "delete",
        "--model",
        "Organization",
      ],
      "Model Organization is not in prisma/schema/notes.prisma",
    );
  });

  it("refuses create when the model has a required column without a default", async () => {
    const dir = await makeDataProject({ notesPrisma: NOTE_WITH_TITLE_BLOCK });
    await expectRefusal(
      ["command", "notes", "create-note"],
      "Model Note has required columns: title. Use --kind custom, or write the command by hand",
      { dir },
    );
  });

  it("refuses update when the model has a required column without a default", async () => {
    const dir = await makeDataProject({ notesPrisma: NOTE_WITH_TITLE_BLOCK });
    await expectRefusal(
      ["command", "notes", "update-note", "--kind", "update"],
      "Model Note has required columns: title. Use --kind custom, or write the command by hand",
      { dir },
    );
  });

  it("does not refuse delete on a model with required columns", async () => {
    const dir = await makeDataProject({ notesPrisma: NOTE_WITH_TITLE_BLOCK });
    const outcome = await run(
      ["command", "notes", "delete-note", "--kind", "delete"],
      { dir },
    );
    expect(outcome.exitCode).toBe(0);
  });

  it("names every required column in the refusal", async () => {
    const dir = await makeDataProject({
      notesPrisma: NOTE_WITH_TITLE_BLOCK.replace(
        "  body           String?\n",
        "  body           String\n",
      ),
    });
    await expectRefusal(
      ["command", "notes", "create-note"],
      "Model Note has required columns: title, body. Use --kind custom, or write the command by hand",
      { dir },
    );
  });
});

describe("gato new command: permission", () => {
  it("adds a permission declared in module.ts to the command", async () => {
    const dir = await makeDataProject({ moduleSource: MODULE_WITH_PERMISSION });
    const outcome = await run(
      ["command", "notes", "create-note", "--permission", "notes.manage"],
      { dir },
    );
    expect(outcome.exitCode).toBe(0);
    expect(await read(CREATE_PATH, dir)).toBe(
      CREATE_NOTE_COMMAND_WITH_PERMISSION,
    );
    expect(await read(MODULE_PATH, dir)).toBe(
      MODULE_WITH_PERMISSION.replace(
        "  commands: [],\n",
        '  commands: ["notes.create-note"],\n',
      ),
    );
  });

  it("refuses a permission that module.ts does not declare", async () => {
    await expectRefusal(
      ["command", "notes", "create-note", "--permission", "notes.manage"],
      "Permission notes.manage is not declared in src/features/notes/module.ts",
    );
  });

  it("refuses a declared-looking permission with another key", async () => {
    const dir = await makeDataProject({ moduleSource: MODULE_WITH_PERMISSION });
    await expectRefusal(
      ["command", "notes", "create-note", "--permission", "notes.export"],
      "Permission notes.export is not declared in src/features/notes/module.ts",
      { dir },
    );
  });

  it("refuses a permission when module.ts permissions is not an object literal", async () => {
    const dir = await makeDataProject({
      moduleSource: moduleWithCommands(
        "  commands: [],\n  permissions: PERMISSIONS,\n",
      ),
    });
    await expectRefusal(
      ["command", "notes", "create-note", "--permission", "notes.manage"],
      "Cannot read permissions in src/features/notes/module.ts; write the command's permission by hand",
      { dir },
    );
  });

  it("refuses a permission of another feature", async () => {
    const dir = await makeDataProject({ moduleSource: MODULE_WITH_PERMISSION });
    await expectRefusal(
      ["command", "notes", "create-note", "--permission", "billing.manage"],
      'Permission "billing.manage" must start with "notes."',
      { dir },
    );
  });

  it("refuses a permission that only starts with the feature name", async () => {
    const dir = await makeDataProject({ moduleSource: MODULE_WITH_PERMISSION });
    await expectRefusal(
      ["command", "notes", "create-note", "--permission", "notesmanage"],
      'Permission "notesmanage" must start with "notes."',
      { dir },
    );
  });
});

describe("gato new command: refusals", () => {
  it("refuses when commands in module.ts is not a plain array and writes nothing", async () => {
    const dir = await makeDataProject({
      moduleSource: moduleWithCommands("  commands: COMMANDS,\n"),
    });
    await expectRefusal(
      ["command", "notes", "create-note"],
      'Cannot edit commands in src/features/notes/module.ts; add "notes.create-note" to its commands array by hand',
      { dir },
    );
  });

  it("refuses the same command twice and leaves module.ts with one key", async () => {
    expect((await run(["command", "notes", "create-note"])).exitCode).toBe(0);
    const moduleAfterFirst = await read(MODULE_PATH);
    runGenerate.mockClear();
    await expectRefusal(
      ["command", "notes", "create-note"],
      "Event notes.created is already declared in src/features/notes/events.ts; pass --event <name>",
    );
    await expectRefusal(
      ["command", "notes", "create-note", "--event", "notes.draft-started"],
      `File exists: ${CREATE_PATH}`,
    );
    expect(await read(MODULE_PATH)).toBe(moduleAfterFirst);
    expect(moduleAfterFirst.split('"notes.create-note"').length - 1).toBe(1);
  });

  it("refuses a command name that is not kebab case", async () => {
    await expectRefusal(
      ["command", "notes", "createNote"],
      'Command name "createNote": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
    );
  });

  it("refuses a command name with a double hyphen", async () => {
    await expectRefusal(
      ["command", "notes", "create--note"],
      'Command name "create--note": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
    );
  });

  it("refuses a command name that would escape the commands folder", async () => {
    await expectRefusal(
      ["command", "notes", "../create-note"],
      'Command name "../create-note": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
    );
  });

  it("refuses a feature that is not a project feature", async () => {
    await expectRefusal(
      ["command", "billing", "issue-invoice"],
      "Feature billing is not a project feature; run: npm run gato -- new feature billing",
    );
  });

  it("refuses an unknown command kind with the list of kinds and writes nothing", async () => {
    await expectRefusal(
      ["command", "notes", "create-note", "--kind", "archive"],
      '--kind "archive": use one of create, update, delete, custom',
    );
  });

  it("refuses a project feature without module.ts", async () => {
    const dir = await makeDataProject();
    await rm(join(dir, MODULE_PATH));
    await expectRefusal(
      ["command", "notes", "create-note"],
      'Cannot edit commands in src/features/notes/module.ts; add "notes.create-note" to its commands array by hand',
      { dir },
    );
  });

  it("leaves the catalogue and the messages untouched on a refusal", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    await run(["command", "notes", "create-note"], { dir });
    expect(await read(CATALOG_PATH, dir)).toBe(FEATURE_CATALOG);
    expect(await read(MODULE_PATH, dir)).toBe(FEATURE_MODULE);
  });
});

describe("usage of new command", () => {
  it("the bundle distribution lists the command kind with its options", () => {
    expect(usage("bundle")).toContain(
      "npm run gato -- new command <feature> <name> [--kind create|update|delete|custom] [--model <Name>] [--permission <key>] [--event <name>]",
    );
  });

  it("the npm distribution lists the command kind with gato", () => {
    expect(usage("npm")).toContain(
      "gato new command <feature> <name> [--kind create|update|delete|custom] [--model <Name>] [--permission <key>] [--event <name>]",
    );
  });

  it("registers query and command after feature, model and page", () => {
    expect(SCAFFOLD_KINDS.map((kind) => kind.name)).toEqual([
      "feature",
      "model",
      "page",
      "query",
      "command",
    ]);
    const command = SCAFFOLD_KINDS.find((kind) => kind.name === "command");
    expect(command?.positionals).toEqual(["feature", "name"]);
  });
});
