import ts from "typescript";
import { parse } from "./module-entry-points";
import {
  isDynamicImport,
  isProductionSource,
  lineOf,
  moduleOf,
  namesTakenFrom,
  valueImports,
  valueSpecifiers,
  WHOLE_MODULE,
} from "./source-imports";

const CLIENT_MODULE = "src/shared/lib/prisma";
const CLIENT_MODULE_TEXT = "prisma";
const AUTH_CLIENT = "authPrisma";

function reexportedNames({
  exportClause,
  isTypeOnly,
}: ts.ExportDeclaration): string[] {
  if (isTypeOnly) {
    return [];
  }
  return exportClause !== undefined && ts.isNamedExports(exportClause)
    ? valueSpecifiers(exportClause.elements).map(({ source }) => source)
    : [WHOLE_MODULE];
}

function namesTakenFromClientModule(file: string, node: ts.Node): string[] {
  if (ts.isImportDeclaration(node)) {
    return valueImports(file, node)
      .filter(([, { modulePath }]) => modulePath === CLIENT_MODULE)
      .map(([, { name }]) => name);
  }
  if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
    return moduleOf(file, node.moduleSpecifier) === CLIENT_MODULE
      ? reexportedNames(node)
      : [];
  }
  return isDynamicImport(node) &&
    moduleOf(file, node.arguments[0]) === CLIENT_MODULE
    ? namesTakenFrom(node)
    : [];
}

function authClientImports(file: string, source: string): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    const names = namesTakenFromClientModule(file, node);
    if (names.includes(AUTH_CLIENT) || names.includes(WHOLE_MODULE)) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(parse(file, source));
  return found;
}

export function findAuthClientImports({
  files,
  allowed,
}: {
  files: ReadonlyMap<string, string>;
  allowed: readonly string[];
}): string[] {
  return [...files]
    .filter(
      ([file, source]) =>
        isProductionSource(file) &&
        !allowed.includes(file) &&
        source.includes(CLIENT_MODULE_TEXT),
    )
    .flatMap(([file, source]) =>
      authClientImports(file, source).map(
        (node) =>
          `${file}:${lineOf(node)} can reach authPrisma, the client without the request guard. Only the better-auth setup may use it: import { prisma } from "@/shared/lib/prisma" instead.`,
      ),
    );
}
