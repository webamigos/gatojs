import ts from "typescript";
import { possibleValues, readLocalValues, unwrapped } from "./local-values";
import { parse, propertyName } from "./module-entry-points";
import {
  DEFAULT_EXPORT,
  type ImportedValue,
  isProductionSource,
  valueImports,
} from "./source-imports";
import { memberName } from "./user-writes";

export interface DataScopeSource {
  path: string;
  source: string;
}

export interface ModelDefinition {
  model: string;
  name: string;
  path: string;
}

export interface SourceUnit {
  path: string;
  sourceFile: ts.SourceFile;
  imports: ReadonlyMap<string, ImportedValue>;
}

interface DefinitionCall {
  model: string | undefined;
  name: string;
  path: string;
}

const MODEL = "model";
const MODULE_SUFFIX = /(\/index)?\.tsx?$/;

function readUnit({ path, source }: DataScopeSource): SourceUnit {
  const sourceFile = parse(path, source);
  return {
    path,
    sourceFile,
    imports: new Map(
      sourceFile.statements.flatMap((statement) =>
        valueImports(path, statement),
      ),
    ),
  };
}

export function unitsWith(
  files: readonly DataScopeSource[],
  texts: readonly string[],
): SourceUnit[] {
  return files
    .filter(
      ({ path, source }) =>
        isProductionSource(path) && texts.some((text) => source.includes(text)),
    )
    .map(readUnit);
}

export function originalName({ imports }: SourceUnit, node: ts.Node): string {
  return ts.isIdentifier(node)
    ? (imports.get(node.text)?.name ?? node.text)
    : (memberName(node) ?? "");
}

function canSetModel(property: ts.ObjectLiteralElementLike): boolean {
  return (
    ts.isSpreadAssignment(property) ||
    ts.isComputedPropertyName(property.name) ||
    propertyName(property.name) === MODEL
  );
}

function modelOf(options: ts.Expression): string | undefined {
  if (!ts.isObjectLiteralExpression(options)) {
    return undefined;
  }
  const property = options.properties.filter(canSetModel).at(-1);
  if (property === undefined || !ts.isPropertyAssignment(property)) {
    return undefined;
  }
  const value = unwrapped(property.initializer);
  return ts.isStringLiteralLike(value) ? value.text : undefined;
}

function variableNameOf(node: ts.Node): string {
  if (ts.isSourceFile(node)) {
    return DEFAULT_EXPORT;
  }
  return ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
    ? node.name.text
    : variableNameOf(node.parent);
}

function definitionCalls(
  unit: SourceUnit,
  factories: readonly string[],
): DefinitionCall[] {
  const valueOf = readLocalValues(unit.sourceFile);
  const calls: DefinitionCall[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      factories.includes(originalName(unit, node.expression))
    ) {
      const options = node.arguments
        .slice(0, 1)
        .flatMap((argument) => possibleValues(valueOf, argument));
      calls.push({
        model: options.length === 1 ? modelOf(options[0]) : undefined,
        name: variableNameOf(node),
        path: unit.path,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(unit.sourceFile);
  return calls;
}

export function findDefinitions(
  files: readonly DataScopeSource[],
  factories: readonly string[],
): { definitions: ModelDefinition[]; unreadablePaths: string[] } {
  const calls = unitsWith(files, factories).flatMap((unit) =>
    definitionCalls(unit, factories),
  );
  return {
    definitions: calls.flatMap(({ model, ...place }) =>
      model === undefined ? [] : [{ model, ...place }],
    ),
    unreadablePaths: calls
      .filter(({ model }) => model === undefined)
      .map(({ path }) => path),
  };
}

// WHY: a module can hand on a definition from its api.ts, so a path that is not the one of the
// definition leaves the name to decide.
export function modelsNamed(
  { imports, path }: SourceUnit,
  expression: ts.Expression | undefined,
  definitions: readonly ModelDefinition[],
): Set<string> {
  const node = expression && unwrapped(expression);
  if (node === undefined || !ts.isIdentifier(node)) {
    return new Set();
  }
  const imported = imports.get(node.text);
  const sameName = definitions.filter(
    ({ name }) => name === (imported?.name ?? node.text),
  );
  const modulePath = imported?.modulePath ?? path.replace(MODULE_SUFFIX, "");
  const samePath = sameName.filter(
    (definition) => definition.path.replace(MODULE_SUFFIX, "") === modulePath,
  );
  const named =
    samePath.length > 0 || imported === undefined ? samePath : sameName;
  return new Set(named.map(({ model }) => model));
}
