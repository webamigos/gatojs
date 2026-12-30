import ts from "typescript";
import {
  DEFAULT_EXPORT,
  valueImports,
  valueSpecifiers,
  WHOLE_MODULE,
} from "../lib/architecture/source-imports";

export interface SourceFile {
  file: string;
  source: string;
}

interface StoryCoverage {
  components: SourceFile[];
  stories: SourceFile[];
  exceptions: Record<string, string>;
}

const COMPONENT_NAME = /^[A-Z](?:[A-Za-z0-9]*[a-z][A-Za-z0-9]*)?$/;
const COMPONENT_EXTENSION = /\.tsx$/;
const ALLOWED_IMPORTS = [
  /^@\//,
  /^react$/,
  /^lucide-react$/,
  /^storybook(?:\/|$)/,
  /^@storybook\//,
];
const SERVER_CODE = [
  /^@\/env$/,
  /^@\/server-registry\.generated$/,
  /^@\/app\/api\//,
  /^@\/features\/[^/]+\/services\//,
  /^@\/shared\/lib\/prisma$/,
  /^@\/shared\/lib\/auth\/(?!permissions$)/,
];
const GLOBAL_OBJECTS = new Set(["window", "globalThis", "self"]);

function parsed({ file, source }: SourceFile): ts.SourceFile {
  return ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

function isExported(statement: ts.Statement): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    (ts
      .getModifiers(statement)
      ?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword) ??
      false)
  );
}

function exportedNames(statement: ts.Statement): string[] {
  if (ts.isExportDeclaration(statement)) {
    const { exportClause, isTypeOnly } = statement;
    return !isTypeOnly && exportClause && ts.isNamedExports(exportClause)
      ? valueSpecifiers(exportClause.elements).map(({ local, source }) =>
          local === DEFAULT_EXPORT ? source : local,
        )
      : [];
  }
  if (ts.isExportAssignment(statement)) {
    return ts.isIdentifier(statement.expression)
      ? [statement.expression.text]
      : [];
  }
  if (!isExported(statement)) {
    return [];
  }
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap(({ name }) =>
      ts.isIdentifier(name) ? [name.text] : [],
    );
  }
  return (ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement)) &&
    statement.name
    ? [statement.name.text]
    : [];
}

export function exportedComponents(source: string): string[] {
  return parsed({ file: "component.tsx", source })
    .statements.flatMap(exportedNames)
    .filter((name) => COMPONENT_NAME.test(name));
}

function importedComponentFiles(story: SourceFile): string[] {
  return parsed(story)
    .statements.flatMap((statement) => valueImports(story.file, statement))
    .map(([, imported]) => imported)
    .filter(
      ({ name }) =>
        name === WHOLE_MODULE ||
        name === DEFAULT_EXPORT ||
        COMPONENT_NAME.test(name),
    )
    .map(({ modulePath }) => modulePath);
}

export function componentStoryGaps({
  components,
  stories,
  exceptions,
}: StoryCoverage): string[] {
  const shown = new Set(stories.flatMap(importedComponentFiles));
  const files = components
    .filter(({ source }) => exportedComponents(source).length > 0)
    .map(({ file }) => file);
  const hasStory = (file: string) =>
    shown.has(file.replace(COMPONENT_EXTENSION, ""));

  const missing = files
    .filter((file) => !hasStory(file) && !Object.hasOwn(exceptions, file))
    .map((file) => `${file}: no story`);
  const wrongExceptions = Object.entries(exceptions).flatMap(
    ([file, reason]) => {
      if (!files.includes(file)) {
        return [`${file}: exception without a component`];
      }
      if (hasStory(file)) {
        return [`${file}: exception although it has a story`];
      }
      return reason.trim() === ""
        ? [`${file}: exception without a reason`]
        : [];
    },
  );
  return [...missing, ...wrongExceptions];
}

function importedModule(node: ts.Node): ts.Node | undefined {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier;
  }
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument)
      ? node.argument.literal
      : undefined;
  }
  const isImportCall =
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"));
  return isImportCall ? node.arguments[0] : undefined;
}

function isRequest(node: ts.Node): boolean {
  if (!ts.isCallExpression(node)) {
    return false;
  }
  const { expression } = node;
  return ts.isPropertyAccessExpression(expression)
    ? expression.name.text === "fetch" &&
        ts.isIdentifier(expression.expression) &&
        GLOBAL_OBJECTS.has(expression.expression.text)
    : ts.isIdentifier(expression) && expression.text === "fetch";
}

function isAllowedImport(specifier: string): boolean {
  return (
    ALLOWED_IMPORTS.some((pattern) => pattern.test(specifier)) &&
    !SERVER_CODE.some((pattern) => pattern.test(specifier))
  );
}

export function storyImportProblems(story: SourceFile): string[] {
  const problems: string[] = [];
  const visit = (node: ts.Node) => {
    const specifier = importedModule(node);
    if (
      specifier !== undefined &&
      ts.isStringLiteralLike(specifier) &&
      !isAllowedImport(specifier.text)
    ) {
      problems.push(`${story.file}: imports ${specifier.text}`);
    }
    if (isRequest(node)) {
      problems.push(`${story.file}: calls fetch`);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed(story));
  return problems;
}
