import ts from "typescript";
import { hasModifier, parse } from "./module-entry-points";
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

function isAuthClient(name: string): boolean {
  return name === AUTH_CLIENT || name === WHOLE_MODULE;
}

function importedAuthClients(file: string, statement: ts.Statement): string[] {
  return valueImports(file, statement)
    .filter(
      ([, { modulePath, name }]) =>
        modulePath === CLIENT_MODULE && isAuthClient(name),
    )
    .map(([local]) => local);
}

function takesAuthClientLazily(file: string, node: ts.Node): boolean {
  return (
    isDynamicImport(node) &&
    moduleOf(file, node.arguments[0]) === CLIENT_MODULE &&
    namesTakenFrom(node).some(isAuthClient)
  );
}

function exportedSources(statement: ts.ExportDeclaration): string[] {
  const clause = statement.exportClause;
  return clause !== undefined && ts.isNamedExports(clause)
    ? valueSpecifiers(clause.elements).map(({ source }) => source)
    : [WHOLE_MODULE];
}

function passesOnAuthClient(
  file: string,
  statement: ts.Statement,
  clients: ReadonlySet<string>,
): boolean {
  const isClient = (value: ts.Expression | undefined) =>
    value !== undefined && ts.isIdentifier(value) && clients.has(value.text);
  if (ts.isExportDeclaration(statement)) {
    if (statement.isTypeOnly) {
      return false;
    }
    return statement.moduleSpecifier === undefined
      ? exportedSources(statement).some((name) => clients.has(name))
      : moduleOf(file, statement.moduleSpecifier) === CLIENT_MODULE &&
          exportedSources(statement).some(isAuthClient);
  }
  if (ts.isExportAssignment(statement)) {
    return isClient(statement.expression);
  }
  return (
    ts.isVariableStatement(statement) &&
    hasModifier(statement, ts.SyntaxKind.ExportKeyword) &&
    statement.declarationList.declarations.some(({ initializer }) =>
      isClient(initializer),
    )
  );
}

function lazyImports(file: string, sourceFile: ts.SourceFile): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    if (takesAuthClientLazily(file, node)) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function authClientUses(
  file: string,
  source: string,
  mayImport: boolean,
): ts.Node[] {
  const sourceFile = parse(file, source);
  const { statements } = sourceFile;
  const importing = statements.filter(
    (statement) => importedAuthClients(file, statement).length > 0,
  );
  const clients = new Set(
    importing.flatMap((statement) => importedAuthClients(file, statement)),
  );
  const exporting = statements.filter((statement) =>
    passesOnAuthClient(file, statement, clients),
  );
  return mayImport
    ? exporting
    : [...importing, ...exporting, ...lazyImports(file, sourceFile)];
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
        isProductionSource(file) && source.includes(CLIENT_MODULE_TEXT),
    )
    .flatMap(([file, source]) =>
      authClientUses(file, source, allowed.includes(file)).map(
        (node) =>
          `${file}:${lineOf(node)} can reach authPrisma, the client without the request guard. Only the better-auth setup may use it: import { prisma } from "@/shared/lib/prisma" instead.`,
      ),
    );
}
