import ts from "typescript";
import { resolvedRepoPath } from "./client-imports";
import { isScannedSourceFile } from "./module-entry-points";

export const WHOLE_MODULE = "*";
export const DEFAULT_EXPORT = "default";

const SOURCE_EXTENSION = /\.tsx?$/;
const GENERATED_FILE = /\.generated\.tsx?$/;
const UNCHECKED_DIRECTORIES = ["src/test/", "src/generated/"];

export interface ImportedValue {
  modulePath: string;
  name: string;
}

export function isProductionSource(file: string): boolean {
  return (
    isScannedSourceFile(file) &&
    !GENERATED_FILE.test(file) &&
    !UNCHECKED_DIRECTORIES.some((directory) => file.startsWith(directory))
  );
}

export function lineOf(node: ts.Node): number {
  const file = node.getSourceFile();
  return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
}

export function moduleOf(file: string, specifier: ts.Expression): string {
  if (!ts.isStringLiteralLike(specifier)) {
    return "";
  }
  const path = resolvedRepoPath(file, specifier.text) ?? specifier.text;
  return path.replace(SOURCE_EXTENSION, "");
}

export function valueSpecifiers<
  T extends ts.ImportSpecifier | ts.ExportSpecifier,
>(elements: readonly T[]): { local: string; source: string }[] {
  return elements
    .filter((element) => !element.isTypeOnly)
    .map(({ name, propertyName }) => ({
      local: name.text,
      source: (propertyName ?? name).text,
    }));
}

export function valueImports(
  file: string,
  statement: ts.Statement,
): [string, ImportedValue][] {
  if (!ts.isImportDeclaration(statement)) {
    return [];
  }
  const clause = statement.importClause;
  if (clause === undefined || clause.isTypeOnly) {
    return [];
  }
  const modulePath = moduleOf(file, statement.moduleSpecifier);
  const imports: [string, ImportedValue][] = [];
  if (clause.name !== undefined) {
    imports.push([clause.name.text, { modulePath, name: DEFAULT_EXPORT }]);
  }
  const bindings = clause.namedBindings;
  if (bindings === undefined) {
    return imports;
  }
  if (ts.isNamespaceImport(bindings)) {
    return [
      ...imports,
      [bindings.name.text, { modulePath, name: WHOLE_MODULE }],
    ];
  }
  return [
    ...imports,
    ...valueSpecifiers(bindings.elements).map(
      ({ local, source }): [string, ImportedValue] => [
        local,
        { modulePath, name: source },
      ],
    ),
  ];
}

export function isDynamicImport(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
  );
}

function awaitedValue(node: ts.Node): ts.Node {
  return ts.isAwaitExpression(node.parent) ||
    ts.isParenthesizedExpression(node.parent)
    ? awaitedValue(node.parent)
    : node;
}

function sourceNameOf({
  dotDotDotToken,
  name,
  propertyName,
}: ts.BindingElement): string {
  const key = propertyName ?? name;
  const literal = ts.isComputedPropertyName(key) ? key.expression : key;
  if (ts.isStringLiteralLike(literal)) {
    return literal.text;
  }
  return dotDotDotToken === undefined && ts.isIdentifier(key)
    ? key.text
    : WHOLE_MODULE;
}

export function nameTakenAs(
  binding: ts.BindingName,
  local: string,
): string | undefined {
  if (!ts.isObjectBindingPattern(binding)) {
    return WHOLE_MODULE;
  }
  const element = binding.elements.find(
    ({ name }) => ts.isIdentifier(name) && name.text === local,
  );
  return element && sourceNameOf(element);
}

export function namesTakenFrom(call: ts.CallExpression): string[] {
  const value = awaitedValue(call);
  const { parent } = value;
  if (value !== call && ts.isPropertyAccessExpression(parent)) {
    return [parent.name.text];
  }
  if (
    !ts.isVariableDeclaration(parent) ||
    !ts.isObjectBindingPattern(parent.name)
  ) {
    return [WHOLE_MODULE];
  }
  return parent.name.elements.map(sourceNameOf);
}
