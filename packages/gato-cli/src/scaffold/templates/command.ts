import { camelCase, pascalCase } from "../names.js";
import {
  arrayProperty,
  callStatement,
  firstFitting,
  indented,
  stringProperty,
} from "./print-width.js";
import { modelCamel } from "./prisma-model.js";
import { prismaDelegate } from "./query.js";

export type RowCommandKindName = "create" | "update" | "delete" | "custom";

export type CommandKindName = RowCommandKindName | "archive" | "restore";

type CommandInput = {
  feature: string;
  name: string;
  kind: RowCommandKindName;
  model: string | null;
  archivable?: boolean;
  permission: string | null;
  event: string | null;
};

type Names = {
  key: string;
  command: string;
  resultType: string;
  event: string | null;
};

export function commandExportName(name: string): string {
  return `${camelCase(name)}Command`;
}

export function commandSchemaName(name: string): string {
  return `${camelCase(name)}Schema`;
}

function resultTypeAlias(resultType: string, returnsId: boolean): string {
  const head = `type ${resultType} =`;
  if (!returnsId) {
    return firstFitting(
      [`${head} OperationResult<null>;`],
      `${head}\n  OperationResult<null>;`,
    );
  }
  return firstFitting(
    [
      `${head} OperationResult<{ id: string }>;`,
      `${head} OperationResult<{\n  id: string;\n}>;`,
    ],
    `${head}\n  OperationResult<{ id: string }>;`,
  );
}

function runHead(parameters: readonly string[], resultType: string): string {
  return firstFitting(
    [`  run: async (${parameters.join(", ")}): Promise<${resultType}> => {`],
    `  run: async (\n${indented(
      parameters.map((parameter) => `${parameter},`),
      "    ",
    )}\n  ): Promise<${resultType}> => {`,
  );
}

function awaitedCall(
  target: string,
  call: string,
  properties: readonly string[],
): string {
  return firstFitting(
    [
      `    ${target} = await ${call}({\n${indented(properties, "      ")}\n    });`,
      `    ${target} = await ${call}(\n      {\n${indented(properties, "        ")}\n      },\n    );`,
      `    ${target} =\n      await ${call}({\n${indented(properties, "        ")}\n      });`,
    ],
    `    ${target} =\n      await ${call}(\n        {\n${indented(properties, "          ")}\n        },\n      );`,
  );
}

function notFound(key: string): string {
  return `    if (count === 0) {
${callStatement("      ", "return failure", [`"${key}-not-found"`])}
    }`;
}

export function eventIdField(model: string): string {
  return `${modelCamel(model)}Id`;
}

function emitParameter(event: string | null): string[] {
  return event === null ? [] : ["emit"];
}

function emitLine(event: string | null, property: string | null): string {
  if (event === null) {
    return "";
  }
  const name = JSON.stringify(event);
  if (property === null) {
    return `${callStatement("    ", "emit", [name, "{}"])}\n`;
  }
  const inline = `{ ${property} }`;
  const call = firstFitting(
    [
      `    emit(${name}, ${inline});`,
      `    emit(${name}, {\n      ${property},\n    });`,
    ],
    callStatement("    ", "emit", [name, inline]),
  );
  return `${call}\n`;
}

function customRun({ resultType, event }: Names): string {
  if (event !== null) {
    return `${runHead(["_input", "_context", "emit"], resultType)}
${emitLine(event, null)}    return { success: true, data: null };
  },`;
  }
  return firstFitting(
    [
      `  run: async (): Promise<${resultType}> => ({ success: true, data: null }),`,
    ],
    `  run: async (): Promise<${resultType}> => ({
    success: true,
    data: null,
  }),`,
  );
}

function createRun(model: string, { resultType, event }: Names): string {
  const parameters = ["_input", "context", ...emitParameter(event)];
  return `${runHead(parameters, resultType)}
${awaitedCall("const created", `${prismaDelegate(model)}.create`, [
  "data: { organizationId: context.organizationId },",
  "select: { id: true },",
])}
${emitLine(event, `${eventIdField(model)}: created.id`)}    return { success: true, data: created };
  },`;
}

function updateRun(model: string, { key, resultType, event }: Names): string {
  const parameters = ["{ id }", "context", ...emitParameter(event)];
  return `${runHead(parameters, resultType)}
${awaitedCall("const { count }", `${prismaDelegate(model)}.updateMany`, [
  "where: { id, organizationId: context.organizationId },",
  "data: { updatedAt: new Date() },",
])}
${notFound(key)}
${emitLine(event, `${eventIdField(model)}: id`)}    return { success: true, data: { id } };
  },`;
}

const ANY_ARCHIVE_STATE_WHERE = [
  "where: {",
  "  id,",
  "  organizationId: context.organizationId,",
  "  archivedAt: anyArchiveState,",
  "},",
];

function deleteRun(
  model: string,
  archivable: boolean,
  { key, resultType, event }: Names,
): string {
  const parameters = ["{ id }", "context", ...emitParameter(event)];
  return `${runHead(parameters, resultType)}
${awaitedCall(
  "const { count }",
  `${prismaDelegate(model)}.deleteMany`,
  archivable
    ? ANY_ARCHIVE_STATE_WHERE
    : ["where: { id, organizationId: context.organizationId },"],
)}
${notFound(key)}
${emitLine(event, `${eventIdField(model)}: id`)}    return { success: true, data: null };
  },`;
}

function runProperty(
  { kind, archivable = false }: CommandInput,
  model: string | null,
  names: Names,
): string {
  if (model === null) {
    return customRun(names);
  }
  if (kind === "create") {
    return createRun(model, names);
  }
  return kind === "update"
    ? updateRun(model, names)
    : deleteRun(model, archivable, names);
}

export function commandProperties(
  input: {
    feature: string;
    name: string;
    permission: string | null;
    schema: string;
    deniedCode: string;
    invalidInputCode: string;
    event: string | null;
  },
  indent = "  ",
): string {
  const { feature, permission, event } = input;
  const key = `${feature}.${input.name}`;
  const code = (property: string, value: string) =>
    stringProperty(property, `"${value}"`, indent);
  return [
    `${indent}key: "${key}",`,
    `${indent}module: "${feature}",`,
    `${indent}access: "module",`,
    ...(permission === null ? [] : [code("permission", permission)]),
    `${indent}input: ${input.schema},`,
    code("failureCode", `${key}-failed`),
    code("deniedCode", input.deniedCode),
    firstFitting(
      [`${indent}invalidInputCode: () => "${input.invalidInputCode}",`],
      `${indent}invalidInputCode: () =>\n${indent}  "${input.invalidInputCode}",`,
    ),
    ...(event === null
      ? []
      : [arrayProperty("events", [JSON.stringify(event)], indent)]),
  ].join("\n");
}

export function commandFunction(name: string, resultType: string): string {
  return `export async function ${commandExportName(name)}(
  input: unknown,
  confirmation?: unknown,
): Promise<${resultType}> {
${callStatement("  ", "return runCommand", [camelCase(name), "input", "confirmation"])}
}`;
}

export function commandTemplate(input: CommandInput): string {
  const names: Names = {
    key: `${input.feature}.${input.name}`,
    command: camelCase(input.name),
    resultType: `${pascalCase(input.name)}Result`,
    event: input.event,
  };
  const { key, command, resultType } = names;
  const schema = commandSchemaName(input.name);
  const model = input.kind === "custom" ? null : input.model;
  const findsRow = model !== null && input.kind !== "create";
  const returnsId = model !== null && input.kind !== "delete";
  const failureImport = findsRow
    ? 'import { failure } from "@/shared/lib/commands/command-errors";\n'
    : "";
  const prismaImport =
    model === null ? "" : 'import { prisma } from "@/shared/lib/prisma";\n';
  const archiveImport =
    input.kind === "delete" && input.archivable === true
      ? 'import { anyArchiveState } from "@/shared/lib/archive/archive-state";\n'
      : "";
  return `"use server";

${archiveImport}${failureImport}import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
${prismaImport}import type { OperationResult } from "@/shared/types/common";
import { ${schema} } from "../../contracts/${input.feature}.schemas";

${resultTypeAlias(resultType, returnsId)}

const ${command} = defineCommand({
${commandProperties({
  feature: input.feature,
  name: input.name,
  permission: input.permission,
  schema,
  deniedCode: `${key}-denied`,
  invalidInputCode: `${key}-invalid`,
  event: input.event,
})}
${runProperty(input, model, names)}
});

${commandFunction(input.name, resultType)}
`;
}
