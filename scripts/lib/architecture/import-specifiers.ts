import path from "node:path";
import ts from "typescript";

const ALIAS_ROOT = "@/";
const SOURCE_ROOT = "src/";
const RELATIVE_SPECIFIER = /^\.\.?\//;
const SOURCE_EXTENSION = /\.[jt]sx?$/;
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
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

export function resolvedPath(file: string, specifier: string): string | null {
  const target = specifier.replace(SOURCE_EXTENSION, "");
  if (target.startsWith(ALIAS_ROOT)) {
    return path.posix.join(SOURCE_ROOT, target.slice(ALIAS_ROOT.length));
  }
  if (RELATIVE_SPECIFIER.test(target)) {
    return path.posix.join(path.posix.dirname(file), target);
  }
  return null;
}
