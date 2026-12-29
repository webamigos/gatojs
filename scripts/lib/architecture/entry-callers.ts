import ts from "typescript";
import { resolvedPath } from "./import-specifiers";
import { listFiles, readRepoFile } from "./repo-files";
import { valueSpecifiers } from "./source-imports";

const APP_DIRECTORY = "src/app/";
const DIRECTIVES = ["use server", "use client"];
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /(\/__tests__\/|\.(test|spec)\.tsx?$)/;

export interface GuardedEntry {
  entryFile: string;
  modules: readonly string[];
}

interface Use {
  specifier: string;
  passesOn: boolean;
}

interface FileUses {
  uses: Use[];
  importedBindings: Map<string, string>;
  exportedLocals: string[];
}

function specifierOf(node: ts.Expression | undefined): string {
  return node !== undefined && ts.isStringLiteralLike(node) ? node.text : "";
}

function namesOnlyTypes(
  elements: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[],
): boolean {
  return elements.length > 0 && valueSpecifiers(elements).length === 0;
}

function valueBindingsOf(clause: ts.ImportClause): string[] {
  const bindings = clause.namedBindings;
  const defaultName = clause.name === undefined ? [] : [clause.name.text];
  if (bindings === undefined) {
    return defaultName;
  }
  if (ts.isNamespaceImport(bindings)) {
    return [...defaultName, bindings.name.text];
  }
  return [
    ...defaultName,
    ...valueSpecifiers(bindings.elements).map(({ local }) => local),
  ];
}

function recordImport(node: ts.ImportDeclaration, found: FileUses): void {
  const clause = node.importClause;
  const specifier = specifierOf(node.moduleSpecifier);
  if (clause === undefined) {
    found.uses.push({ specifier, passesOn: false });
    return;
  }
  const bindings = clause.namedBindings;
  if (
    clause.isTypeOnly ||
    (clause.name === undefined &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      namesOnlyTypes(bindings.elements))
  ) {
    return;
  }
  found.uses.push({ specifier, passesOn: false });
  for (const local of valueBindingsOf(clause)) {
    found.importedBindings.set(local, specifier);
  }
}

function recordExport(node: ts.ExportDeclaration, found: FileUses): void {
  if (node.isTypeOnly) {
    return;
  }
  const clause = node.exportClause;
  const named = clause !== undefined && ts.isNamedExports(clause);
  if (node.moduleSpecifier !== undefined) {
    if (!(named && namesOnlyTypes(clause.elements))) {
      found.uses.push({
        specifier: specifierOf(node.moduleSpecifier),
        passesOn: true,
      });
    }
    return;
  }
  if (named) {
    found.exportedLocals.push(
      ...valueSpecifiers(clause.elements).map(({ source }) => source),
    );
  }
}

function recordUse(node: ts.Node, found: FileUses): void {
  if (ts.isImportDeclaration(node)) {
    recordImport(node, found);
    return;
  }
  if (ts.isExportDeclaration(node)) {
    recordExport(node, found);
    return;
  }
  const isDynamic =
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword;
  if (isDynamic) {
    found.uses.push({
      specifier: specifierOf(node.arguments[0]),
      passesOn: false,
    });
  }
}

function isDirective(node: ts.Node): boolean {
  return (
    ts.isExpressionStatement(node) &&
    ts.isStringLiteral(node.expression) &&
    DIRECTIVES.includes(node.expression.text)
  );
}

function isForbidden(
  file: string,
  source: string,
  modules: readonly string[],
): boolean {
  const found: FileUses = {
    uses: [],
    importedBindings: new Map(),
    exportedLocals: [],
  };
  let isClosed = file.startsWith(APP_DIRECTORY);
  const visit = (node: ts.Node): void => {
    isClosed ||= isDirective(node);
    recordUse(node, found);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false));
  const passedOnImports = found.exportedLocals.flatMap((local) => {
    const specifier = found.importedBindings.get(local);
    return specifier === undefined ? [] : [{ specifier, passesOn: true }];
  });
  return [...found.uses, ...passedOnImports].some(
    ({ specifier, passesOn }) =>
      (isClosed || passesOn) &&
      modules.includes(resolvedPath(file, specifier) ?? ""),
  );
}

export function forbiddenCallers(root: string, entry: GuardedEntry): string[] {
  return listFiles(
    root,
    "src",
    (file) =>
      SOURCE_FILE.test(file) &&
      !TEST_FILE.test(file) &&
      file !== entry.entryFile,
  ).filter((file) =>
    isForbidden(file, readRepoFile(root, file), entry.modules),
  );
}
