import ts from "typescript";
import {
  type LocalValues,
  possibleValues,
  readLocalValues,
  unwrapped,
} from "./local-values";
import { propertyName } from "./module-entry-points";
import { memberName } from "./user-writes";

const METHODS_THAT_ONLY_CREATE: ReadonlySet<string> = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
]);
const METHODS_THAT_REACH_RECORDS: ReadonlySet<string> = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);
const METHODS_WITHOUT_ARGUMENTS: ReadonlySet<string> = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "count",
  "deleteMany",
]);
const SELECTIONS: readonly string[] = ["include", "select"];
const RELATION_COUNT = "_count";
const MODEL_BLOCK = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
const FIELD = /^\s*(\w+)[ \t]+(\w+)(\[\])?/gm;

interface Relation {
  model: string;
  isList: boolean;
}

export type PrismaModels = ReadonlyMap<string, ReadonlyMap<string, Relation>>;

interface QueryFile {
  delegates: ReadonlyMap<string, string>;
  models: PrismaModels;
  valueOf: LocalValues;
}

export function readPrismaModels(schema: string): PrismaModels {
  const blocks = [...schema.matchAll(MODEL_BLOCK)];
  const names = new Set(blocks.map(([, name]) => name));
  return new Map(
    blocks.map(([, name, body]) => [
      name,
      new Map(
        [...body.matchAll(FIELD)]
          .filter(([, , type]) => names.has(type))
          .map(([, field, model, list]) => [
            field,
            { model, isList: list !== undefined },
          ]),
      ),
    ]),
  );
}

export function delegateNameOf(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

export function readQueryFile(
  sourceFile: ts.SourceFile,
  models: PrismaModels,
): QueryFile {
  return {
    delegates: new Map(
      [...models.keys()].map((model) => [delegateNameOf(model), model]),
    ),
    models,
    valueOf: readLocalValues(sourceFile),
  };
}

function modelOfDelegate(
  { delegates, valueOf }: QueryFile,
  node: ts.Expression,
): string | undefined {
  const delegate = unwrapped(node);
  const member = ts.isIdentifier(delegate)
    ? valueOf(delegate)?.takenMember
    : memberName(delegate);
  return member === undefined ? undefined : delegates.get(member);
}

function objectsIn(
  valueOf: LocalValues,
  expression: ts.Expression,
): ts.ObjectLiteralExpression[] {
  return possibleValues(valueOf, expression).flatMap((value) => {
    if (ts.isObjectLiteralExpression(value)) {
      return [value];
    }
    return ts.isCallExpression(value)
      ? value.arguments.flatMap((argument) => objectsIn(valueOf, argument))
      : [];
  });
}

function entriesIn(
  valueOf: LocalValues,
  expression: ts.Expression,
  opened: ReadonlySet<ts.Node> = new Set(),
): [string | undefined, ts.Expression][] {
  return objectsIn(valueOf, expression)
    .filter((object) => !opened.has(object))
    .flatMap((object) =>
      object.properties.flatMap(
        (property): [string | undefined, ts.Expression][] => {
          if (ts.isPropertyAssignment(property)) {
            return [[propertyName(property.name), property.initializer]];
          }
          if (ts.isShorthandPropertyAssignment(property)) {
            return [[property.name.text, property.name]];
          }
          return ts.isSpreadAssignment(property)
            ? entriesIn(
                valueOf,
                property.expression,
                new Set([...opened, object]),
              )
            : [];
        },
      ),
    );
}

function selectionsIn(
  valueOf: LocalValues,
  expression: ts.Expression,
): ts.Expression[] {
  return entriesIn(valueOf, expression)
    .filter(([name]) => name !== undefined && SELECTIONS.includes(name))
    .map(([, selection]) => selection);
}

function countedModels(
  { models, valueOf }: QueryFile,
  model: string,
  count: ts.Expression,
): string[] {
  const relations = models.get(model) ?? new Map<string, Relation>();
  if (objectsIn(valueOf, count).length === 0) {
    return [...relations.values()]
      .filter(({ isList }) => isList)
      .map((relation) => relation.model);
  }
  return selectionsIn(valueOf, count)
    .flatMap((selection) => entriesIn(valueOf, selection))
    .flatMap(([name]) => relations.get(name ?? "")?.model ?? []);
}

function broughtModels(
  file: QueryFile,
  model: string,
  query: ts.Expression,
  visited: Set<string>,
): string[] {
  return selectionsIn(file.valueOf, query)
    .flatMap((selection) => entriesIn(file.valueOf, selection))
    .filter(([, value]) => value.kind !== ts.SyntaxKind.FalseKeyword)
    .flatMap(([name, value]) => {
      if (name === RELATION_COUNT) {
        return countedModels(file, model, value);
      }
      const related = file.models.get(model)?.get(name ?? "")?.model;
      const step = `${model}@${value.pos}`;
      if (related === undefined || visited.has(step)) {
        return [];
      }
      visited.add(step);
      return [related, ...broughtModels(file, related, value, visited)];
    });
}

export function modelsReadAt(file: QueryFile, node: ts.Node): string[] {
  if (
    !ts.isPropertyAccessExpression(node) &&
    !ts.isElementAccessExpression(node)
  ) {
    return [];
  }
  const method = memberName(node) ?? "";
  const onlyCreates = METHODS_THAT_ONLY_CREATE.has(method);
  if (!onlyCreates && !METHODS_THAT_REACH_RECORDS.has(method)) {
    return [];
  }
  const model = modelOfDelegate(file, node.expression);
  if (model === undefined) {
    return [];
  }
  const { parent } = node;
  const isCalled = ts.isCallExpression(parent) && parent.expression === node;
  const query = isCalled ? parent.arguments[0] : undefined;
  if (
    isCalled &&
    query === undefined &&
    !METHODS_WITHOUT_ARGUMENTS.has(method)
  ) {
    return [];
  }
  return [
    ...(onlyCreates ? [] : [model]),
    ...(query === undefined
      ? []
      : broughtModels(file, model, query, new Set())),
  ];
}

export function namesThatReach(
  models: PrismaModels,
  wanted: ReadonlySet<string>,
): string[] {
  const relationNames = [...models.values()].flatMap((relations) =>
    [...relations]
      .filter(([, { model }]) => wanted.has(model))
      .map(([name]) => name),
  );
  return [...[...wanted].map(delegateNameOf), ...relationNames, RELATION_COUNT];
}
