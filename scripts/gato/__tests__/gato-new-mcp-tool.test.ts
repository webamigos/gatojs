// @vitest-environment node
import { readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { ESLint } from "eslint";
import * as prettier from "prettier";
import ts from "typescript";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { z } from "zod";

interface StoredNote {
  id: string;
  organizationId: string;
  createdAt: Date;
  updatedAt: Date;
  secret: string;
}

interface NoteArguments {
  where: { id?: string; organizationId?: string };
  orderBy?: NoteOrder | NoteOrder[];
  take?: number;
  skip?: number;
}

type NoteOrder = Partial<Record<"id" | "createdAt", "asc" | "desc">>;

const { stored } = vi.hoisted(() => ({
  stored: { notes: [] as StoredNote[], reads: 0 },
}));

function compared(a: StoredNote, b: StoredNote, order: NoteOrder[]): number {
  for (const [field, direction] of order.flatMap(
    (entry) => Object.entries(entry) as ["id" | "createdAt", string][],
  )) {
    if (a[field] < b[field]) {
      return direction === "asc" ? -1 : 1;
    }
    if (a[field] > b[field]) {
      return direction === "asc" ? 1 : -1;
    }
  }
  return 0;
}

function matching({
  where,
  orderBy = [],
  take = Infinity,
  skip = 0,
}: NoteArguments): StoredNote[] {
  // WHY: Postgres gives rows that compare equal in any order, so every second read turns them round.
  stored.reads += 1;
  const rows =
    stored.reads % 2 === 0 ? stored.notes.toReversed() : [...stored.notes];
  return rows
    .filter(
      (note) =>
        (where.organizationId === undefined ||
          note.organizationId === where.organizationId) &&
        (where.id === undefined || note.id === where.id),
    )
    .sort((a, b) => compared(a, b, [orderBy].flat()))
    .slice(skip, skip + take);
}

vi.mock("@/env", () => ({ env: { MULTI_ORG: true } }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    note: {
      findMany: async (args: NoteArguments) => matching(args),
      findFirst: async (args: NoteArguments) => matching(args)[0] ?? null,
    },
    member: {
      findFirst: async ({
        where,
      }: {
        where: { organizationId: string; userId: string };
      }) =>
        where.userId === `user-of-${where.organizationId}`
          ? { role: "member" }
          : null,
    },
    organization: { findUnique: async () => ({ timezone: null }) },
    user: { findUnique: async () => ({ banned: false, banExpires: null }) },
  },
}));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  return {
    ...original,
    modules: [
      ...original.modules,
      {
        key: "notes",
        nav: [],
        routePrefixes: ["/notes"],
        permissions: {
          "notes.manage": {
            defaultRoles: ["owner"],
            labelKey: "permission-manage",
          },
        },
      },
    ],
  };
});

import { modules } from "@/modules.data.generated";
import { runWithRequestPrincipal } from "@/shared/lib/auth/request-principal";
import { mcpToolRegistry } from "@/shared/lib/mcp-tools/registry";
import type {
  McpTool,
  ModuleMcpTools,
  RegisteredMcpTool,
} from "@/shared/lib/mcp-tools/types";
import { removeTempDirs } from "../../../packages/gato-cli/src/__tests__/helpers";
import { runNew } from "../../../packages/gato-cli/src/scaffold/index";
import { SCAFFOLD_KINDS } from "../../../packages/gato-cli/src/scaffold/kinds/index";
import {
  GET_NOTE_QUERY,
  LIST_NOTES_QUERY,
  makeDataProject,
  MODULE_WITH_PERMISSION,
} from "../../../packages/gato-cli/src/scaffold/__tests__/data-project";
import {
  FEATURE_OF_17,
  FEATURE_OF_37,
  FEATURE_OF_50,
  makeLongFeatureProject,
} from "../../../packages/gato-cli/src/scaffold/__tests__/long-feature-project";
import { RECENT_NOTES_QUERY } from "../../../packages/gato-cli/src/scaffold/__tests__/mcp-tool-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const FEATURE_DIR = "src/features/notes";
const QUERIES = `${FEATURE_DIR}/services/queries`;
const TOOLS = `${FEATURE_DIR}/mcp-tools.ts`;

const NEWEST_OF_ACME = "0192f0c1-0000-7000-8000-0000000000a3";
const MIDDLE_OF_ACME = "0192f0c1-0000-7000-8000-0000000000a2";
const OLDEST_OF_ACME = "0192f0c1-0000-7000-8000-0000000000a1";
const ONE_OF_OTHER = "0192f0c1-0000-7000-8000-0000000000b1";

function note(id: string, organizationId: string, day: string): StoredNote {
  return {
    id,
    organizationId,
    createdAt: new Date(`2026-12-${day}T10:00:00.000Z`),
    updatedAt: new Date(`2026-12-${day}T11:30:00.000Z`),
    secret: "never leaves the database",
  };
}

async function addTools(
  projectDir: string,
  feature: string,
  commands: string[][],
): Promise<void> {
  for (const command of commands) {
    const outcome = await runNew({
      argv: ["mcp-tool", feature, ...command],
      projectDir,
      kinds: SCAFFOLD_KINDS,
      runGenerate: async () => {},
    });
    expect(outcome.stderr).toBe("");
  }
}

async function scaffold(commands: string[][]): Promise<string> {
  const projectDir = await makeDataProject({
    moduleSource: MODULE_WITH_PERMISSION,
    files: {
      [`${QUERIES}/list-notes-query.ts`]: LIST_NOTES_QUERY,
      [`${QUERIES}/get-note-query.ts`]: GET_NOTE_QUERY,
      [`${QUERIES}/recent-notes-query.ts`]: RECENT_NOTES_QUERY,
    },
  });
  await addTools(projectDir, "notes", commands);
  return projectDir;
}

let projectDir = "";
let registered: readonly RegisteredMcpTool[] = [];

beforeAll(async () => {
  projectDir = await scaffold([
    ["list"],
    ["get", "--kind", "get"],
    ["all", "--query", "list-notes", "--permission", "notes.manage"],
    ["find", "--query", "get-note"],
    ["recent", "--query", "recent-notes"],
    ["pages", "--query", "list"],
  ]);
  await symlink(
    path.join(repoRoot, "node_modules"),
    path.join(projectDir, "node_modules"),
  );
  const { mcpTools } = (await import(path.join(projectDir, TOOLS))) as {
    mcpTools: ModuleMcpTools;
  };
  registered = mcpToolRegistry({
    tools: [{ module: "notes", value: mcpTools }],
    modules,
  });
}, 60_000);

beforeEach(() => {
  stored.notes = [
    note(OLDEST_OF_ACME, "acme", "01"),
    note(NEWEST_OF_ACME, "acme", "20"),
    note(ONE_OF_OTHER, "other", "24"),
    note(MIDDLE_OF_ACME, "acme", "10"),
  ];
});

afterAll(async () => {
  await removeTempDirs();
});

function tool(key: string): McpTool {
  const found = registered.find((entry) => entry.key === key);
  if (found === undefined) {
    throw new Error(`no tool ${key}`);
  }
  return found.definition;
}

async function runAs(
  organizationId: string,
  key: string,
  input: unknown,
  userId = `user-of-${organizationId}`,
): Promise<unknown> {
  const { input: schema, run } = tool(key);
  return runWithRequestPrincipal(
    {
      channel: "mcp",
      userId,
      organizationId,
      accountRole: "user",
      credentialId: "credential",
      scopes: [],
      correlationId: "correlation",
    },
    async () => run(schema.parse(input)),
  );
}

describe("the tools gato new mcp-tool writes, in the registry", () => {
  it("are accepted with their keys, wire names and permissions", () => {
    expect(
      registered.map(({ key, wireName, definition }) => [
        key,
        wireName,
        definition.permission,
      ]),
    ).toEqual([
      ["notes.list", "notes_list", undefined],
      ["notes.get", "notes_get", undefined],
      ["notes.all", "notes_all", "notes.manage"],
      ["notes.find", "notes_find", undefined],
      ["notes.recent", "notes_recent", undefined],
      ["notes.pages", "notes_pages", undefined],
    ]);
  });

  it.each(["notes.list", "notes.pages"])(
    "%s takes a limit from 1 to 100, by default 50, and an offset from 0, by default 0",
    (key) => {
      const { properties } = z.toJSONSchema(tool(key).input, { io: "input" });
      expect(Object.keys(properties ?? {})).toEqual(["limit", "offset"]);
      expect(properties).toMatchObject({
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
        offset: { type: "integer", minimum: 0, default: 0 },
      });
    },
  );

  it.each([
    { offset: -1 },
    { offset: 1.5 },
    { offset: "1" },
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
  ])("notes.list and notes.pages refuse the input %j", (input) => {
    expect(tool("notes.list").input.safeParse(input).success).toBe(false);
    expect(tool("notes.pages").input.safeParse(input).success).toBe(false);
  });

  it.each(["notes.all", "notes.recent"])(
    "%s takes only a limit, because its query has no offset",
    (key) => {
      expect(
        z.toJSONSchema(tool(key).input, { io: "input" }).properties,
      ).toEqual({
        limit: { type: "integer", minimum: 1, maximum: 100, default: 50 },
      });
    },
  );

  it.each([
    "notes.list",
    "notes.get",
    "notes.all",
    "notes.find",
    "notes.recent",
    "notes.pages",
  ])("%s has an output that JSON Schema can describe", (key) => {
    expect(() =>
      z.toJSONSchema(tool(key).output, { io: "output" }),
    ).not.toThrow();
  });
});

describe("the tools gato new mcp-tool writes, called in two organizations", () => {
  it("a list on a new query gives the caller's rows, newest first, with the declared fields only", async () => {
    expect(await runAs("acme", "notes.list", {})).toEqual({
      items: [
        {
          id: NEWEST_OF_ACME,
          createdAt: "2026-12-20T10:00:00.000Z",
          updatedAt: "2026-12-20T11:30:00.000Z",
        },
        {
          id: MIDDLE_OF_ACME,
          createdAt: "2026-12-10T10:00:00.000Z",
          updatedAt: "2026-12-10T11:30:00.000Z",
        },
        {
          id: OLDEST_OF_ACME,
          createdAt: "2026-12-01T10:00:00.000Z",
          updatedAt: "2026-12-01T11:30:00.000Z",
        },
      ],
      hasMore: false,
    });
    expect(await runAs("other", "notes.list", {})).toEqual({
      items: [
        {
          id: ONE_OF_OTHER,
          createdAt: "2026-12-24T10:00:00.000Z",
          updatedAt: "2026-12-24T11:30:00.000Z",
        },
      ],
      hasMore: false,
    });
  });

  it.each(["notes.all", "notes.recent", "notes.pages"])(
    "%s, a list on an existing query, gives the ids of the caller's rows only",
    async (key) => {
      expect(await runAs("other", key, {})).toEqual({
        items: [{ id: ONE_OF_OTHER }],
        hasMore: false,
      });
    },
  );

  it("a get on a new query gives the caller's row with the declared fields only", async () => {
    expect(await runAs("acme", "notes.get", { id: OLDEST_OF_ACME })).toEqual({
      item: {
        id: OLDEST_OF_ACME,
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T11:30:00.000Z",
      },
    });
  });

  it("a get on an existing query gives the id only", async () => {
    expect(await runAs("acme", "notes.find", { id: OLDEST_OF_ACME })).toEqual({
      item: { id: OLDEST_OF_ACME },
    });
  });

  it.each(["notes.get", "notes.find"])(
    "%s answers null for a row of another organization",
    async (key) => {
      expect(await runAs("acme", key, { id: ONE_OF_OTHER })).toEqual({
        item: null,
      });
    },
  );

  it.each([
    ["notes.list", {}],
    ["notes.all", {}],
    ["notes.recent", {}],
    ["notes.pages", {}],
    ["notes.get", { id: OLDEST_OF_ACME }],
    ["notes.find", { id: OLDEST_OF_ACME }],
  ])("%s refuses a user from outside the organization", async (key, input) => {
    await expect(
      runAs("acme", key, input, "user-of-other"),
    ).rejects.toMatchObject({ name: "NoOrganizationError" });
  });
});

describe("the pages of a list gato new mcp-tool writes", () => {
  interface Page {
    items: { id: string }[];
    hasMore: boolean;
  }

  async function pageOf(key: string, input: unknown) {
    const { items, hasMore } = (await runAs("acme", key, input)) as Page;
    return { ids: items.map(({ id }) => id), hasMore };
  }

  const LISTS = ["notes.list", "notes.all", "notes.recent", "notes.pages"];

  it.each(LISTS)(
    "%s has no more when exactly limit rows exist",
    async (key) => {
      expect(await pageOf(key, { limit: 3 })).toEqual({
        ids: [NEWEST_OF_ACME, MIDDLE_OF_ACME, OLDEST_OF_ACME],
        hasMore: false,
      });
    },
  );

  it.each(LISTS)(
    "%s gives limit rows and has more when limit + 1 rows exist",
    async (key) => {
      expect(await pageOf(key, { limit: 2 })).toEqual({
        ids: [NEWEST_OF_ACME, MIDDLE_OF_ACME],
        hasMore: true,
      });
    },
  );

  it.each(["notes.list", "notes.pages"])(
    "%s continues at the offset, and ends with an empty page",
    async (key) => {
      expect(await pageOf(key, { limit: 2, offset: 2 })).toEqual({
        ids: [OLDEST_OF_ACME],
        hasMore: false,
      });
      expect(await pageOf(key, { limit: 2, offset: 3 })).toEqual({
        ids: [],
        hasMore: false,
      });
    },
  );

  it.each(["notes.list", "notes.pages"])(
    "%s neither repeats nor skips a row created at the same moment as others",
    async (key) => {
      stored.notes = [
        note(MIDDLE_OF_ACME, "acme", "10"),
        note(ONE_OF_OTHER, "other", "10"),
        note(OLDEST_OF_ACME, "acme", "10"),
        note(NEWEST_OF_ACME, "acme", "10"),
      ];
      expect([
        await pageOf(key, { limit: 1, offset: 0 }),
        await pageOf(key, { limit: 1, offset: 1 }),
        await pageOf(key, { limit: 1, offset: 2 }),
      ]).toEqual([
        { ids: [NEWEST_OF_ACME], hasMore: true },
        { ids: [MIDDLE_OF_ACME], hasMore: true },
        { ids: [OLDEST_OF_ACME], hasMore: false },
      ]);
    },
  );
});

describe("the files gato new mcp-tool writes, checked by the project's tools", () => {
  async function written(dir: string, file: string): Promise<string> {
    return readFile(path.join(dir, file), "utf8");
  }

  async function expectFormatted(dir: string, file: string): Promise<void> {
    const source = await written(dir, file);
    expect(await prettier.format(source, { filepath: file })).toBe(source);
  }

  it("pass Prettier with short names", async () => {
    await expectFormatted(projectDir, TOOLS);
    await expectFormatted(projectDir, `${QUERIES}/list-query.ts`);
    await expectFormatted(projectDir, `${QUERIES}/get-query.ts`);
    await expectFormatted(projectDir, `${FEATURE_DIR}/extension-points.json`);
  });

  it.each([
    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmno",
    "abcdefghij-klmnopqrst-uvwxyzabcd-efghijkl",
    "abcdefghij-klmnopqrst-uvwxyzab",
    "abcdefghij-klmnopqrst",
  ])("pass Prettier with names that end in %s", async (ending) => {
    const dir = await scaffold([
      [`list-${ending}`],
      [`get-${ending}`, "--kind", "get", "--permission", "notes.manage"],
      ["again", "--query", `list-${ending}`],
      ["find", "--query", `get-${ending}`],
    ]);
    await expectFormatted(dir, TOOLS);
    await expectFormatted(dir, `${QUERIES}/list-${ending}-query.ts`);
    await expectFormatted(dir, `${QUERIES}/get-${ending}-query.ts`);
  });

  it.each([
    [FEATURE_OF_17, "abcdefghij-klmnopqrst-uvwxyzabcd-efghij"],
    [FEATURE_OF_17, "abcdefghij-klmnopqrst-uvwxyzabcd-efghijk"],
    [FEATURE_OF_17, "abcdefghij-klmnopqrst-uvwxyzabcd-efghijkl"],
    [FEATURE_OF_17, "abcdefghij-klmnopqrst-uvwxyzabcd-efghijklmnopq"],
    [FEATURE_OF_37, "abcdefghij-klmnop"],
    [FEATURE_OF_37, "abcdefghij-klmnopq"],
    [FEATURE_OF_37, "abcdefghij-klmnopqr"],
    [FEATURE_OF_37, "abcdefghij-klmnopqrst-uvwx"],
    [FEATURE_OF_50, "abcd"],
  ])(
    "pass Prettier in the feature %s with the tool %s, first and after other tools",
    async (feature, name) => {
      const queries = `src/features/${feature}/services/queries`;
      for (const kind of ["list", "get"]) {
        const dir = await makeLongFeatureProject(feature);
        await addTools(dir, feature, [
          [name, "--kind", kind, "--permission", `${feature}.manage`],
        ]);
        await expectFormatted(dir, `src/features/${feature}/mcp-tools.ts`);
        await expectFormatted(dir, `${queries}/${name}-query.ts`);
      }
      for (const query of ["list-notes", "get-note"]) {
        const dir = await makeLongFeatureProject(feature);
        await addTools(dir, feature, [
          ["list"],
          [name, "--query", query],
          ["get", "--kind", "get"],
        ]);
        await expectFormatted(dir, `src/features/${feature}/mcp-tools.ts`);
      }
    },
  );

  it("pass the typecheck next to every way to import z and the query", async () => {
    const dir = await makeDataProject({
      files: {
        [`${QUERIES}/list-notes-query.ts`]:
          "export async function listNotesQuery(): Promise<{ id: string }[]> {\n  return [];\n}\n",
      },
    });
    await symlink(
      path.join(repoRoot, "node_modules"),
      path.join(dir, "node_modules"),
    );
    await addTools(dir, "notes", [["first", "--query", "list-notes"]]);
    const first = await written(dir, TOOLS);
    const zodImport = 'import { z } from "zod";';
    const variants = [
      first,
      first.replace(zodImport, 'import * as z from "zod";'),
      first.replace(zodImport, 'import z from "zod";'),
      first.replace(zodImport, "import { z } from 'zod';"),
      first.replace("./services", "@/features/notes/services"),
    ];
    expect(new Set(variants).size).toBe(5);
    const files: string[] = [];
    for (const [index, source] of variants.entries()) {
      await writeFile(path.join(dir, TOOLS), source);
      await addTools(dir, "notes", [["second", "--query", "list-notes"]]);
      const file = path.join(dir, FEATURE_DIR, `mcp-tools-${index}.ts`);
      await writeFile(file, await written(dir, TOOLS));
      files.push(file);
    }
    const program = ts.createProgram(files, {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      esModuleInterop: true,
      types: [],
      paths: {
        "@/features/notes/*": [path.join(dir, FEATURE_DIR, "*")],
        "@/*": [path.join(repoRoot, "src/*")],
      },
    });
    expect(
      files.flatMap((file) =>
        ts
          .getPreEmitDiagnostics(program, program.getSourceFile(file))
          .map(
            ({ messageText }) =>
              `${path.basename(file)}: ${ts.flattenDiagnosticMessageText(messageText, "\n")}`,
          ),
      ),
    ).toEqual([]);
  }, 60_000);

  it("pass ESLint and have no comment", async () => {
    const eslint = new ESLint({ cwd: repoRoot });
    for (const file of [
      TOOLS,
      `${QUERIES}/list-query.ts`,
      `${QUERIES}/get-query.ts`,
    ]) {
      const source = await written(projectDir, file);
      const [{ messages }] = await eslint.lintText(source, {
        filePath: path.join(repoRoot, file),
      });
      expect(messages).toEqual([]);
      expect(source).not.toMatch(/\/\/|\/\*/);
    }
  }, 60_000);
});
