import { camelCase, pascalCase } from "../names.js";
import {
  callStatement,
  firstFitting,
  indented,
  stringProperty,
} from "./print-width.js";
import { prismaDelegate } from "./query.js";

export type CommandKindName = "create" | "update" | "delete" | "custom";

type CommandInput = {
  feature: string;
  name: string;
  kind: CommandKindName;
  model: string | null;
  permission: string | null;
};

type Names = { key: string; command: string; resultType: string };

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

function customRun(resultType: string): string {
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

function createRun(model: string, resultType: string): string {
  return `${runHead(["_input", "context"], resultType)}
${awaitedCall("const created", `${prismaDelegate(model)}.create`, [
  "data: { organizationId: context.organizationId },",
  "select: { id: true },",
])}
    return { success: true, data: created };
  },`;
}

function updateRun(model: string, names: Names): string {
  return `${runHead(["{ id }", "context"], names.resultType)}
${awaitedCall("const { count }", `${prismaDelegate(model)}.updateMany`, [
  "where: { id, organizationId: context.organizationId },",
  "data: { updatedAt: new Date() },",
])}
${notFound(names.key)}
    return { success: true, data: { id } };
  },`;
}

function deleteRun(model: string, names: Names): string {
  return `${runHead(["{ id }", "context"], names.resultType)}
${awaitedCall("const { count }", `${prismaDelegate(model)}.deleteMany`, [
  "where: { id, organizationId: context.organizationId },",
])}
${notFound(names.key)}
    return { success: true, data: null };
  },`;
}

function runProperty(
  kind: CommandKindName,
  model: string | null,
  names: Names,
): string {
  if (model === null) {
    return customRun(names.resultType);
  }
  if (kind === "create") {
    return createRun(model, names.resultType);
  }
  return kind === "update" ? updateRun(model, names) : deleteRun(model, names);
}

export function commandTemplate(input: CommandInput): string {
  const names: Names = {
    key: `${input.feature}.${input.name}`,
    command: camelCase(input.name),
    resultType: `${pascalCase(input.name)}Result`,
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
  const permission =
    input.permission === null
      ? ""
      : `${stringProperty("permission", `"${input.permission}"`)}\n`;
  return `"use server";

${failureImport}import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
${prismaImport}import type { OperationResult } from "@/shared/types/common";
import { ${schema} } from "../../contracts/${input.feature}.schemas";

${resultTypeAlias(resultType, returnsId)}

const ${command} = defineCommand({
  key: "${key}",
  module: "${input.feature}",
  access: "module",
${permission}  input: ${schema},
${stringProperty("failureCode", `"${key}-failed"`)}
${stringProperty("deniedCode", `"${key}-denied"`)}
${firstFitting(
  [`  invalidInputCode: () => "${key}-invalid",`],
  `  invalidInputCode: () =>\n    "${key}-invalid",`,
)}
${runProperty(input.kind, model, names)}
});

export async function ${commandExportName(input.name)}(
  input: unknown,
  confirmation?: unknown,
): Promise<${resultType}> {
${callStatement("  ", "return runCommand", [command, "input", "confirmation"])}
}
`;
}
