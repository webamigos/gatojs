import { firstFitting } from "./print-width.js";

const ZOD_IMPORT = 'import { z } from "zod";';
const ID_SCHEMA_IMPORT = 'import { idSchema } from "@/shared/lib/ids";';
const ZOD_SOURCE = ' from "zod";';
const IMPORT_LINE = /^import\s/;
const IMPORT_STATEMENT = /^import\s[^;]*;/gm;

function rowTypeBlock(model: string): string {
  return `export type ${model}Row = {
  id: string;
  createdAt: Date;
  updatedAt: Date;
};
`;
}

export function addRowType(previous: string | null, model: string): string {
  const rowName = `${model}Row`;
  if (previous === null) {
    return rowTypeBlock(model);
  }
  const declared = new RegExp(`\\b(?:type|interface)\\s+${rowName}\\b`);
  return declared.test(previous)
    ? previous
    : `${previous}\n${rowTypeBlock(model)}`;
}

function schemaStatement(schemaName: string, withId: boolean): string {
  const head = `export const ${schemaName} =`;
  const shape = withId ? "{ id: idSchema }" : "{}";
  const hugged = withId ? [`${head} z.object({\n  id: idSchema,\n});`] : [];
  return firstFitting(
    [
      `${head} z.object(${shape});`,
      ...hugged,
      `${head} z.object(\n  ${shape},\n);`,
    ],
    `${head}\n  z.object(${shape});`,
  );
}

function importsEnd(lines: readonly string[]): number {
  let index = 0;
  while (IMPORT_LINE.test(lines[index])) {
    while (!lines[index].endsWith(";")) {
      index += 1;
    }
    index += 1;
  }
  return index;
}

function importsZodZ(source: string): boolean {
  return (source.match(IMPORT_STATEMENT) ?? []).some((statement) => {
    const specifiers = statement
      .slice(statement.indexOf("{") + 1, statement.indexOf("}"))
      .replaceAll(/\s/g, "");
    return statement.endsWith(ZOD_SOURCE) && `,${specifiers},`.includes(",z,");
  });
}

function withImports(source: string, imports: string[]): string {
  const missing = imports.filter((line) =>
    line === ZOD_IMPORT ? !importsZodZ(source) : !source.includes(line),
  );
  const lines = source.split("\n");
  lines.splice(importsEnd(lines), 0, ...missing);
  return lines.join("\n");
}

export function withZodImport(source: string): string {
  return withImports(source, [ZOD_IMPORT]);
}

export function addInputSchema(
  previous: string | null,
  input: { schemaName: string; withId: boolean },
): string {
  const imports = input.withId ? [ZOD_IMPORT, ID_SCHEMA_IMPORT] : [ZOD_IMPORT];
  const statement = schemaStatement(input.schemaName, input.withId);
  if (previous === null) {
    return `${imports.join("\n")}\n\n${statement}\n`;
  }
  if (new RegExp(`\\bconst\\s+${input.schemaName}\\b`).test(previous)) {
    return previous;
  }
  return `${withImports(previous, imports)}\n${statement}\n`;
}
