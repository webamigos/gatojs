import path from "node:path";
import ts from "typescript";
import { listFiles, readRepoFile } from "./repo-files";

const MAIL_DIRECTORY = "src/shared/lib/mail";
const ALIAS_ROOT = "@/";
const SOURCE_ROOT = "src/";
const RELATIVE_SPECIFIER = /^\.\.?\//;
const SOURCE_FILE = /\.tsx?$/;
const COMPONENT_FILE = /\.tsx$/;
const GENERATED_REGISTRY_PATH = /^src\/[^/]+\.generated\.ts$/;
const TEST_FILE_PATH = /(^|\/)__tests__\//;
// WHY: the worker build reads the React Email path rule, module attachment sources run in
// the worker, and the generated server registry builds the mail transport descriptors, so
// these are reachable without loading the React-based index.
const PUBLIC_ENTRIES = [
  "index",
  "emails",
  "layout",
  "react-email-paths",
  "attachment-sources",
  "transport-descriptors",
];
const INTERNAL_EMAIL_PREFIX = "emails/components/";
const DEFINE_EMAIL_ENTRY = "define-email";
const TESTING_ENTRY = "testing";
const GUIDANCE = "import from @/shared/lib/mail";
const TESTING_GUIDANCE = "testing helper in production code";

function specifiersOf(file: string, source: string): string[] {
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

function resolvedPath(file: string, specifier: string): string | null {
  if (specifier.startsWith(ALIAS_ROOT)) {
    return `${SOURCE_ROOT}${specifier.slice(ALIAS_ROOT.length)}`;
  }
  if (RELATIVE_SPECIFIER.test(specifier)) {
    return path.posix.join(path.posix.dirname(file), specifier);
  }
  return null;
}

function insideMailDirectory(target: string): boolean {
  return target.startsWith(`${MAIL_DIRECTORY}/`);
}

function violationFor(file: string, specifier: string): string | null {
  const target = resolvedPath(file, specifier);
  if (
    target === null ||
    !insideMailDirectory(target) ||
    insideMailDirectory(file) ||
    GENERATED_REGISTRY_PATH.test(file)
  ) {
    return null;
  }
  const entry = target.slice(MAIL_DIRECTORY.length + 1);
  if (entry === "" || PUBLIC_ENTRIES.includes(entry)) {
    return null;
  }
  if (entry === DEFINE_EMAIL_ENTRY) {
    return null;
  }
  if (entry === TESTING_ENTRY) {
    return TEST_FILE_PATH.test(file)
      ? null
      : `${file} imports ${specifier}; ${TESTING_GUIDANCE}; ${GUIDANCE}`;
  }
  if (entry.startsWith(INTERNAL_EMAIL_PREFIX)) {
    return `${file} imports ${specifier}; ${GUIDANCE}`;
  }
  if (entry.startsWith("emails/")) {
    return null;
  }
  return `${file} imports ${specifier}; ${GUIDANCE}`;
}

export function findMailSurfaceViolations(root: string): string[] {
  return listFiles(root, "src", (file) => SOURCE_FILE.test(file)).flatMap(
    (file) =>
      specifiersOf(file, readRepoFile(root, file)).flatMap((specifier) => {
        const violation = violationFor(file, specifier);
        return violation === null ? [] : [violation];
      }),
  );
}
