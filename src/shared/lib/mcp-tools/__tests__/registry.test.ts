import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineMcpTools, defineQueryTool } from "../define-mcp-tools";
import {
  checkedMcpTools,
  McpToolError,
  mcpToolRegistry,
  toolKeyOfWireName,
} from "../registry";
import type {
  McpObjectSchema,
  McpTool,
  McpToolMap,
  McpToolRegistryInput,
} from "../types";

const KEY_OF_64 = `uploads.${"a".repeat(56)}`;
const KEY_OF_65 = `uploads.${"a".repeat(57)}`;

const MODULES: McpToolRegistryInput["modules"] = [
  {
    key: "uploads",
    permissions: {
      "uploads.delete-others": {
        defaultRoles: ["owner"],
        labelKey: "permission-delete-others",
      },
    },
  },
  {
    key: "organizations",
    permissions: {
      "organizations.view-members": {
        defaultRoles: ["owner", "admin"],
        labelKey: "permission-view-members",
      },
    },
  },
  { key: "notes" },
];

const openFile = z.looseObject({ id: z.string() });

function tool(
  extra: { input?: unknown; output?: unknown; permission?: string } = {},
): McpTool {
  return defineQueryTool({
    title: "List",
    description: "Lists records.",
    input: z.object({ limit: z.number() }),
    output: z.object({ items: z.array(z.string()) }),
    run: () => ({ items: [] }),
    ...(extra as {
      input?: McpObjectSchema;
      output?: McpObjectSchema;
      permission?: string;
    }),
  });
}

function entry(module: string, tools: McpToolMap, declaredAs = module) {
  return { module, value: defineMcpTools(declaredAs, tools) };
}

function register(...tools: McpToolRegistryInput["tools"]) {
  return mcpToolRegistry({ tools, modules: MODULES });
}

function errorOf(...tools: McpToolRegistryInput["tools"]): McpToolError {
  try {
    register(...tools);
  } catch (error) {
    if (error instanceof McpToolError) {
      return error;
    }
    throw error;
  }
  throw new Error("the registry accepted the tools");
}

describe("mcpToolRegistry accepts", () => {
  it("no tools", () => {
    expect(register()).toEqual([]);
  });

  it("the tools of several modules, with the key, the wire name and the module of each", () => {
    const uploads = tool();
    const members = tool({ permission: "organizations.view-members" });

    expect(
      register(
        entry("uploads", { "uploads.list": uploads }),
        entry("organizations", { "organizations.list-members": members }),
      ),
    ).toEqual([
      {
        key: "uploads.list",
        wireName: "uploads_list",
        module: "uploads",
        definition: uploads,
      },
      {
        key: "organizations.list-members",
        wireName: "organizations_list-members",
        module: "organizations",
        definition: members,
      },
    ]);
  });

  it("the same tool name in two modules", () => {
    expect(
      register(
        entry("uploads", { "uploads.list": tool() }),
        entry("notes", { "notes.list": tool() }),
      ).map(({ wireName }) => wireName),
    ).toEqual(["uploads_list", "notes_list"]);
  });

  it("a key of 64 characters", () => {
    expect(KEY_OF_64).toHaveLength(64);
    expect(
      register(entry("uploads", { [KEY_OF_64]: tool() })).map(({ key }) => key),
    ).toEqual([KEY_OF_64]);
  });

  test.prop([
    fc.stringMatching(/^[a-z][a-z0-9-]{0,19}$/),
    fc.stringMatching(/^[a-z][a-z0-9-]{0,19}$/),
  ])("any module name with any tool name of that shape", (module, name) => {
    expect(
      register(entry(module, { [`${module}.${name}`]: tool() })).map(
        ({ wireName }) => wireName,
      ),
    ).toEqual([`${module}_${name}`]);
  });
});

describe("mcpToolRegistry refuses a tool key", () => {
  it("of another module", () => {
    const error = errorOf(entry("uploads", { "notes.list": tool() }));

    expect(error.name).toBe("McpToolError");
    expect(error.message).toBe(
      "tool key notes.list is not owned by module uploads",
    );
    expect(error.problems).toEqual([
      "tool key notes.list is not owned by module uploads",
    ]);
  });

  it("of another module even when the file declares its tools under that module's name", () => {
    expect(
      errorOf(entry("uploads", { "notes.list": tool() }, "notes")).problems,
    ).toEqual([
      "module uploads declares its tools as module notes",
      "tool key notes.list is not owned by module uploads",
    ]);
  });

  it("that belongs to a module whose name only starts with the owner's name", () => {
    expect(
      errorOf(entry("uploads", { "uploads-archive.list": tool() })).problems,
    ).toEqual(["tool key uploads-archive.list is not owned by module uploads"]);
  });

  it("of 65 characters", () => {
    expect(KEY_OF_65).toHaveLength(65);
    expect(errorOf(entry("uploads", { [KEY_OF_65]: tool() })).problems).toEqual(
      [`tool key ${KEY_OF_65} is longer than 64 characters`],
    );
  });

  it.each([
    "uploads.",
    "uploads.list files",
    "uploads.List",
    "uploads.list\n",
    "uploads.a.b",
    "uploads.lista-plików",
  ])("that is not a module and a name in lower case: %j", (key) => {
    expect(errorOf(entry("uploads", { [key]: tool() })).problems).toEqual([
      `tool key ${key} must match ^[a-z0-9-]+\\.[a-z0-9-]+$`,
    ]);
  });

  it("whose wire name is taken, naming both keys", () => {
    expect(
      errorOf(
        entry("uploads", { "uploads.list": tool(), uploads_list: tool() }),
      ).problems,
    ).toContain(
      "tool keys uploads.list and uploads_list have the same wire name uploads_list",
    );
  });

  it("whose wire name is taken by another module", () => {
    expect(
      errorOf(
        entry("uploads", { "uploads.list": tool() }),
        entry("notes", { uploads_list: tool() }),
      ).problems,
    ).toContain(
      "tool keys uploads.list and uploads_list have the same wire name uploads_list",
    );
  });
});

describe("mcpToolRegistry refuses an input", () => {
  it.each([
    "token",
    "sessionToken",
    "apiKey",
    "authorization",
    "password",
    "secret",
    "_sessionToken",
    "session_token",
    "api_key",
    "API-KEY",
    "Authorization",
    "PASSWORD",
    "Secret",
    "TOKEN",
    "accessToken",
    "access_token",
    "ACCESS-TOKEN",
    "refreshToken",
    "refresh_token",
    "REFRESHTOKEN",
    "clientSecret",
    "client_secret",
    "Client-Secret",
    "cookie",
    "Cookie",
    "COOKIE",
  ])("with the credential field %s", (field) => {
    expect(
      errorOf(
        entry("uploads", {
          "uploads.list": tool({
            input: z.object({ limit: z.number(), [field]: z.string() }),
          }),
        }),
      ).problems,
    ).toEqual([
      `tool uploads.list: input field ${field} looks like a credential`,
    ]);
  });

  it("with an optional credential field", () => {
    expect(
      errorOf(
        entry("uploads", {
          "uploads.list": tool({
            input: z.object({ apiKey: z.string().optional() }),
          }),
        }),
      ).problems,
    ).toEqual([
      "tool uploads.list: input field apiKey looks like a credential",
    ]);
  });

  it.each([
    "tokenCount",
    "pageToken",
    "nextPageToken",
    "next_page_token",
    "cursor",
    "secretary",
    "limit",
  ])("but not for the ordinary field %s", (field) => {
    expect(
      register(
        entry("uploads", {
          "uploads.list": tool({ input: z.object({ [field]: z.string() }) }),
        }),
      ),
    ).toHaveLength(1);
  });

  it.each([
    ["a string", z.string()],
    ["an array", z.array(z.object({ limit: z.number() }))],
    ["a record", z.record(z.string(), z.string())],
    ["a union of objects", z.union([z.object({}), z.object({})])],
    ["an optional object", z.object({}).optional()],
    ["a transformed object", z.object({}).transform(() => ({}))],
    ["a plain shape", { limit: z.number() }],
    ["an object that only looks like a schema", { shape: {}, def: {} }],
    ["null", null],
    ["an object that lets unknown fields through", z.looseObject({})],
    ["an object with a catchall", z.object({}).catchall(z.string())],
  ])("that is %s", (_label, input) => {
    expect(
      errorOf(entry("uploads", { "uploads.list": tool({ input }) })).problems,
    ).toEqual(["tool uploads.list: input must be a z.object()"]);
  });

  it("but accepts an object without fields and one with a refinement", () => {
    expect(
      register(
        entry("uploads", {
          "uploads.list": tool({ input: z.object({}) }),
          "uploads.search": tool({
            input: z.object({ limit: z.number() }).refine(() => true),
          }),
        }),
      ),
    ).toHaveLength(2);
  });
});

describe("mcpToolRegistry refuses a permission", () => {
  it.each(["uploads.view", "constructor", ""])(
    "that no module declares: %j",
    (permission) => {
      expect(
        errorOf(entry("uploads", { "uploads.list": tool({ permission }) }))
          .problems,
      ).toEqual([
        `tool uploads.list: permission ${permission} is not declared by any module`,
      ]);
    },
  );
});

describe("mcpToolRegistry refuses the permission of another module", () => {
  it("and names the tool, the permission and the module", () => {
    expect(
      errorOf(
        entry("uploads", {
          "uploads.list": tool({ permission: "organizations.view-members" }),
        }),
      ).problems,
    ).toEqual([
      "tool uploads.list: permission organizations.view-members is not declared by module uploads",
    ]);
  });

  it("also for a module without permissions of its own", () => {
    expect(
      errorOf(
        entry("notes", {
          "notes.list": tool({ permission: "uploads.delete-others" }),
        }),
      ).problems,
    ).toEqual([
      "tool notes.list: permission uploads.delete-others is not declared by module notes",
    ]);
  });
});

describe("a permission that two modules declare", () => {
  const permissions = {
    "shared.read": { defaultRoles: ["owner"], labelKey: "permission-read" },
  } as const;
  const modules = [
    { key: "uploads", permissions },
    { key: "notes", permissions },
  ] as unknown as McpToolRegistryInput["modules"];

  function problemsOf(module: string) {
    return checkedMcpTools({
      tools: [
        entry(module, {
          [`${module}.list`]: tool({ permission: "shared.read" }),
        }),
      ],
      modules,
    }).problems;
  }

  it.each(["uploads", "notes"])("may be used by a tool of %s", (module) => {
    expect(problemsOf(module)).toEqual([]);
  });

  it("may not be used by a third module", () => {
    expect(problemsOf("files")).toEqual([
      "tool files.list: permission shared.read is not declared by module files",
    ]);
  });
});

describe("checkedMcpTools", () => {
  function checked(...tools: McpToolRegistryInput["tools"]) {
    const result = checkedMcpTools({ tools, modules: MODULES });
    return {
      keys: result.tools.map(({ key }) => key),
      problems: result.problems,
    };
  }

  it("leaves out a tool with a problem and keeps the one next to it", () => {
    expect(
      checked(
        entry("uploads", {
          "uploads.search": tool({ output: openFile }),
          "uploads.list": tool(),
        }),
      ),
    ).toEqual({
      keys: ["uploads.list"],
      problems: [
        "tool uploads.search: output must list every field; z.looseObject() and catchall() let other fields out",
      ],
    });
  });

  it("leaves out both tools with one wire name", () => {
    const twin = {
      module: "uploads",
      value: defineMcpTools("uploads", { "uploads.list": tool() }),
    };

    expect(
      checked(twin, twin, entry("notes", { "notes.list": tool() })),
    ).toEqual({
      keys: ["notes.list"],
      problems: [
        "tool keys uploads.list and uploads.list have the same wire name uploads_list",
      ],
    });
  });

  it("leaves out every tool of a module that names another one, and no other tool", () => {
    expect(
      checked(
        entry(
          "uploads",
          { "uploads.list": tool(), "uploads.search": tool() },
          "notes",
        ),
        entry("notes", { "notes.list": tool() }),
      ),
    ).toEqual({
      keys: ["notes.list"],
      problems: ["module uploads declares its tools as module notes"],
    });
  });
});

describe("the key of a tool a client names", () => {
  const TOOLS = [
    entry("uploads", { "uploads.list": tool(), "uploads.search": tool() }),
    entry("notes", { "notes.list": tool() }),
  ];

  it.each([
    ["uploads_list", "uploads.list"],
    ["uploads_search", "uploads.search"],
    ["notes_list", "notes.list"],
    ["uploads.list", undefined],
    ["NOTES_LIST", undefined],
    ["", undefined],
  ])("for %j is %j", (name, key) => {
    expect(toolKeyOfWireName(TOOLS, name)).toBe(key);
  });

  it("does not exist without tools", () => {
    expect(toolKeyOfWireName([], "uploads_list")).toBeUndefined();
  });
});

describe("mcpToolRegistry refuses a schema that no client can be told about", () => {
  it.each([
    ["a date", z.object({ createdAt: z.date() })],
    [
      "a date in a list",
      z.object({ items: z.array(z.object({ at: z.date() })) }),
    ],
    ["an optional date", z.object({ at: z.date().nullable().optional() })],
    [
      "a date next to an object that lets other fields out",
      z.object({ at: z.date(), file: z.looseObject({ id: z.string() }) }),
    ],
    ["a big integer", z.object({ size: z.bigint() })],
    ["a map", z.object({ byName: z.map(z.string(), z.string()) })],
    ["a transform", z.object({ at: z.string().transform((at) => at.trim()) })],
  ])("in an output with %s", (_label, output) => {
    expect(
      errorOf(entry("uploads", { "uploads.list": tool({ output }) })).problems,
    ).toEqual([
      "tool uploads.list: output cannot be described as JSON Schema; use types that JSON has, such as z.iso.datetime() for a date",
    ]);
  });

  it("in an input with a date", () => {
    expect(
      errorOf(
        entry("uploads", {
          "uploads.list": tool({ input: z.object({ from: z.date() }) }),
        }),
      ).problems,
    ).toEqual([
      "tool uploads.list: input cannot be described as JSON Schema; use types that JSON has, such as z.iso.datetime() for a date",
    ]);
  });

  it.each([
    ["a list", z.array(z.string())],
    ["a string", z.string()],
    ["a plain shape", { items: z.string() }],
    ["nothing", undefined],
  ])("in an output that is %s", (_label, output) => {
    expect(
      errorOf(entry("uploads", { "uploads.list": tool({ output }) })).problems,
    ).toEqual(["tool uploads.list: output must be a z.object()"]);
  });

  it("but accepts a text date, a default and a transform of the input", () => {
    expect(
      register(
        entry("uploads", {
          "uploads.list": tool({
            input: z.object({
              limit: z.number().default(50),
              name: z.string().transform((name) => name.trim()),
            }),
            output: z.object({
              items: z.array(z.object({ createdAt: z.iso.datetime() })),
              next: z.string().nullable().optional(),
            }),
          }),
        }),
      ),
    ).toHaveLength(1);
  });
});

interface Comment {
  text: string;
  replies: Comment[];
}

const listedFile = z.object({ id: z.string() });

const strictComment: z.ZodType<Comment> = z.lazy(() =>
  z.object({ text: z.string(), replies: z.array(strictComment) }),
);
const openComment: z.ZodType<Comment> = z.lazy(() =>
  z.looseObject({ text: z.string(), replies: z.array(openComment) }),
);

describe("mcpToolRegistry refuses an output that lets other fields out", () => {
  it.each([
    ["at the top", openFile],
    ["with a catchall at the top", listedFile.catchall(z.string())],
    ["with a catchall of anything", listedFile.catchall(z.unknown())],
    ["in a field", z.object({ file: openFile })],
    [
      "with a catchall in a field",
      z.object({ file: listedFile.catchall(z.number()) }),
    ],
    ["two objects down", z.object({ page: z.object({ file: openFile }) })],
    ["in a strict object", z.strictObject({ file: openFile })],
    ["in a list", z.object({ files: z.array(openFile) })],
    ["in an optional field", z.object({ file: openFile.optional() })],
    ["in a nullable field", z.object({ file: openFile.nullable() })],
    [
      "in a field with a default",
      z.object({ file: openFile.default({ id: "1" }) }),
    ],
    ["in a readonly field", z.object({ file: openFile.readonly() })],
    [
      "in a list that is optional and nullable",
      z.object({ files: z.array(openFile).nullable().optional() }),
    ],
    [
      "in the second option of a union",
      z.object({ file: z.union([z.string(), openFile]) }),
    ],
    [
      "in a union by a field",
      z.object({
        file: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("a") }),
          z.looseObject({ kind: z.literal("b") }),
        ]),
      }),
    ],
    [
      "on the left of an intersection",
      z.object({ file: z.intersection(openFile, listedFile) }),
    ],
    [
      "on the right of an intersection",
      z.object({ file: z.intersection(listedFile, openFile) }),
    ],
    [
      "in the values of a record",
      z.object({ byId: z.record(z.string(), openFile) }),
    ],
    [
      "in a record that lets other keys through",
      z.object({ byId: z.looseRecord(z.string().regex(/^f-/), z.string()) }),
    ],
    [
      "in a list of records that let other keys through",
      z.object({
        rows: z.array(z.looseRecord(z.string().regex(/^f-/), listedFile)),
      }),
    ],
    ["in a tuple", z.object({ pair: z.tuple([z.string(), openFile]) })],
    [
      "in the rest of a tuple",
      z.object({ all: z.tuple([z.string()], openFile) }),
    ],
    ["in a lazy field", z.object({ file: z.lazy(() => openFile) })],
    ["in a schema that contains itself", z.object({ comment: openComment })],
    [
      "next to a schema that contains itself",
      z.object({ comment: strictComment, file: openFile }),
    ],
    ["in two fields, once", z.object({ first: openFile, second: openFile })],
  ])("%s", (_label, output) => {
    expect(
      errorOf(entry("uploads", { "uploads.list": tool({ output }) })).problems,
    ).toEqual([
      "tool uploads.list: output must list every field; z.looseObject() and catchall() let other fields out",
    ]);
  });

  it.each([
    ["a strict object", z.strictObject({ id: z.string() })],
    [
      "strict objects everywhere",
      z.strictObject({
        files: z.array(z.strictObject({ id: z.string() })),
        last: z.strictObject({ id: z.string() }).nullable().optional(),
      }),
    ],
    [
      "objects in every kind of schema",
      z.object({
        either: z.union([z.string(), listedFile]),
        both: z.intersection(listedFile, z.object({ name: z.string() })),
        byId: z.record(z.string(), listedFile),
        byKind: z.partialRecord(z.enum(["a", "b"]), listedFile),
        pair: z.tuple([z.string(), listedFile], listedFile),
        later: z.lazy(() => listedFile),
        usual: listedFile.default({ id: "1" }),
      }),
    ],
    ["a schema that contains itself", z.object({ comment: strictComment })],
  ])("but accepts %s", (_label, output) => {
    expect(
      register(entry("uploads", { "uploads.list": tool({ output }) })),
    ).toHaveLength(1);
  });
});

describe("mcpToolRegistry refuses a tool that is not a query", () => {
  it.each([
    ["another kind", { kind: "command" }],
    ["no kind", { kind: undefined }],
  ])("with %s", (_label, extra) => {
    const command = { ...tool(), ...extra } as unknown as McpTool;

    expect(
      errorOf(entry("uploads", { "uploads.delete": command })).problems,
    ).toEqual(["tool uploads.delete: must be made with defineQueryTool"]);
  });

  it("with annotations that do not say it only reads", () => {
    const writes = {
      ...tool(),
      annotations: { readOnlyHint: false, openWorldHint: false },
    } as unknown as McpTool;

    expect(
      errorOf(entry("uploads", { "uploads.delete": writes })).problems,
    ).toEqual(["tool uploads.delete: must be made with defineQueryTool"]);
  });

  it("with annotations that say it reaches outside the application", () => {
    const openWorld = {
      ...tool(),
      kind: "query",
      annotations: { readOnlyHint: true, openWorldHint: true },
    } as unknown as McpTool;

    expect(
      errorOf(entry("uploads", { "uploads.search": openWorld })).problems,
    ).toEqual(["tool uploads.search: must be made with defineQueryTool"]);
  });
});

describe("mcpToolRegistry with several problems", () => {
  it("reports all of them in one error, sorted", () => {
    const error = errorOf(
      entry("uploads", {
        "uploads.search": tool({ permission: "uploads.view" }),
        "uploads.list": tool({ input: z.object({ apiKey: z.string() }) }),
      }),
      entry("organizations", { "notes.list": tool() }),
    );

    expect(error.problems).toEqual([
      "tool key notes.list is not owned by module organizations",
      "tool uploads.list: input field apiKey looks like a credential",
      "tool uploads.search: permission uploads.view is not declared by any module",
    ]);
    expect(error.message).toBe(
      "tool key notes.list is not owned by module organizations\ntool uploads.list: input field apiKey looks like a credential\ntool uploads.search: permission uploads.view is not declared by any module",
    );
  });

  it("reports every problem of one tool", () => {
    expect(
      errorOf(
        entry("uploads", {
          "notes.list": tool({
            input: z.object({ token: z.string(), password: z.string() }),
            permission: "notes.view",
          }),
        }),
      ).problems,
    ).toEqual([
      "tool key notes.list is not owned by module uploads",
      "tool notes.list: input field password looks like a credential",
      "tool notes.list: input field token looks like a credential",
      "tool notes.list: permission notes.view is not declared by any module",
    ]);
  });
});
