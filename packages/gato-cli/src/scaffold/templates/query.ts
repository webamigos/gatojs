import { camelCase } from "../names.js";
import { callStatement, firstFitting } from "./print-width.js";
import { modelCamel } from "./prisma-model.js";

type QueryKind = "list" | "paged-list" | "get";

type QueryInput = {
  feature: string;
  name: string;
  kind: QueryKind;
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

function pagedListSignature(exportName: string, row: string): string {
  return firstFitting(
    [
      `export async function ${exportName}(limit: number, offset: number): Promise<${row}[]> {`,
    ],
    `export async function ${exportName}(\n  limit: number,\n  offset: number,\n): Promise<${row}[]> {`,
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

function pagedListBody(model: string): string {
  return `  return ${prismaDelegate(model)}.findMany({
    where: { organizationId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    skip: offset,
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

const SIGNATURES = {
  list: listSignature,
  "paged-list": pagedListSignature,
  get: getSignature,
};

const BODIES = { list: listBody, "paged-list": pagedListBody, get: getBody };

export function queryTemplate(input: QueryInput): string {
  const row = `${input.model}Row`;
  const exportName = queryExportName(input.name);
  const idImport =
    input.kind === "get"
      ? 'import { idSchema } from "@/shared/lib/ids";\n'
      : "";
  const signature = SIGNATURES[input.kind](exportName, row);
  const body = BODIES[input.kind](input.model);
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
