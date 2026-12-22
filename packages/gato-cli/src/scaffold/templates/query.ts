import { camelCase } from "../names.js";
import { callStatement, firstFitting } from "./print-width.js";
import { modelCamel } from "./prisma-model.js";

type QueryInput = {
  feature: string;
  name: string;
  kind: "list" | "get";
  model: string;
};

export function queryExportName(name: string): string {
  return `${camelCase(name)}Query`;
}

export function prismaDelegate(model: string): string {
  return `prisma.${modelCamel(model)}`;
}

function listSignature(exportName: string, row: string): string {
  return firstFitting(
    [`export async function ${exportName}(): Promise<${row}[]> {`],
    `export async function ${exportName}(): Promise<\n  ${row}[]\n> {`,
  );
}

function getSignature(exportName: string, row: string): string {
  return firstFitting(
    [
      `export async function ${exportName}(id: string): Promise<${row} | null> {`,
    ],
    `export async function ${exportName}(\n  id: string,\n): Promise<${row} | null> {`,
  );
}

function listBody(model: string): string {
  return `  return ${prismaDelegate(model)}.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, updatedAt: true },
  });`;
}

function getBody(model: string): string {
  return `  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return null;
  }
  return ${prismaDelegate(model)}.findFirst({
    where: { id: parsed.data, organizationId },
    select: { id: true, createdAt: true, updatedAt: true },
  });`;
}

export function queryTemplate(input: QueryInput): string {
  const row = `${input.model}Row`;
  const exportName = queryExportName(input.name);
  const isGet = input.kind === "get";
  const idImport = isGet
    ? 'import { idSchema } from "@/shared/lib/ids";\n'
    : "";
  const signature = isGet
    ? getSignature(exportName, row)
    : listSignature(exportName, row);
  const body = isGet ? getBody(input.model) : listBody(input.model);
  return `import "server-only";

import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
${idImport}import { prisma } from "@/shared/lib/prisma";
import type { ${row} } from "../../contracts/${input.feature}.types";

${signature}
${callStatement("  ", "const { organizationId } = await requireModuleAccess", [JSON.stringify(input.feature)])}
${body}
}
`;
}
