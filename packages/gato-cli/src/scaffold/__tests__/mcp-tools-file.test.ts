import { fc, test } from "@fast-check/vitest";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { addTool } from "../mcp-tools-file.js";

const PATH = "src/features/notes/mcp-tools.ts";
const CANNOT_EDIT =
  'Cannot edit src/features/notes/mcp-tools.ts; add "notes.list" to its defineMcpTools call by hand';

const NEW_ENTRY = `  "notes.list": defineQueryTool({
    run: listQuery,
  }),
`;

const DEFINE_IMPORT = `import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
`;

const LIST_QUERY_IMPORT =
  'import { listQuery } from "./services/queries/list-query";\n';

const COUNT_TOOL = `  "notes.count": defineQueryTool({
    run: countNotes,
  }),
`;

function addList(source: string) {
  return addTool(source, {
    feature: "notes",
    path: PATH,
    key: "notes.list",
    entry: NEW_ENTRY,
    imports: [
      { name: "z", from: "zod" },
      {
        name: "defineQueryTool",
        from: "@/shared/lib/mcp-tools/define-mcp-tools",
      },
      { name: "listQuery", from: "./services/queries/list-query" },
    ],
  });
}

function fileWith(tools: string, added = { imports: "", entry: "" }): string {
  return `import { z } from "zod";
${DEFINE_IMPORT}${added.imports}
export const mcpTools = defineMcpTools("notes", {
${tools}${added.entry}});
`;
}

function toolWith(line: string): string {
  return `  "notes.count": defineQueryTool({
    ${line}
    run: countNotes,
  }),
`;
}

describe("addTool reads code, not the text around it", () => {
  it.each([
    ["a line comment with a bracket", toolWith("// WHY: don't { count twice")],
    ["a block comment with a bracket", toolWith("/* don't { count twice */")],
    [
      "a tool commented out line by line",
      `  // "notes.old": defineQueryTool({\n  //   run: oldNotes,\n  // }),\n${COUNT_TOOL}`,
    ],
    [
      "a tool commented out as a block",
      `  /* "notes.old": defineQueryTool({\n    run: oldNotes,\n  }), */\n${COUNT_TOOL}`,
    ],
    ["a bracket in single quotes", toolWith("title: 'a } b',")],
    ["an escaped double quote", toolWith(String.raw`title: "a \" } b",`)],
    ["an escaped backtick", toolWith("title: `a \\` } b`,")],
    [
      "the regular expression of an address",
      toolWith(
        String.raw`input: z.object({ url: z.string().regex(/^https?:\/\//) }),`,
      ),
    ],
  ])("adds a tool next to %s", (_name, tools) => {
    expect(addList(fileWith(tools))).toEqual({
      next: fileWith(tools, { imports: LIST_QUERY_IMPORT, entry: NEW_ENTRY }),
    });
  });

  it.each([
    [
      "the key in a tool that is commented out line by line",
      `${COUNT_TOOL}  // "notes.list": defineQueryTool({ run: listNotes }),\n`,
    ],
    [
      "the key in a tool that is commented out as a block",
      `  /* "notes.list": defineQueryTool({ run: listNotes }), */\n${COUNT_TOOL}`,
    ],
    [
      "the key inside another tool",
      toolWith('replaces: { "notes.list": true },'),
    ],
    [
      "a last tool without a comma",
      '  "notes.count": defineQueryTool({\n    run: countNotes,\n  })\n',
    ],
  ])("refuses a file with %s", (_name, tools) => {
    expect(addList(fileWith(tools))).toEqual({ problem: CANNOT_EDIT });
  });

  it("refuses a file whose tool with the key stands between two regular expressions with a backtick", () => {
    const quoted = (key: string) =>
      `  "${key}": defineQueryTool({\n    input: z.object({ text: z.string().regex(/\`/) }),\n  }),\n`;
    const added = addList(
      fileWith(
        `${quoted("notes.first")}  "notes.list": defineQueryTool({\n    run: listNotes,\n  }),\n${quoted("notes.last")}`,
      ),
    );
    expect(added).toHaveProperty("problem");
    expect(added).not.toHaveProperty("next");
  });

  it("refuses the tools of another module whose name has the same length", () => {
    expect(
      addList(
        fileWith(COUNT_TOOL).replace(
          'defineMcpTools("notes"',
          'defineMcpTools("tasks"',
        ),
      ),
    ).toEqual({ problem: CANNOT_EDIT });
  });

  it("puts a new import under the last import, also when text follows that import", () => {
    const withText = (source: string) =>
      source.replace(
        'define-mcp-tools";\n',
        'define-mcp-tools"; // WHY: the registry reads this file.\n',
      );
    expect(addList(withText(fileWith(COUNT_TOOL)))).toEqual({
      next: withText(
        fileWith(COUNT_TOOL, { imports: LIST_QUERY_IMPORT, entry: NEW_ENTRY }),
      ),
    });
  });
});

function parsed(source: string): ts.SourceFile {
  return ts.createSourceFile(
    "mcp-tools.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
  );
}

function syntaxErrors(source: string): string[] {
  const { diagnostics } = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.Latest },
  });
  return (diagnostics ?? []).map(({ messageText }) =>
    ts.flattenDiagnosticMessageText(messageText, "\n"),
  );
}

function importedNames(source: string): string[] {
  return parsed(source)
    .statements.filter(ts.isImportDeclaration)
    .flatMap(({ importClause }) => {
      const bindings = importClause?.namedBindings;
      const named =
        bindings !== undefined && ts.isNamedImports(bindings)
          ? bindings.elements.map(({ name }) => name.text)
          : [];
      const namespace =
        bindings !== undefined && ts.isNamespaceImport(bindings)
          ? [bindings.name.text]
          : [];
      const byDefault =
        importClause?.name === undefined ? [] : [importClause.name.text];
      return [...byDefault, ...namespace, ...named];
    });
}

function toolKeys(source: string): string[] {
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText() === "defineMcpTools"
    ) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed(source));
  return calls.flatMap(({ arguments: [, tools] }) =>
    ts.isObjectLiteralExpression(tools)
      ? tools.properties.map(({ name }) =>
          name !== undefined && ts.isStringLiteral(name) ? name.text : "",
        )
      : [],
  );
}

function keepsLinesInOrder(before: string, after: string): boolean {
  const lines = after.split("\n");
  let from = 0;
  return before.split("\n").every((line) => {
    const found = lines.indexOf(line, from);
    from = found + 1;
    return found !== -1;
  });
}

const zodImport = fc.constantFrom(
  "",
  'import { z } from "zod";\n',
  "import { z } from 'zod';\n",
  'import * as z from "zod";\n',
  'import z from "zod";\n',
  'import {\n  z,\n  type ZodType,\n} from "zod";\n',
);

const listQueryImport = fc.constantFrom(
  "",
  LIST_QUERY_IMPORT,
  'import { listQuery } from "@/features/notes/services/queries/list-query";\n',
);

const otherImport = fc.constantFrom(
  "",
  'import { countNotes } from "./services/queries/count-notes";\n',
  'import type { NoteTotal } from "./contracts/notes.types";\n',
  'import { limits } from "./limits"; // WHY: shared with the page.\n',
);

const toolLine = fc.constantFrom(
  "run: countNotes,",
  "// WHY: don't {",
  "/* }), */",
  "title: 'a } b',",
  String.raw`title: "a \" } b",`,
  "title: `a \\` } b`,",
  "description: `});\n});`,",
  String.raw`input: z.object({ url: z.string().regex(/^https?:\/\//) }),`,
  "run: ({ limit }) => ({ items: [limit, { nested: [] }] }),",
);

const existingTools = fc
  .uniqueArray(
    fc.stringMatching(/^[a-z]{1,8}-[a-z]{1,8}$/).map((name) => `notes.${name}`),
    { maxLength: 4 },
  )
  .chain((keys) =>
    fc.tuple(
      ...keys.map((key) =>
        fc
          .array(toolLine, { maxLength: 4 })
          .map(
            (lines) =>
              `  "${key}": defineQueryTool({\n${lines.map((line) => `    ${line}\n`).join("")}  }),\n`,
          ),
      ),
    ),
  );

const editableFile = fc
  .record({
    zod: zodImport,
    query: listQueryImport,
    other: otherImport,
    tools: existingTools,
    tail: fc.constantFrom(
      "",
      "\nexport type NotesTools = typeof mcpTools;\n",
      "\n// WHY: the page reads it's keys {\n",
    ),
  })
  .map(
    ({ zod, query, other, tools, tail }) =>
      `${zod}${DEFINE_IMPORT}${other}${query}\nexport const mcpTools = defineMcpTools("notes", {\n${tools.join("")}});\n${tail}`,
  );

describe("addTool on any file it can edit", () => {
  test.prop([editableFile])(
    "keeps every line in order and leaves valid code with each key and each imported name once",
    (source) => {
      const added = addList(source);
      const next = "next" in added ? added.next : "";
      expect(added).toEqual({ next });
      expect(keepsLinesInOrder(source, next)).toBe(true);
      expect(syntaxErrors(next)).toEqual([]);
      expect(toolKeys(next)).toEqual([...toolKeys(source), "notes.list"]);
      const names = importedNames(next);
      expect(names).toEqual([...new Set(names)]);
      expect(names).toEqual(
        expect.arrayContaining(["z", "defineQueryTool", "listQuery"]),
      );
    },
  );

  test.prop([editableFile])("refuses to add the same tool twice", (source) => {
    const added = addList(source);
    expect(addList("next" in added ? added.next : "")).toEqual({
      problem: `Tool notes.list already exists in ${PATH}`,
    });
  });
});
