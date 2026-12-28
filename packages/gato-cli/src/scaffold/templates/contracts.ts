import { withCommentsAsSpaces, withoutText } from "../source-text.js";
import { firstFitting } from "./print-width.js";

export type NamedImport = { name: string; from: string };

export const ZOD_IMPORT: NamedImport = { name: "z", from: "zod" };
export const ID_SCHEMA_IMPORT: NamedImport = {
  name: "idSchema",
  from: "@/shared/lib/ids",
};

const LEADING_IMPORTS =
  /^(?:\s*(?=import\s))?(?:import\s+(?:[^;"=(]*?\bfrom\s*)?"+(?:\s*with\s*\{[^}]*\})?[^\n]*\n)*/;
const IMPORT_STATEMENT = /^import\s+([^;"]*?)\s*from\s*("+)/gm;
const NAMED_SPECIFIERS = /\{([^}]*)\}/;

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

export function importLine({ name, from }: NamedImport): string {
  return `import { ${name} } from ${JSON.stringify(from)};`;
}

function namesIn(list: string): string[] {
  return list.split(",").map((name) => name.trim());
}

function bindsValue(clause: string, { name, from }: NamedImport): boolean {
  if (/^type\s/.test(clause)) {
    return false;
  }
  const named = NAMED_SPECIFIERS.exec(clause)?.[1] ?? "";
  const whole = namesIn(clause.replace(NAMED_SPECIFIERS, ""));
  return (
    namesIn(named).includes(name) ||
    (from === ZOD_IMPORT.from &&
      (whole.includes(name) || whole.includes(`* as ${name}`)))
  );
}

export function importsName(source: string, wanted: NamedImport): boolean {
  return [...withoutText(source).matchAll(IMPORT_STATEMENT)].some(
    ({ index, 0: statement, 1: clause, 2: path }) => {
      const pathEnd = index + statement.length;
      const from = source.slice(pathEnd - path.length + 1, pathEnd - 1);
      return from === wanted.from && bindsValue(clause, wanted);
    },
  );
}

export function withImports(
  source: string,
  imports: readonly NamedImport[],
): string {
  const missing = imports
    .filter((entry) => !importsName(source, entry))
    .map((entry) => `${importLine(entry)}\n`);
  const end =
    LEADING_IMPORTS.exec(withCommentsAsSpaces(source))?.[0].length ?? 0;
  return `${source.slice(0, end)}${missing.join("")}${source.slice(end)}`;
}

export function addInputSchema(
  previous: string | null,
  input: { schemaName: string; withId: boolean },
): string {
  const imports = input.withId ? [ZOD_IMPORT, ID_SCHEMA_IMPORT] : [ZOD_IMPORT];
  const statement = schemaStatement(input.schemaName, input.withId);
  if (previous === null) {
    return `${imports.map(importLine).join("\n")}\n\n${statement}\n`;
  }
  if (new RegExp(`\\bconst\\s+${input.schemaName}\\b`).test(previous)) {
    return previous;
  }
  return `${withImports(previous, imports)}\n${statement}\n`;
}
