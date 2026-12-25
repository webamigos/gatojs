import type { QueryParameters } from "../query-file.js";
import {
  ID_SCHEMA_IMPORT,
  importLine,
  type NamedImport,
  ZOD_IMPORT,
} from "./contracts.js";
import {
  callStatement,
  firstFitting,
  fitsPrintWidth,
  indented,
  stringProperty,
} from "./print-width.js";
import { queryExportName } from "./query.js";

export type McpToolInput = {
  feature: string;
  key: string;
  title: string;
  description: string;
  permission: string | undefined;
  query: { name: string; parameters: QueryParameters };
  fields: "id" | "row";
};

const DEFINE_MODULE = "@/shared/lib/mcp-tools/define-mcp-tools";
const LIMIT = "limit: z.number().int().min(1).max(100).default(50)";
const OFFSET = "offset: z.number().int().min(0).max(10_000).default(0)";

const INPUT_FIELDS: Record<QueryParameters, readonly string[]> = {
  none: [LIMIT],
  limit: [LIMIT],
  "limit-offset": [LIMIT, OFFSET],
  id: ["id: idSchema"],
};

const LIST_OUTPUTS = {
  id: `z.object({
  items: z.array(z.object({ id: z.string() })),
  hasMore: z.boolean(),
})`,
  row: `z.object({
  items: z.array(
    z.object({
      id: z.string(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  ),
  hasMore: z.boolean(),
})`,
};

const GET_OUTPUTS = {
  id: "z.object({ item: z.object({ id: z.string() }).nullable() })",
  row: `z.object({
  item: z
    .object({
      id: z.string(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    })
    .nullable(),
})`,
};

const LIST_ITEMS = {
  id: "map(({ id }) => ({ id }))",
  row: `map(({ id, createdAt, updatedAt }) => ({
      id,
      createdAt: createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
    }))`,
};

const GET_RESULTS = {
  id: "  return { item: { id: row.id } };",
  row: `  return {
    item: {
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    },
  };`,
};

const QUERY_ARGUMENTS: Record<QueryParameters, readonly string[]> = {
  none: [],
  limit: ["limit + 1"],
  "limit-offset": ["limit + 1", "offset"],
  id: ["id"],
};

export function toolsCall(feature: string): {
  opening: string;
  closing: string;
  indent: string;
} {
  const call = "export const mcpTools = defineMcpTools(";
  const name = JSON.stringify(feature);
  const onOneLine = `${call}${name}, {`;
  return fitsPrintWidth(onOneLine)
    ? { opening: `${onOneLine}\n`, closing: "});", indent: "  " }
    : {
        opening: `${call}\n  ${name},\n  {\n`,
        closing: "  },\n);",
        indent: "    ",
      };
}

function toolFrame(
  indent: string,
  key: string,
): { opening: string; closing: string; propertyIndent: string } {
  const name = `${indent}${JSON.stringify(key)}:`;
  const deeper = `${indent}  `;
  const afterColon = {
    opening: `${name}\n${deeper}defineQueryTool({`,
    closing: `${deeper}}),`,
    propertyIndent: `${deeper}  `,
  };
  const frames = [
    {
      opening: `${name} defineQueryTool({`,
      closing: `${indent}}),`,
      propertyIndent: deeper,
    },
    {
      opening: `${name} defineQueryTool(\n${deeper}{`,
      closing: `${deeper}},\n${indent}),`,
      propertyIndent: `${deeper}  `,
    },
  ];
  return frames.find(({ opening }) => fitsPrintWidth(opening)) ?? afterColon;
}

function inputProperty(indent: string, fields: readonly string[]): string {
  return firstFitting(
    [`${indent}input: z.object({ ${fields.join(", ")} }),`],
    `${indent}input: z.object({\n${indented(
      fields.map((field) => `${field},`),
      `${indent}  `,
    )}\n${indent}}),`,
  );
}

function queryCall(
  indent: string,
  variable: string,
  { name, parameters }: McpToolInput["query"],
): string {
  const declaration = `const ${variable} =`;
  const call = `await ${queryExportName(name)}`;
  const args = QUERY_ARGUMENTS[parameters];
  const onOneLine = `${indent}${declaration} ${call}(${args.join(", ")});`;
  // WHY: Prettier breaks after "=" before it breaks around no argument or a lone short one.
  const afterDeclaration =
    parameters === "none" || parameters === "id"
      ? onOneLine
      : callStatement(indent, `${declaration} ${call}`, args);
  return firstFitting(
    [afterDeclaration],
    `${indent}${declaration}\n${callStatement(`${indent}  `, call, args)}`,
  );
}

function indentedText(text: string, indent: string): string {
  return indented(text.split("\n"), indent);
}

function listRun({ query, fields }: McpToolInput, indent: string): string[] {
  const input =
    query.parameters === "limit-offset" ? "{ limit, offset }" : "{ limit }";
  return [
    `${indent}run: async (${input}) => {`,
    queryCall(`${indent}  `, "rows", query),
    indentedText(
      `  return {
    items: rows.slice(0, limit).${LIST_ITEMS[fields]},
    hasMore: rows.length > limit,
  };
},`,
      indent,
    ),
  ];
}

function getRun({ query, fields }: McpToolInput, indent: string): string[] {
  return [
    `${indent}run: async ({ id }) => {`,
    queryCall(`${indent}  `, "row", query),
    indentedText(
      `  if (row === null) {
    return { item: null };
  }
${GET_RESULTS[fields]}
},`,
      indent,
    ),
  ];
}

export function toolEntry(input: McpToolInput): string {
  const { feature, key, title, description, permission, query, fields } = input;
  const isGet = query.parameters === "id";
  const { opening, closing, propertyIndent } = toolFrame(
    toolsCall(feature).indent,
    key,
  );
  const text = (name: string, value: string) =>
    stringProperty(name, JSON.stringify(value), propertyIndent);
  return `${[
    opening,
    text("title", title),
    text("description", description),
    inputProperty(propertyIndent, INPUT_FIELDS[query.parameters]),
    indentedText(
      `output: ${(isGet ? GET_OUTPUTS : LIST_OUTPUTS)[fields]},`,
      propertyIndent,
    ),
    ...(permission === undefined ? [] : [text("permission", permission)]),
    ...(isGet ? getRun : listRun)(input, propertyIndent),
    closing,
  ].join("\n")}\n`;
}

function schemaImports({ query }: McpToolInput): NamedImport[] {
  return query.parameters === "id"
    ? [ZOD_IMPORT, ID_SCHEMA_IMPORT]
    : [ZOD_IMPORT];
}

function queryImport({ query }: McpToolInput): NamedImport {
  return {
    name: queryExportName(query.name),
    from: `./services/queries/${query.name}-query`,
  };
}

export function toolImports(input: McpToolInput): NamedImport[] {
  return [
    ...schemaImports(input),
    { name: "defineQueryTool", from: DEFINE_MODULE },
    queryImport(input),
  ];
}

export function toolsFileTemplate(input: McpToolInput): string {
  const { opening, closing } = toolsCall(input.feature);
  return `${schemaImports(input).map(importLine).join("\n")}
import {
  defineMcpTools,
  defineQueryTool,
} from "${DEFINE_MODULE}";
${importLine(queryImport(input))}

${opening}${toolEntry(input)}${closing}
`;
}
