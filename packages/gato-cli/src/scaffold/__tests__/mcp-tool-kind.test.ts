import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { removeTempDirs, snapshotDir } from "../../__tests__/helpers.js";
import { usage } from "../../cli.js";
import { runNew } from "../index.js";
import { SCAFFOLD_KINDS } from "../kinds/index.js";
import {
  FEATURE_CATALOG,
  FEATURE_MODULE,
  GET_NOTE_QUERY,
  LIST_NOTES_QUERY,
  makeDataProject,
  MODULE_WITH_PERMISSION,
  NOTE_BLOCK,
  NOTE_ROW_TYPE,
  TAG_BLOCK,
  TAG_ROW_TYPE,
} from "./data-project.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";
import {
  CATALOG_WITH_LIST_TOOL,
  GET_QUERY,
  GET_TOOL_FILE,
  HAND_WRITTEN_FILE,
  HAND_WRITTEN_FILE_WITH_LIST,
  LIST_AND_GET_TOOL_FILE,
  LIST_QUERY,
  LIST_TOOL_FILE,
  LIST_TOOL_OUTPUT,
  LONG_LIST_QUERY,
  RECENT_NOTES_QUERY,
  REUSED_GET_TOOL_FILE,
  REUSED_LIMIT_TOOL_FILE,
  REUSED_LIST_TOOL_FILE,
  TWO_TOOLS_OF_ONE_QUERY_FILE,
} from "./mcp-tool-files.js";
import {
  FEATURE_OF_17,
  FEATURE_OF_37,
  FEATURE_OF_37_TOOL_FILE,
  KEY_OF_57_TOOL_FILE,
  KEY_OF_58_TOOL_FILE,
  KEY_OF_64_TOOL_FILE,
  makeLongFeatureProject,
} from "./long-feature-project.js";

const TOOLS_PATH = "src/features/notes/mcp-tools.ts";
const CATALOG_PATH = "src/features/notes/extension-points.json";
const MODULE_PATH = "src/features/notes/module.ts";
const TYPES_PATH = "src/features/notes/contracts/notes.types.ts";
const LIST_QUERY_PATH = "src/features/notes/services/queries/list-query.ts";
const GET_QUERY_PATH = "src/features/notes/services/queries/get-query.ts";
const LIST_NOTES_PATH =
  "src/features/notes/services/queries/list-notes-query.ts";
const RECENT_NOTES_PATH =
  "src/features/notes/services/queries/recent-notes-query.ts";
const GET_NOTE_PATH = "src/features/notes/services/queries/get-note-query.ts";
const NAME_RULE =
  "use lowercase letters, digits and single hyphens, start with a letter, 2 to 50 characters";
const CANNOT_EDIT =
  'Cannot edit src/features/notes/mcp-tools.ts; add "notes.list" to its defineMcpTools call by hand';

let projectDir: string;
let runGenerate: ReturnType<typeof vi.fn<(dir: string) => Promise<void>>>;

beforeEach(async () => {
  projectDir = await makeDataProject();
  runGenerate = vi.fn<(dir: string) => Promise<void>>(async () => {});
});

afterAll(async () => {
  await removeTempDirs();
});

type Options = { dir?: string };

async function run(argv: string[], options: Options = {}) {
  return runNew({
    argv,
    projectDir: options.dir ?? projectDir,
    kinds: SCAFFOLD_KINDS,
    runGenerate,
  });
}

async function runTool(argv: string[], options: Options = {}) {
  const outcome = await run(["mcp-tool", ...argv, "--json"], options);
  const report = JSON.parse(outcome.stdout);
  expect(report).toMatchObject({ ok: true });
  expect(outcome.exitCode).toBe(0);
  return report;
}

function read(path: string, dir = projectDir): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function offsetField(): Promise<z.ZodType> {
  const written = /^\s*offset: (z\..+),$/m.exec(await read(TOOLS_PATH))?.[1];
  return new Function("z", `return ${written};`)(z) as z.ZodType;
}

async function expectRefusal(
  argv: string[],
  problems: string,
  options: Options = {},
) {
  const dir = options.dir ?? projectDir;
  runGenerate.mockClear();
  const before = await snapshotDir(dir, []);
  const outcome = await run(["mcp-tool", ...argv], options);
  expect(outcome).toEqual({
    exitCode: 1,
    stdout: "",
    stderr: `Nothing was written:\n- ${problems}\n`,
  });
  expect(await snapshotDir(dir, [])).toEqual(before);
  expect(runGenerate).not.toHaveBeenCalled();
}

describe("gato new mcp-tool: a list tool with a new query", () => {
  it("prints the files, what to do next and the tests to write", async () => {
    expect(await run(["mcp-tool", "notes", "list"])).toEqual({
      exitCode: 0,
      stdout: LIST_TOOL_OUTPUT,
      stderr: "",
    });
  });

  it("writes the exact tool, query, row type and catalogue entry, and nothing else", async () => {
    const before = await snapshotDir(projectDir, []);
    await runTool(["notes", "list"]);
    expect(await snapshotDir(projectDir, [])).toEqual({
      ...before,
      [TOOLS_PATH]: LIST_TOOL_FILE,
      [LIST_QUERY_PATH]: LIST_QUERY,
      [TYPES_PATH]: NOTE_ROW_TYPE,
      [CATALOG_PATH]: CATALOG_WITH_LIST_TOOL,
    });
  });

  it("writes the same files with --kind list", async () => {
    await runTool(["notes", "list", "--kind", "list"]);
    expect(await read(TOOLS_PATH)).toBe(LIST_TOOL_FILE);
    expect(await read(LIST_QUERY_PATH)).toBe(LIST_QUERY);
  });

  it("runs gato generate once, after the files are written", async () => {
    let seen = "";
    runGenerate.mockImplementation(async (dir) => {
      seen = await read(TOOLS_PATH, dir);
    });
    await runTool(["notes", "list"]);
    expect(runGenerate).toHaveBeenCalledTimes(1);
    expect(seen).toBe(LIST_TOOL_FILE);
  });

  it("asks for gato generate first with --no-generate", async () => {
    const report = await runTool(["notes", "list", "--no-generate"]);
    expect(runGenerate).not.toHaveBeenCalled();
    expect(report.nextSteps[0]).toBe("npx gato generate");
  });

  it("keeps a row type the feature already has", async () => {
    const dir = await makeDataProject({
      files: { [TYPES_PATH]: NOTE_ROW_TYPE },
    });
    const report = await runTool(["notes", "list"], { dir });
    expect(await read(TYPES_PATH, dir)).toBe(NOTE_ROW_TYPE);
    expect(report.created).toEqual([LIST_QUERY_PATH, TOOLS_PATH]);
    expect(report.updated).toEqual([CATALOG_PATH]);
  });

  it("binds the new query to the model given with --model", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n${TAG_BLOCK}`,
    });
    await runTool(["notes", "list-tags", "--model", "Tag"], { dir });
    const query = await read(
      "src/features/notes/services/queries/list-tags-query.ts",
      dir,
    );
    expect(query).toContain("return prisma.tag.findMany({");
    expect(query).toContain("    where: { organizationId },\n");
    expect(query).toContain(
      '    orderBy: [{ createdAt: "desc" }, { id: "desc" }],\n    take: limit,\n    skip: offset,\n',
    );
    expect(await read(TYPES_PATH, dir)).toBe(TAG_ROW_TYPE);
    const tools = await read(TOOLS_PATH, dir);
    expect(tools).toContain('    title: "List tags",\n');
    expect(tools).toContain(
      '    description: "Lists the tag records of the organization, newest first.",\n',
    );
  });

  it("wraps the signature and the call of a query with a long name", async () => {
    await runTool([
      "notes",
      "list-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnop",
    ]);
    expect(
      await read(
        "src/features/notes/services/queries/list-abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnop-query.ts",
      ),
    ).toBe(LONG_LIST_QUERY);
    expect(await read(TOOLS_PATH)).toContain(
      "      const rows = await listAbcdefghijKlmnopqrstUvwxyzabcdEfghijklmnopQuery(\n        limit + 1,\n        offset,\n      );\n",
    );
  });

  it("creates the catalogue of a module that has none", async () => {
    await rm(join(projectDir, CATALOG_PATH));
    const report = await runTool(["notes", "list"]);
    expect(report.created).toContain(CATALOG_PATH);
    expect(JSON.parse(await read(CATALOG_PATH))).toEqual({
      stability: "experimental",
      description: "Notes",
      mcpTools: {
        "notes.list": {
          stability: "experimental",
          description:
            "Lists the note records of the organization, newest first.",
        },
      },
    });
  });

  it("keeps a catalogue entry a person wrote for the tool", async () => {
    const catalog =
      '{\n  "mcpTools": {\n    "notes.list": {\n      "stability": "stable",\n      "description": "Lists notes"\n    }\n  }\n}\n';
    const dir = await makeDataProject({ files: { [CATALOG_PATH]: catalog } });
    const report = await runTool(["notes", "list"], { dir });
    expect(await read(CATALOG_PATH, dir)).toBe(catalog);
    expect(report.updated).toEqual([]);
  });
});

describe("gato new mcp-tool: a get tool with a new query", () => {
  it("writes the exact tool and query", async () => {
    await runTool(["notes", "get", "--kind", "get"]);
    expect(await read(TOOLS_PATH)).toBe(GET_TOOL_FILE);
    expect(await read(GET_QUERY_PATH)).toBe(GET_QUERY);
    expect(await read(TYPES_PATH)).toBe(NOTE_ROW_TYPE);
  });
});

describe("gato new mcp-tool --query: a tool on an existing query", () => {
  it("cuts a list query without parameters to the limit and writes no query", async () => {
    const dir = await makeDataProject({
      files: { [LIST_NOTES_PATH]: LIST_NOTES_QUERY },
    });
    const report = await runTool(["notes", "list", "--query", "list-notes"], {
      dir,
    });
    expect(await read(TOOLS_PATH, dir)).toBe(REUSED_LIST_TOOL_FILE);
    expect(report.created).toEqual([TOOLS_PATH]);
    expect(report.updated).toEqual([CATALOG_PATH]);
    expect(await read(LIST_NOTES_PATH, dir)).toBe(LIST_NOTES_QUERY);
  });

  it("says that such a query reads every row and cannot page, and names only the tool as a test subject", async () => {
    const dir = await makeDataProject({
      files: { [LIST_NOTES_PATH]: LIST_NOTES_QUERY },
    });
    const report = await runTool(["notes", "list", "--query", "list-notes"], {
      dir,
    });
    expect(report.nextSteps).toEqual([
      "Edit notes.list in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read",
      "listNotesQuery reads every row before the limit applies; let it take (limit: number, offset: number) when the list can grow",
      "notes.list cannot page: listNotesQuery takes no offset, so AI apps read at most the first 100 rows",
      'Every member can use notes.list; to limit it, add permission: "<key>" to it in src/features/notes/mcp-tools.ts',
      "Serve the tool to AI apps: npx gato add mcp",
      "npm run verify",
    ]);
    expect(report.tests).toEqual([
      {
        kind: "isolation",
        path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
        subjects: ["notes.list"],
      },
      {
        kind: "unit",
        path: "src/features/notes/__tests__/mcp-tools.test.ts",
        subjects: ["notes.list"],
      },
    ]);
  });

  it("passes the id to a get query", async () => {
    const dir = await makeDataProject({
      files: { [GET_NOTE_PATH]: GET_NOTE_QUERY },
    });
    const report = await runTool(["notes", "find", "--query", "get-note"], {
      dir,
    });
    expect(await read(TOOLS_PATH, dir)).toBe(REUSED_GET_TOOL_FILE);
    expect(report.created).toEqual([TOOLS_PATH]);
    expect(report.nextSteps).toEqual([
      "Edit notes.find in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read",
      'Every member can use notes.find; to limit it, add permission: "<key>" to it in src/features/notes/mcp-tools.ts',
      "Serve the tool to AI apps: npx gato add mcp",
      "npm run verify",
    ]);
  });

  it("asks a query with a limit but no offset for one row more, offers no offset and says so", async () => {
    const dir = await makeDataProject({
      files: { [RECENT_NOTES_PATH]: RECENT_NOTES_QUERY },
    });
    const report = await runTool(
      ["notes", "recent", "--query", "recent-notes"],
      { dir },
    );
    expect(await read(TOOLS_PATH, dir)).toBe(REUSED_LIMIT_TOOL_FILE);
    expect(await read(RECENT_NOTES_PATH, dir)).toBe(RECENT_NOTES_QUERY);
    expect(report.nextSteps).toEqual([
      "Edit notes.recent in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read",
      "notes.recent asks recentNotesQuery for one row more than the limit to set hasMore; the query must allow 101 rows and keep a stable order (createdAt, then id)",
      "notes.recent cannot page: recentNotesQuery takes no offset, so AI apps read at most the first 100 rows",
      'Every member can use notes.recent; to limit it, add permission: "<key>" to it in src/features/notes/mcp-tools.ts',
      "Serve the tool to AI apps: npx gato add mcp",
      "npm run verify",
    ]);
  });

  it("needs no model", async () => {
    const dir = await makeDataProject({
      notesPrisma: null,
      files: { [LIST_NOTES_PATH]: LIST_NOTES_QUERY },
    });
    await runTool(["notes", "list", "--query", "list-notes"], { dir });
    expect(await read(TOOLS_PATH, dir)).toBe(REUSED_LIST_TOOL_FILE);
  });

  it("pages with a query that takes a limit and an offset, and imports a query of two tools once", async () => {
    await runTool(["notes", "list"]);
    const report = await runTool(["notes", "recent-notes", "--query", "list"]);
    expect(await read(TOOLS_PATH)).toBe(TWO_TOOLS_OF_ONE_QUERY_FILE);
    expect(report.created).toEqual([]);
    expect(report.nextSteps).toEqual([
      "Edit notes.recent-notes in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read",
      "notes.recent-notes asks listQuery for one row more than the limit to set hasMore; the query must allow 101 rows and keep a stable order (createdAt, then id)",
      'Every member can use notes.recent-notes; to limit it, add permission: "<key>" to it in src/features/notes/mcp-tools.ts',
      "Serve the tool to AI apps: npx gato add mcp",
      "npm run verify",
    ]);
  });

  it.each([
    ["a new query", ["notes", "list"]],
    ["an existing query", ["notes", "recent-notes", "--query", "list"]],
  ])(
    "with %s lets an AI app skip up to 10000 rows and no more",
    async (_query, argv) => {
      await runTool(["notes", "list"]);
      if (argv.length > 2) {
        await rm(join(projectDir, TOOLS_PATH));
        await runTool(argv);
      }
      const offset = await offsetField();

      expect(offset.parse(10_000)).toBe(10_000);
      expect(offset.safeParse(10_001).success).toBe(false);
      expect(offset.parse(0)).toBe(0);
      expect(offset.safeParse(-1).success).toBe(false);
      expect(offset.parse(undefined)).toBe(0);
    },
  );

  it("reads a limit parameter that stands on its own line", async () => {
    const dir = await makeDataProject({
      files: {
        [RECENT_NOTES_PATH]: RECENT_NOTES_QUERY.replace(
          "(limit: number)",
          "(\n  limit: number,\n)",
        ),
      },
    });
    await runTool(["notes", "recent", "--query", "recent-notes"], { dir });
    expect(await read(TOOLS_PATH, dir)).toBe(REUSED_LIMIT_TOOL_FILE);
  });

  it("refuses a query that does not exist", async () => {
    await expectRefusal(
      ["notes", "list", "--query", "list-notes"],
      `Query list-notes not found: ${LIST_NOTES_PATH}`,
    );
  });

  it("refuses a query name that is not kebab case before it builds a path", async () => {
    await expectRefusal(
      ["notes", "list", "--query", "../../module"],
      `Query name "../../module": ${NAME_RULE}`,
    );
  });

  it.each([
    "limit: string",
    "limit?: number",
    "limit = 50",
    "offset: number, limit: number",
    "limit: number, offset?: number",
    "limit: number, offset: string",
    "limit: number, offset: number, order: string",
    "offset: number",
    "id: number",
    "filter: NoteFilter",
  ])("refuses a query with the parameters (%s)", async (parameters) => {
    const dir = await makeDataProject({
      files: {
        [LIST_NOTES_PATH]: `export async function listNotesQuery(${parameters}) {}\n`,
      },
    });
    await expectRefusal(
      ["notes", "list", "--query", "list-notes"],
      `Cannot read the signature of listNotesQuery in ${LIST_NOTES_PATH}; use a query that takes no parameter, (limit: number), (limit: number, offset: number) or (id: string)`,
      { dir },
    );
  });

  it.each([
    ["--kind", "list"],
    ["--model", "Note"],
  ])(
    "refuses %s next to --query instead of ignoring it",
    async (option, value) => {
      const dir = await makeDataProject({
        files: { [LIST_NOTES_PATH]: LIST_NOTES_QUERY },
      });
      await expectRefusal(
        ["notes", "list", "--query", "list-notes", option, value],
        "--query uses an existing query; drop --kind and --model",
        { dir },
      );
    },
  );
});

describe("gato new mcp-tool --query: the written return type", () => {
  function queryReturning(parameters: string, returnType: string) {
    return makeDataProject({
      files: {
        [LIST_NOTES_PATH]: `export async function listNotesQuery(${parameters})${returnType} {\n  return load();\n}\n`,
      },
    });
  }

  it.each([
    ["", ": Promise<NoteRow[]>"],
    ["", ": Promise<Array<NoteRow>>"],
    ["", ": Promise<readonly NoteRow[]>"],
    ["", ": Promise<ReadonlyArray<NoteRow>>"],
    ["", ": Promise<\n  NoteRow[]\n>"],
    ["", ": Promise<{ id: string; tags: string[] }[]>"],
    ["", ": Promise<InvoiceList>"],
    ["", ""],
    ["limit: number", ": Promise<NoteRow[]>"],
    ["limit: number, offset: number", ": Promise<NoteRow[]>"],
    ["id: string", ": Promise<NoteRow | null>"],
    ["id: string", ": Promise<null | NoteRow>"],
    ["id: string", ": Promise<{ id: string; tags: string[] } | null>"],
    ["id: string", ": Promise<InvoiceDetails>"],
    ["id: string", ""],
  ])("accepts (%s)%s", async (parameters, returnType) => {
    const dir = await queryReturning(parameters, returnType);
    const report = await runTool(["notes", "list", "--query", "list-notes"], {
      dir,
    });
    expect(report.created).toEqual([TOOLS_PATH]);
  });

  it.each([
    ["", "Promise<number>"],
    ["", "Promise<void>"],
    ["", "Promise<{ rows: NoteRow[]; total: number }>"],
    ["", "Promise<[NoteRow[], number]>"],
    ["", "Promise<NoteRow[] | null>"],
    ["", "Promise<NoteRow | null>"],
    ["limit: number", "Promise<number>"],
    ["limit: number, offset: number", "Promise<{ rows: NoteRow[] }>"],
    ["id: string", "Promise<boolean>"],
    ["id: string", "Promise<NoteRow[]>"],
    ["id: string", "Promise<NoteRow | undefined>"],
    ["id: string", "Promise<{ id: string; parent: string | null }>"],
  ])("refuses (%s): %s", async (parameters, returnType) => {
    await expectRefusal(
      ["notes", "list", "--query", "list-notes"],
      `listNotesQuery in ${LIST_NOTES_PATH} does not return rows; use a query that returns a list, or one record or null for (id: string)`,
      { dir: await queryReturning(parameters, `: ${returnType}`) },
    );
  });

  it("does not take the signature of a query from a comment", async () => {
    const dir = await makeDataProject({
      files: {
        [LIST_NOTES_PATH]:
          "// export async function listNotesQuery(): Promise<NoteRow[]> {\nexport async function listNotesQuery(filter: NoteFilter) {}\n",
      },
    });
    await expectRefusal(
      ["notes", "list", "--query", "list-notes"],
      `Cannot read the signature of listNotesQuery in ${LIST_NOTES_PATH}; use a query that takes no parameter, (limit: number), (limit: number, offset: number) or (id: string)`,
      { dir },
    );
  });
});

describe("gato new mcp-tool: titles", () => {
  it.each([
    [["recent-notes", "--query", "list-all"], "Recent notes"],
    [["all", "--query", "list-all"], "List all"],
    [["find", "--query", "open"], "Find notes"],
  ])("%j on an existing query gives %j", async (argv, title) => {
    const query = argv[2];
    const dir = await makeDataProject({
      files: {
        [`src/features/notes/services/queries/${query}-query.ts`]: `export function ${query === "open" ? "open" : "listAll"}Query() {}\n`,
      },
    });
    await runTool(["notes", ...argv], { dir });
    expect(await read(TOOLS_PATH, dir)).toContain(`    title: "${title}",\n`);
  });

  it.each([
    [
      ["list"],
      "List invoice lines",
      "Lists the invoice line records of the organization, newest first.",
    ],
    [
      ["get", "--kind", "get"],
      "Get invoice line",
      "Returns one invoice line record of the organization by its id.",
    ],
    [
      ["open-lines"],
      "Open lines",
      "Lists the invoice line records of the organization, newest first.",
    ],
  ])(
    "%j on the model InvoiceLine gives %j",
    async (argv, title, description) => {
      const dir = await makeDataProject({
        notesPrisma: NOTE_BLOCK.replace("model Note {", "model InvoiceLine {"),
      });
      await runTool(["notes", ...argv], { dir });
      const tools = await read(TOOLS_PATH, dir);
      expect(tools).toContain(`    title: "${title}",\n`);
      expect(tools).toContain(`"${description}",\n`);
    },
  );
});

describe("gato new mcp-tool: the call of a query with a name of 46 to 50 letters", () => {
  const LETTERS_46 = "abcdefghijabcdefghijabcdefghijabcdefghijabcdef";

  it.each([
    [
      LETTERS_46,
      "",
      `      const rows = await ${LETTERS_46}Query();\n      return {\n`,
    ],
    [
      `${LETTERS_46}gh`,
      "",
      `      const rows =\n        await ${LETTERS_46}ghQuery();\n`,
    ],
    [
      LETTERS_46,
      "id: string",
      `      const row = await ${LETTERS_46}Query(id);\n`,
    ],
    [
      `${LETTERS_46}gh`,
      "id: string",
      `      const row =\n        await ${LETTERS_46}ghQuery(id);\n`,
    ],
    [
      `${LETTERS_46}ghi`,
      "limit: number",
      `      const rows = await ${LETTERS_46}ghiQuery(\n        limit + 1,\n      );\n`,
    ],
    [
      `${LETTERS_46}ghij`,
      "limit: number",
      `      const rows =\n        await ${LETTERS_46}ghijQuery(\n          limit + 1,\n        );\n`,
    ],
    [
      `${LETTERS_46}ghij`,
      "limit: number, offset: number",
      `      const rows =\n        await ${LETTERS_46}ghijQuery(\n          limit + 1,\n          offset,\n        );\n`,
    ],
  ])("%s (%s)", async (name, parameters, call) => {
    const dir = await makeDataProject({
      files: {
        [`src/features/notes/services/queries/${name}-query.ts`]: `export function ${name}Query(${parameters}) {}\n`,
      },
    });
    await runTool(["notes", "all", "--query", name], { dir });
    expect(await read(TOOLS_PATH, dir)).toContain(call);
  });
});

describe("gato new mcp-tool --permission", () => {
  it("puts a declared key on the tool and drops the line about every member", async () => {
    const dir = await makeDataProject({ moduleSource: MODULE_WITH_PERMISSION });
    const report = await runTool(
      ["notes", "list", "--permission", "notes.manage"],
      { dir },
    );
    expect(await read(TOOLS_PATH, dir)).toBe(
      LIST_TOOL_FILE.replace(
        "    run: async",
        '    permission: "notes.manage",\n    run: async',
      ),
    );
    expect(await read(MODULE_PATH, dir)).toBe(MODULE_WITH_PERMISSION);
    expect(report.nextSteps).toEqual([
      "Edit notes.list in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read",
      "Serve the tool to AI apps: npx gato add mcp",
      "npm run verify",
    ]);
  });

  it("refuses a key the module does not declare", async () => {
    const dir = await makeDataProject({ moduleSource: MODULE_WITH_PERMISSION });
    await expectRefusal(
      ["notes", "list", "--permission", "notes.view"],
      `Permission notes.view is not declared in ${MODULE_PATH}`,
      { dir },
    );
  });

  it("refuses a key of another module", async () => {
    const dir = await makeDataProject({ moduleSource: MODULE_WITH_PERMISSION });
    await expectRefusal(
      ["notes", "list", "--permission", "billing.manage"],
      'Permission "billing.manage" must start with "notes."',
      { dir },
    );
  });

  it("refuses when it cannot read the permissions of the module", async () => {
    const dir = await makeDataProject({
      moduleSource: FEATURE_MODULE.replace(
        "  commands: [],\n",
        "  commands: [],\n  permissions: notesPermissions,\n",
      ),
    });
    await expectRefusal(
      ["notes", "list", "--permission", "notes.manage"],
      `Cannot read permissions in ${MODULE_PATH}; write the tool's permission by hand`,
      { dir },
    );
  });

  it("refuses when the module has no module file", async () => {
    await rm(join(projectDir, MODULE_PATH));
    await expectRefusal(
      ["notes", "list", "--permission", "notes.manage"],
      `Module file not found: ${MODULE_PATH}`,
    );
  });

  it("lists a permission problem and a query problem together", async () => {
    await expectRefusal(
      [
        "notes",
        "list",
        "--query",
        "list-notes",
        "--permission",
        "notes.manage",
      ],
      `Permission notes.manage is not declared in ${MODULE_PATH}\n- Query list-notes not found: ${LIST_NOTES_PATH}`,
    );
  });
});

describe("gato new mcp-tool and the optional mcp module", () => {
  it("names the command that adds mcp in a project without it", async () => {
    const report = await runTool(["notes", "list"]);
    expect(report.nextSteps).toContain(
      "Serve the tool to AI apps: npx gato add mcp",
    );
  });

  it("does not ask for mcp in a project that has it", async () => {
    const state = JSON.parse(await read(".gato/state.json"));
    state.modules.mcp = {
      ...FIXTURE_STATE.modules["api-keys"],
      manifest: {
        name: "mcp",
        version: "0.1.0",
        description: "MCP",
        files: ["src/features/mcp/**"],
      },
      files: {},
    };
    await writeProjectFile(
      projectDir,
      ".gato/state.json",
      `${JSON.stringify(state, null, 2)}\n`,
    );
    const report = await runTool(["notes", "list"]);
    expect(report.nextSteps).toEqual([
      "Edit notes.list in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read",
      'Every member can use notes.list; to limit it, add permission: "<key>" to it in src/features/notes/mcp-tools.ts',
      "npm run verify",
    ]);
  });
});

describe("gato new mcp-tool in a file that already has tools", () => {
  it("adds the second tool after the first, with the imports it needs", async () => {
    await runTool(["notes", "list"]);
    const report = await runTool(["notes", "get", "--kind", "get"]);
    expect(await read(TOOLS_PATH)).toBe(LIST_AND_GET_TOOL_FILE);
    expect(report.created).toEqual([GET_QUERY_PATH]);
    expect(report.updated).toEqual([TOOLS_PATH, CATALOG_PATH]);
  });

  it("keeps hand-written content byte for byte, also what Prettier would change", async () => {
    const dir = await makeDataProject({
      files: { [TOOLS_PATH]: HAND_WRITTEN_FILE },
    });
    await runTool(["notes", "list"], { dir });
    expect(await read(TOOLS_PATH, dir)).toBe(HAND_WRITTEN_FILE_WITH_LIST);
  });

  it("refuses a key the file already has", async () => {
    const dir = await makeDataProject({
      files: { [TOOLS_PATH]: LIST_TOOL_FILE },
    });
    await expectRefusal(
      ["notes", "list"],
      `Tool notes.list already exists in ${TOOLS_PATH}`,
      { dir },
    );
  });

  it("refuses a key with the wire name of another key", async () => {
    const dir = await makeDataProject({
      files: {
        [TOOLS_PATH]: LIST_TOOL_FILE.replace('"notes.list"', '"notes_list"'),
      },
    });
    await expectRefusal(
      ["notes", "list"],
      "Tool keys notes_list and notes.list have the same wire name notes_list",
      { dir },
    );
  });

  it.each([
    ["an empty file", ""],
    ["a file without the call", "export const mcpTools = {};\n"],
    [
      "the tools of another module",
      GET_TOOL_FILE.replace(
        'defineMcpTools("notes"',
        'defineMcpTools("billing"',
      ),
    ],
    [
      "tools kept in a variable",
      'import { defineMcpTools } from "@/shared/lib/mcp-tools/define-mcp-tools";\nimport { tools } from "./tools";\n\nexport const mcpTools = defineMcpTools("notes", tools);\n',
    ],
    [
      "tools spread from another object",
      GET_TOOL_FILE.replace('  "notes.get"', '  ...otherTools,\n  "notes.get"'),
    ],
    ["a computed key", GET_TOOL_FILE.replace('  "notes.get"', "  [LIST_KEY]")],
    ["a call that never ends", GET_TOOL_FILE.replace(/\}\);\n$/, "")],
  ])("refuses %s, because a key could be there twice", async (_name, file) => {
    const dir = await makeDataProject({ files: { [TOOLS_PATH]: file } });
    await expectRefusal(["notes", "list"], CANNOT_EDIT, { dir });
  });
});

describe("gato new mcp-tool in a file that already binds the names it needs", () => {
  const LIST_IMPORT =
    'import { listQuery } from "./services/queries/list-query";\n';
  const ZOD = 'import { z } from "zod";\n';
  const DEFINE_NAMES = "import {\n  defineMcpTools,\n  defineQueryTool,\n}";
  const REST = LIST_TOOL_FILE.slice(ZOD.length);
  const FIRST_KEY = '"notes.first"';

  function projectWith(tools: string): Promise<string> {
    return makeDataProject({
      files: {
        [TOOLS_PATH]: tools.replace('"notes.list"', FIRST_KEY),
        [LIST_QUERY_PATH]: LIST_QUERY,
      },
    });
  }

  it.each([
    'import * as z from "zod";\n',
    'import z from "zod";\n',
    "import { z } from 'zod';\n",
    'import zod, { z } from "zod";\n',
    'import {\n  type ZodType,\n  z,\n} from "zod";\n',
  ])("reuses %j", async (statement) => {
    const dir = await projectWith(`${statement}${REST}`);
    await runTool(["notes", "recent-notes", "--query", "list"], { dir });
    expect(await read(TOOLS_PATH, dir)).toBe(
      `${statement}${TWO_TOOLS_OF_ONE_QUERY_FILE.slice(ZOD.length)}`.replace(
        '"notes.list"',
        FIRST_KEY,
      ),
    );
  });

  it.each([
    'import { listQuery } from "@/features/notes/services/queries/list-query";\n',
    "import { listQuery } from './services/queries/list-query';\n",
  ])("reuses the query of %j", async (statement) => {
    const dir = await projectWith(
      LIST_TOOL_FILE.replace(LIST_IMPORT, statement),
    );
    await runTool(["notes", "recent-notes", "--query", "list"], { dir });
    expect(await read(TOOLS_PATH, dir)).toBe(
      TWO_TOOLS_OF_ONE_QUERY_FILE.replace(LIST_IMPORT, statement).replace(
        '"notes.list"',
        FIRST_KEY,
      ),
    );
  });

  it.each([
    ["z as a type", `import { type z } from "zod";\n${REST}`],
    ["z of a type import", `import type { z } from "zod";\n${REST}`],
    ["z of another module", `import { z } from "./z";\n${REST}`],
    ["z as another export", `import { string as z } from "zod";\n${REST}`],
    [
      "a local z",
      `import * as zod from "zod";\n${REST.replace("\nexport", "\nconst z = zod;\n\nexport")}`,
    ],
    [
      "a local query",
      LIST_TOOL_FILE.replace(
        LIST_IMPORT,
        "\nconst listQuery = async () => [];\n",
      ),
    ],
    [
      "a local query function",
      LIST_TOOL_FILE.replace(
        LIST_IMPORT,
        "\nasync function listQuery() {\n  return [];\n}\n",
      ),
    ],
    [
      "the query of another feature",
      LIST_TOOL_FILE.replace(
        "./services/queries/list-query",
        "@/features/tasks/services/queries/list-query",
      ),
    ],
    [
      "defineQueryTool of another module",
      LIST_TOOL_FILE.replace(
        DEFINE_NAMES,
        'import { defineQueryTool } from "./define-query-tool";\nimport { defineMcpTools }',
      ),
    ],
    [
      "a local defineQueryTool",
      LIST_TOOL_FILE.replace(DEFINE_NAMES, "import { defineMcpTools }").replace(
        "\nexport",
        "\nconst defineQueryTool = withLimit;\n\nexport",
      ),
    ],
  ])("refuses %s and writes nothing", async (_name, source) => {
    const dir = await projectWith(source);
    await expectRefusal(
      ["notes", "recent-notes", "--query", "list"],
      `Cannot edit ${TOOLS_PATH}; add "notes.recent-notes" to its defineMcpTools call by hand`,
      { dir },
    );
  });

  it("refuses an idSchema of another module and writes no query", async () => {
    const dir = await projectWith(
      `import { idSchema } from "./ids";\n${LIST_TOOL_FILE}`,
    );
    await expectRefusal(
      ["notes", "get", "--kind", "get"],
      `Cannot edit ${TOOLS_PATH}; add "notes.get" to its defineMcpTools call by hand`,
      { dir },
    );
  });

  it("refuses top-10 after top10, because both queries are top10Query", async () => {
    await runTool(["notes", "top10"]);
    await expectRefusal(
      ["notes", "top-10"],
      `Cannot edit ${TOOLS_PATH}; add "notes.top-10" to its defineMcpTools call by hand`,
    );
  });
});

describe("gato new mcp-tool: refusals", () => {
  it.each(["listNotes", "list_notes", "list.notes", "l", "-list", "list-"])(
    "refuses the tool name %j",
    async (name) => {
      await expectRefusal(
        ["notes", "--", name],
        `Tool name "${name}": ${NAME_RULE}`,
      );
    },
  );

  it("refuses a feature that is not a project feature", async () => {
    await expectRefusal(
      ["billing", "list"],
      "Feature billing is not a project feature; run: npx gato new feature billing",
    );
  });

  it("refuses a GatoJS module", async () => {
    await expectRefusal(
      ["api-keys", "list"],
      "Feature api-keys is not a project feature; run: npx gato new feature api-keys",
    );
  });

  it("refuses to replace the query with the tool's name, and says how to use it", async () => {
    const dir = await makeDataProject({
      files: { [LIST_QUERY_PATH]: LIST_QUERY },
    });
    await expectRefusal(
      ["notes", "list"],
      `Query list already exists: ${LIST_QUERY_PATH}; pass --query list to use it`,
      { dir },
    );
  });

  it("refuses a feature without a model and names both ways out", async () => {
    const dir = await makeDataProject({ notesPrisma: null });
    await expectRefusal(
      ["notes", "list"],
      "Feature notes has no model; run: npx gato new model notes <Name>, or pass --query <name>",
      { dir },
    );
  });

  it("asks for --model when the feature has several models", async () => {
    const dir = await makeDataProject({
      notesPrisma: `${NOTE_BLOCK}\n${TAG_BLOCK}`,
    });
    await expectRefusal(
      ["notes", "list"],
      "Feature notes has several models (Note, Tag); pass --model <Name>",
      { dir },
    );
  });

  it("refuses an unknown kind", async () => {
    await expectRefusal(
      ["notes", "list", "--kind", "create"],
      '--kind "create": use one of list, get',
    );
  });

  it("refuses a catalogue that is not JSON", async () => {
    const dir = await makeDataProject({ files: { [CATALOG_PATH]: "{not" } });
    await expectRefusal(
      ["notes", "list"],
      `Cannot read ${CATALOG_PATH}: invalid JSON`,
      { dir },
    );
  });

  it.each(["--command", "--write", "--confirm"])(
    "has no option %s, because tools only read",
    async (option) => {
      const before = await snapshotDir(projectDir, []);
      expect(await run(["mcp-tool", "notes", "list", option])).toEqual({
        exitCode: 1,
        stdout: "",
        stderr: `Unknown option: ${option}\n`,
      });
      expect(await snapshotDir(projectDir, [])).toEqual(before);
    },
  );

  it.each([
    [["mcp-tool"], "Specify the feature\n"],
    [["mcp-tool", "notes"], "Specify the name\n"],
    [["mcp-tool", "notes", "list", "get"], "Unexpected argument: get\n"],
  ])("%j prints %j", async (argv, stderr) => {
    expect(await run(argv)).toEqual({ exitCode: 1, stdout: "", stderr });
  });
});

describe("gato new mcp-tool: the length of the key", () => {
  const KEY_57 = "abcdefghij-klmnopqrst-uvwxyzabcd-efghij";
  const KEY_58 = `${KEY_57}k`;
  const KEY_64 = `${KEY_57}klmnopq`;

  it.each([
    {
      size: "a key of 57 characters",
      feature: FEATURE_OF_17,
      argv: [KEY_57, "--query", "list-notes"],
      file: KEY_OF_57_TOOL_FILE,
      nextTool:
        '    },\n  }),\n  "abcdefghij-klmnop.find": defineQueryTool({\n    title: "Get note",\n',
    },
    {
      size: "a key of 58 characters",
      feature: FEATURE_OF_17,
      argv: [KEY_58, "--query", "get-note"],
      file: KEY_OF_58_TOOL_FILE,
      nextTool:
        '    },\n  ),\n  "abcdefghij-klmnop.find": defineQueryTool({\n    title: "Get note",\n',
    },
    {
      size: "a key of 64 characters",
      feature: FEATURE_OF_17,
      argv: [KEY_64, "--query", "list-notes"],
      file: KEY_OF_64_TOOL_FILE,
      nextTool:
        '      },\n    }),\n  "abcdefghij-klmnop.find": defineQueryTool({\n    title: "Get note",\n',
    },
    {
      size: "a feature name of 37 characters",
      feature: FEATURE_OF_37,
      argv: ["list", "--query", "list-notes"],
      file: FEATURE_OF_37_TOOL_FILE,
      nextTool:
        '      },\n    }),\n    "abcdefghij-klmnopqrst-uvwxyzabcd-efgh.find": defineQueryTool({\n      title: "Get note",\n',
    },
  ])(
    "lays $size out like Prettier and adds the next tool after it",
    async ({ feature, argv, file, nextTool }) => {
      const dir = await makeLongFeatureProject(feature);
      const path = `src/features/${feature}/mcp-tools.ts`;
      await runTool([feature, ...argv], { dir });
      expect(await read(path, dir)).toBe(file);
      await runTool([feature, "find", "--query", "get-note"], { dir });
      expect(await read(path, dir)).toContain(nextTool);
    },
  );

  it("refuses 65 characters", async () => {
    const dir = await makeLongFeatureProject(FEATURE_OF_17);
    await expectRefusal(
      [FEATURE_OF_17, `${KEY_64}r`, "--query", "list-notes"],
      'Tool key "abcdefghij-klmnop.abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopqr" is longer than 64 characters; use a shorter name',
      { dir },
    );
  });
});

describe("gato new mcp-tool --dry-run and --json", () => {
  it("--dry-run prints the same plan and writes nothing", async () => {
    const before = await snapshotDir(projectDir, []);
    const outcome = await run(["mcp-tool", "notes", "list", "--dry-run"]);
    expect(outcome).toEqual({
      exitCode: 0,
      stdout: LIST_TOOL_OUTPUT.replaceAll(
        /^created /gm,
        "would create ",
      ).replace(/^updated /m, "would update "),
      stderr: "",
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
    expect(runGenerate).not.toHaveBeenCalled();
  });

  it("--json has the keys of every other kind and no more", async () => {
    expect(await runTool(["notes", "list"])).toEqual({
      ok: true,
      dryRun: false,
      created: [LIST_QUERY_PATH, TYPES_PATH, TOOLS_PATH],
      updated: [CATALOG_PATH],
      skipped: [],
      toTranslate: [],
      nextSteps: [
        "Edit notes.list in src/features/notes/mcp-tools.ts: say in title and description what it returns and when to use it, and list in output and run the fields AI apps may read",
        'Every member can use notes.list; to limit it, add permission: "<key>" to it in src/features/notes/mcp-tools.ts',
        "Serve the tool to AI apps: npx gato add mcp",
        "npm run verify",
      ],
      tests: [
        {
          kind: "isolation",
          path: "src/features/notes/services/__tests__/notes-isolation.integration.test.ts",
          subjects: ["listQuery", "notes.list"],
        },
        {
          kind: "unit",
          path: "src/features/notes/__tests__/mcp-tools.test.ts",
          subjects: ["notes.list"],
        },
      ],
    });
  });

  it("--json prints a refusal as problems", async () => {
    const outcome = await run(["mcp-tool", "billing", "list", "--json"]);
    expect(outcome.exitCode).toBe(1);
    expect(outcome.stderr).toBe("");
    expect(JSON.parse(outcome.stdout)).toEqual({
      ok: false,
      problems: [
        "Feature billing is not a project feature; run: npx gato new feature billing",
      ],
    });
  });
});

describe("usage of new mcp-tool", () => {
  it("the usage lists the kind with its options", () => {
    expect(usage().split("\n")).toContain(
      "  npx gato new mcp-tool <feature> <name> [--kind list|get] [--model <Name>] [--query <name>] [--permission <key>]",
    );
  });

  it("gato new --help names the kind", async () => {
    const outcome = await run(["--help"]);
    expect(outcome.stderr).toBe(
      "Specify what to create: feature, model, page, query, command, mcp-tool, workflow\n",
    );
  });

  it("the kind describes itself like its line in the usage", () => {
    const kind = SCAFFOLD_KINDS.find(({ name }) => String(name) === "mcp-tool");
    expect(kind?.usage).toBe(
      "mcp-tool <feature> <name> [--kind list|get] [--model <Name>] [--query <name>] [--permission <key>]",
    );
  });
});

describe("the other kinds next to gato new mcp-tool", () => {
  it("still writes a list query without a limit or an offset", async () => {
    const outcome = await run(["query", "notes", "list-notes"]);
    expect(outcome.exitCode).toBe(0);
    expect(await read(LIST_NOTES_PATH)).toBe(LIST_NOTES_QUERY);
    expect(await read(CATALOG_PATH)).toBe(FEATURE_CATALOG);
  });

  it("new page --query still refuses a query that pages", async () => {
    await runTool(["notes", "list"]);
    const before = await snapshotDir(projectDir, []);
    expect(
      await run(["page", "notes", "notes/all", "--query", "list"]),
    ).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: `Nothing was written:\n- Cannot read the signature of listQuery in ${LIST_QUERY_PATH}\n`,
    });
    expect(await snapshotDir(projectDir, [])).toEqual(before);
  });
});
