import ts from "typescript";
import { z } from "zod";
import {
  API_KEY_ROUTE,
  API_KEY_ROUTE_MODULE,
  constantCalls,
  exportedNames,
  HTTP_METHODS,
  parse,
  propertyName,
  ROUTE_FILE,
} from "./module-entry-points";
import {
  applyProjectExceptions,
  type Finding,
  readProjectFile,
} from "./project-exceptions";
import { unique } from "./repo-files";
import {
  type ImportedValue,
  isDynamicImport,
  moduleOf,
  namesTakenFrom,
  valueImports,
  valueSpecifiers,
  WHOLE_MODULE,
} from "./source-imports";

const PROJECT_FILE = "api-routes.project.json";
const SECTION = "withoutApiKeyRoute";
const MALFORMED = `${PROJECT_FILE} must be JSON like { "${SECTION}": { "<path>#<METHOD>": "<reason>" } }`;
const API_DIRECTORY = "src/app/api/";
const KEY_API_DIRECTORY = "src/app/api/v1/";
const API_KEYS_DIRECTORY = "src/features/api-keys/";
const KEY_CHECK_MODULE = `${API_KEYS_DIRECTORY}services/authenticate-api-key`;
const KEY_CHECKS: readonly string[] = ["authenticateApiKey", "checkApiKey"];
const OPERATION = "operation";
const EXPORT_ALL = "*";

const projectFileSchema = z.strictObject({
  [SECTION]: z.record(z.string(), z.string()).default({}),
});

interface ApiRouteExceptions {
  exceptions: ReadonlyMap<string, string>;
  problems: string[];
}

interface ExportedValue {
  name: string;
  localName: string | undefined;
}

interface RouteFindings {
  unwrapped: Finding[];
  operationProblems: string[];
}

export function readApiRouteExceptions(
  source: string | null,
): ApiRouteExceptions {
  const projectFile = readProjectFile(projectFileSchema, source);
  if (projectFile === null) {
    return { exceptions: new Map(), problems: [MALFORMED] };
  }
  return {
    exceptions: new Map(Object.entries(projectFile[SECTION])),
    problems: [],
  };
}

function isRouteGroup(segment: string): boolean {
  return segment.startsWith("(") && segment.endsWith(")");
}

function isParallelSlot(segment: string): boolean {
  return segment.startsWith("@");
}

function servedPath(path: string): string {
  return path
    .split("/")
    .filter((segment) => !isRouteGroup(segment) && !isParallelSlot(segment))
    .join("/");
}

function isApiFile(path: string): boolean {
  return servedPath(path).startsWith(API_DIRECTORY);
}

function isKeyApiRoute(path: string): boolean {
  return (
    servedPath(path).startsWith(KEY_API_DIRECTORY) && ROUTE_FILE.test(path)
  );
}

function reexportedValues(
  path: string,
  statement: ts.Statement,
): ImportedValue[] {
  if (
    !ts.isExportDeclaration(statement) ||
    statement.isTypeOnly ||
    statement.moduleSpecifier === undefined
  ) {
    return [];
  }
  const modulePath = moduleOf(path, statement.moduleSpecifier);
  const { exportClause } = statement;
  return exportClause !== undefined && ts.isNamedExports(exportClause)
    ? valueSpecifiers(exportClause.elements).map(({ source }) => ({
        modulePath,
        name: source,
      }))
    : [{ modulePath, name: WHOLE_MODULE }];
}

function dynamicallyImportedValues(
  path: string,
  sourceFile: ts.SourceFile,
): ImportedValue[] {
  const values: ImportedValue[] = [];
  const visit = (node: ts.Node) => {
    if (isDynamicImport(node)) {
      const modulePath = moduleOf(path, node.arguments[0]);
      values.push(
        ...namesTakenFrom(node).map((name) => ({ modulePath, name })),
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return values;
}

function keyChecksIn({ modulePath, name }: ImportedValue): readonly string[] {
  if (modulePath === KEY_CHECK_MODULE && name === WHOLE_MODULE) {
    return KEY_CHECKS;
  }
  return modulePath.startsWith(API_KEYS_DIRECTORY)
    ? KEY_CHECKS.filter((keyCheck) => keyCheck === name)
    : [];
}

function keyCheckImports(path: string, sourceFile: ts.SourceFile): string[] {
  const imported = [
    ...sourceFile.statements.flatMap((statement) => [
      ...valueImports(path, statement).map(([, value]) => value),
      ...reexportedValues(path, statement),
    ]),
    ...dynamicallyImportedValues(path, sourceFile),
  ];
  return unique(imported.flatMap(keyChecksIn)).map(
    (name) =>
      `${path} imports ${name}. Use apiKeyRoute, which also records the call.`,
  );
}

function exportListValues(statement: ts.ExportDeclaration): ExportedValue[] {
  const { exportClause, moduleSpecifier } = statement;
  if (statement.isTypeOnly) {
    return [];
  }
  if (exportClause === undefined) {
    return [{ name: EXPORT_ALL, localName: undefined }];
  }
  if (ts.isNamespaceExport(exportClause)) {
    return [{ name: exportClause.name.text, localName: undefined }];
  }
  return valueSpecifiers(exportClause.elements).map(
    ({ local: exportedName, source: localName }) => ({
      name: exportedName,
      localName: moduleSpecifier === undefined ? localName : undefined,
    }),
  );
}

function exportedMethods(sourceFile: ts.SourceFile): ExportedValue[] {
  return sourceFile.statements
    .flatMap((statement) =>
      ts.isExportDeclaration(statement)
        ? exportListValues(statement)
        : exportedNames(statement, new Map()).map(({ name }) => ({
            name,
            localName: name,
          })),
    )
    .filter(({ name }) => name === EXPORT_ALL || HTTP_METHODS.includes(name));
}

function wrapperNames(
  path: string,
  sourceFile: ts.SourceFile,
): ReadonlySet<string> {
  return new Set(
    sourceFile.statements
      .flatMap((statement) => valueImports(path, statement))
      .filter(
        ([, { modulePath, name }]) =>
          modulePath === API_KEY_ROUTE_MODULE && name === API_KEY_ROUTE,
      )
      .map(([localName]) => localName),
  );
}

function canSetOperation(property: ts.ObjectLiteralElementLike): boolean {
  return (
    ts.isSpreadAssignment(property) ||
    ts.isComputedPropertyName(property.name) ||
    propertyName(property.name) === OPERATION
  );
}

function hasLiteralOperation(call: ts.CallExpression): boolean {
  const options = call.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return false;
  }
  const property = options.properties.filter(canSetOperation).at(-1);
  return (
    property !== undefined &&
    ts.isPropertyAssignment(property) &&
    !ts.isComputedPropertyName(property.name) &&
    ts.isStringLiteral(property.initializer)
  );
}

function checkMethods(path: string, sourceFile: ts.SourceFile): RouteFindings {
  const wrappedCalls: ReadonlyMap<string | undefined, ts.CallExpression> =
    constantCalls(sourceFile.statements, wrapperNames(path, sourceFile));
  const unwrapped: Finding[] = [];
  const operationProblems: string[] = [];
  for (const { name, localName } of exportedMethods(sourceFile)) {
    const key = `${path}#${name}`;
    const call = wrappedCalls.get(localName);
    if (call === undefined) {
      unwrapped.push({
        key,
        message: `${key} does not use apiKeyRoute, so it has no key check, limit or call log. Wrap it, or add a reason to ${PROJECT_FILE}.`,
      });
    } else if (!hasLiteralOperation(call)) {
      operationProblems.push(`${key} needs a string literal as operation`);
    }
  }
  return { unwrapped, operationProblems };
}

export function findUnwrappedApiRoutes({
  files,
  exceptions,
  apiKeysInstalled,
}: {
  files: ReadonlyMap<string, string>;
  exceptions: ReadonlyMap<string, string>;
  apiKeysInstalled: boolean;
}): string[] {
  if (!apiKeysInstalled) {
    return [];
  }
  const apiFiles = [...files]
    .filter(([path]) => isApiFile(path))
    .map(([path, source]) => ({ path, sourceFile: parse(path, source) }));
  const routes = apiFiles
    .filter(({ path }) => isKeyApiRoute(path))
    .map(({ path, sourceFile }) => checkMethods(path, sourceFile));
  return unique([
    ...apiFiles.flatMap(({ path, sourceFile }) =>
      keyCheckImports(path, sourceFile),
    ),
    ...routes.flatMap(({ operationProblems }) => operationProblems),
    ...applyProjectExceptions(
      `${PROJECT_FILE}: ${SECTION}`,
      routes.flatMap(({ unwrapped }) => unwrapped),
      exceptions,
    ),
  ]);
}
