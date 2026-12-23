import path from "node:path";
import ts from "typescript";

const ALIAS_ROOT = "@/";
const SOURCE_ROOT = "src/";
const RELATIVE_SPECIFIER = /^\.\.?\//;
const COMPONENT_FILE = /\.tsx$/;

export function specifiersOf(file: string, source: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    false,
    COMPONENT_FILE.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

export function resolvedPath(file: string, specifier: string): string | null {
  if (specifier.startsWith(ALIAS_ROOT)) {
    return `${SOURCE_ROOT}${specifier.slice(ALIAS_ROOT.length)}`;
  }
  if (RELATIVE_SPECIFIER.test(specifier)) {
    return path.posix.join(path.posix.dirname(file), specifier);
  }
  return null;
}
