import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { usage, type CliDistribution } from "../../cli.js";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import {
  GET_NOTE_QUERY,
  LIST_NOTES_QUERY,
  makeDataProject,
  NOTE_BLOCK,
  NOTE_ROW_TYPE,
  NOTE_WITH_TITLE_BLOCK,
  TAG_BLOCK,
  TAG_ROW_TYPE,
} from "./data-project.js";

const LIST_QUERY_PATH =
  "src/features/notes/services/queries/list-notes-query.ts";
const GET_QUERY_PATH = "src/features/notes/services/queries/get-note-query.ts";
const TYPES_PATH = "src/features/notes/contracts/notes.types.ts";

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

describe("gato new query: list (the default kind)", () => {
  it("writes the exact list query file and the row type", async () => {
    const { outcome, report } = await runJson(["query", "notes", "list-notes"]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(LIST_QUERY_PATH)).toBe(LIST_NOTES_QUERY);
    expect(await read(TYPES_PATH)).toBe(NOTE_ROW_TYPE);
    expect([...report.created].sort()).toEqual([
      "src/features/notes/contracts/notes.types.ts",
      "src/features/notes/services/queries/list-notes-query.ts",
    ]);
    expect(report.updated).toEqual([]);
  });

  it("starts the query file with server-only and guards module access before Prisma", async () => {
    await run(["query", "notes", "list-notes"]);
    const source = await read(LIST_QUERY_PATH);
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    const guard = source.indexOf('await requireModuleAccess("notes")');
    expect(guard).toBeGreaterThan(-1);
    expect(source.indexOf("prisma.note.findMany(")).toBeGreaterThan(guard);
    expect(source).toContain("where: { organizationId },");
  });

  it("reports one isolation test hint, verify as the next step, nothing to translate", async () => {
    const { report } = await runJson(["query", "notes", "list-notes"]);
    expect(report.tests).toEqual([
      {
        kind: "isolation",
        path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
        subjects: ["listNotesQuery"],
      },
    ]);
    expect(report.nextSteps).toEqual(["npm run verify"]);
    expect(report.toTranslate).toEqual([]);
    expect(report.skipped).toEqual([]);
  });

  it("does not run gato generate, because no module, catalogue or state file changed", async () => {
    const outcome = await run(["query", "notes", "list-notes"]);
    expect(outcome.exitCode).toBe(0);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("leaves module.ts, the catalogue, the messages and the state untouched", async () => {
    const before = await snapshotDir(projectDir, []);
    await run(["query", "notes", "list-notes"]);
    const after = await snapshotDir(projectDir, []);
    for (const path of [
      "src/features/notes/module.ts",
      "src/features/notes/extension-points.json",
      "src/features/notes/i18n/en.json",
      "src/features/notes/i18n/pl.json",
      ".gato/state.json",
    ]) {
      expect(after[path], path).toBe(before[path]);
    }
  });

  it("writes no test file", async () => {
    const before = Object.keys(await snapshotDir(projectDir, []));
    await run(["query", "notes", "list-notes"]);
    const added = Object.keys(await snapshotDir(projectDir, [])).filter(
      (path) => !before.includes(path),
    );
    expect(added.sort()).toEqual([TYPES_PATH, LIST_QUERY_PATH]);
  });
});

describe("gato new query: get", () => {
  it("writes the exact get query file", async () => {
    const outcome = await run(["query", "notes", "get-note", "--kind", "get"]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(GET_QUERY_PATH)).toBe(GET_NOTE_QUERY);
  });

  it("keeps one NoteRow when a list query already wrote it", async () => {
    await run(["query", "notes", "list-notes"]);
    const { outcome, report } = await runJson([
      "query",
      "notes",
      "get-note",
      "--kind",
      "get",
    ]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(TYPES_PATH)).toBe(NOTE_ROW_TYPE);
    expect(report.created).toEqual([GET_QUERY_PATH]);
    expect(report.updated).toEqual([]);
  });

  it("does not list the types file as updated when a second list query finds NoteRow", async () => {
    const dir = await makeDataProject({
      files: { [TYPES_PATH]: NOTE_ROW_TYPE },
    });
    const { outcome, report } = await runJson(
      ["query", "notes", "list-notes"],
      dir,
    );
    expect(outcome.exitCode).toBe(0);
    expect(report.created).toEqual([LIST_QUERY_PATH]);
    expect(report.updated).toEqual([]);
  });

  it("reports the get query as the isolation test subject", async () => {
    const { report } = await runJson([
      "query",
      "notes",
      "get-note",
      "--kind",
      "get",
    ]);
    expect(report.tests).toEqual([
      {
        kind: "isolation",
        path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
        subjects: ["getNoteQuery"],
      },
    ]);
  });

  it("keeps a hand-edited row type", async () => {
    const edited =
      "export type NoteRow = {\n  id: string;\n  title: string;\n};\n";
    const dir = await makeDataProject({ files: { [TYPES_PATH]: edited } });
    const outcome = await run(["query", "notes", "list-notes"], { dir });
    expect(outcome.exitCode).toBe(0);
    expect(await read(TYPES_PATH, dir)).toBe(edited);
  });
});

describe("gato new query: model binding", () => {
  it("refuses when the feature has no model", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    await expectRefusal(
      ["query", "notes", "list-notes"],
      "Feature notes has no model; run: npm run gato -- new model notes <Name>",
      { dir },
    );
  });

  it("names the npm command in the no-model refusal of the npm distribution", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    await expectRefusal(
      ["query", "notes", "list-notes"],
      "Feature notes has no model; run: gato new model notes <Name>",
      { dir, distribution: "npm" },
    );
  });

  it("does not bind to a model of another feature's schema file", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    await expectRefusal(
      ["query", "notes", "list-orgs", "--model", "Organization"],
      "Model Organization is not in prisma/schema/notes.prisma",
      { dir },
    );
  });

  it("asks for --model when the feature has several models", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n${TAG_BLOCK}`,
    });
    await expectRefusal(
      ["query", "notes", "list-notes"],
      "Feature notes has several models (Note, Tag); pass --model <Name>",
      { dir },
    );
  });

  it("binds to the model given with --model", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n${TAG_BLOCK}`,
      files: { [TYPES_PATH]: NOTE_ROW_TYPE },
    });
    const outcome = await run(
      ["query", "notes", "list-tags", "--model", "Tag"],
      { dir },
    );
    expect(outcome.exitCode).toBe(0);
    const source = await read(
      "src/features/notes/services/queries/list-tags-query.ts",
      dir,
    );
    expect(source).toContain(
      "export async function listTagsQuery(): Promise<TagRow[]> {",
    );
    expect(source).toContain("prisma.tag.findMany({");
    expect(source).toContain("where: { organizationId },");
    expect(await read(TYPES_PATH, dir)).toBe(
      `${NOTE_ROW_TYPE}\n${TAG_ROW_TYPE}`,
    );
  });

  it("refuses a model that is not in the feature's schema file", async () => {
    await expectRefusal(
      ["query", "notes", "list-memos", "--model", "Memo"],
      "Model Memo is not in prisma/schema/notes.prisma",
    );
  });

  it("refuses a badly named model", async () => {
    await expectRefusal(
      ["query", "notes", "list-notes", "--model", "note"],
      'Model name "note": start with a capital letter, then letters and digits, 2 to 50 characters',
    );
  });

  it("does not refuse a list or get query on a model with required columns", async () => {
    const dir = await makeDataProject({ notesPrisma: NOTE_WITH_TITLE_BLOCK });
    expect(
      (await run(["query", "notes", "list-notes"], { dir })).exitCode,
    ).toBe(0);
    expect(
      (await run(["query", "notes", "get-note", "--kind", "get"], { dir }))
        .exitCode,
    ).toBe(0);
  });
});

describe("gato new query: refusals", () => {
  it("refuses a query name that is not kebab case", async () => {
    await expectRefusal(
      ["query", "notes", "listNotes"],
      'Query name "listNotes": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
    );
  });

  it("refuses a query name with a trailing hyphen", async () => {
    await expectRefusal(
      ["query", "notes", "list-"],
      'Query name "list-": use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters',
    );
  });

  it("refuses a feature that is not a project feature", async () => {
    await expectRefusal(
      ["query", "billing", "list-invoices"],
      "Feature billing is not a project feature; run: npm run gato -- new feature billing",
    );
  });

  it("refuses a GatoJS module as the feature", async () => {
    await expectRefusal(
      ["query", "api-keys", "list-keys"],
      "Feature api-keys is not a project feature; run: npm run gato -- new feature api-keys",
    );
  });

  it("refuses to overwrite an existing query file", async () => {
    expect((await run(["query", "notes", "list-notes"])).exitCode).toBe(0);
    runGenerate.mockClear();
    await expectRefusal(
      ["query", "notes", "list-notes"],
      `File exists: ${LIST_QUERY_PATH}`,
    );
  });

  it("refuses an unknown query kind with the list of kinds and writes nothing", async () => {
    await expectRefusal(
      ["query", "notes", "list-notes", "--kind", "count"],
      '--kind "count": use one of list, get',
    );
  });

  it("asks for the query name when it is missing", async () => {
    const outcome = await run(["query", "notes"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("Specify the name\n");
  });
});

describe("usage of new query", () => {
  it("the bundle distribution lists the query kind with its options", () => {
    expect(usage("bundle")).toContain(
      "npm run gato -- new query <feature> <name> [--kind list|get] [--model <Name>]",
    );
  });

  it("the npm distribution lists the query kind with gato", () => {
    expect(usage("npm")).toContain(
      "gato new query <feature> <name> [--kind list|get] [--model <Name>]",
    );
  });

  it("registers query as a kind with the feature and the name as positionals", () => {
    const query = SCAFFOLD_KINDS.find((kind) => kind.name === "query");
    expect(query?.positionals).toEqual(["feature", "name"]);
  });
});
