import ts from "typescript";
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
const SELECTIONS: readonly string[] = ["include", "select"];
const RELATION_COUNT = "_count";
const MODEL_BLOCK = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
const FIELD = /^\s*(\w+)[ \t]+(\w+)(\[\])?/gm;

interface Relation {
  model: string;
  isList: boolean;
}

export type PrismaModels = ReadonlyMap<string, ReadonlyMap<string, Relation>>;

type Values = ReadonlyMap<string, readonly ts.Expression[]>;

interface QueryFile {
  delegates: ReadonlyMap<string, string>;
  aliases: ReadonlyMap<string, string>;
  models: PrismaModels;
  values: Values;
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

function unwrapped(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isTypeAssertionExpression(node)
    ? unwrapped(node.expression)
    : node;
}

function variablesOf(
  sourceFile: ts.SourceFile,
): (ts.VariableDeclaration & { initializer: ts.Expression })[] {
  const found: (ts.VariableDeclaration & { initializer: ts.Expression })[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
      found.push(
        node as ts.VariableDeclaration & { initializer: ts.Expression },
      );
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function takenMembers({
  name,
  initializer,
}: ts.VariableDeclaration & { initializer: ts.Expression }): [
  string,
  string | undefined,
][] {
  if (ts.isIdentifier(name)) {
    return [[name.text, memberName(unwrapped(initializer))]];
  }
  if (!ts.isObjectBindingPattern(name)) {
    return [];
  }
  return name.elements.flatMap((element): [string, string | undefined][] =>
    ts.isIdentifier(element.name)
      ? [
          [
            element.name.text,
            propertyName(element.propertyName ?? element.name),
          ],
        ]
      : [],
  );
}

export function readQueryFile(
  sourceFile: ts.SourceFile,
  models: PrismaModels,
): QueryFile {
  const delegates = new Map(
    [...models.keys()].map((model) => [delegateNameOf(model), model]),
  );
  const values = new Map<string, ts.Expression[]>();
  const aliases = new Map<string, string>();
  for (const variable of variablesOf(sourceFile)) {
    const { name, initializer } = variable;
    if (ts.isIdentifier(name)) {
      values.set(name.text, [...(values.get(name.text) ?? []), initializer]);
    }
    for (const [local, member] of takenMembers(variable)) {
      const model = member === undefined ? undefined : delegates.get(member);
      if (model !== undefined) {
        aliases.set(local, model);
      }
    }
  }
  return { delegates, aliases, models, values };
}

function modelOfDelegate(
  file: QueryFile,
  node: ts.Expression,
): string | undefined {
  const delegate = unwrapped(node);
  return ts.isIdentifier(delegate)
    ? file.aliases.get(delegate.text)
    : file.delegates.get(memberName(delegate) ?? "");
}

function objectsIn(
  values: Values,
  expression: ts.Expression,
  followed: ReadonlySet<string> = new Set(),
): ts.ObjectLiteralExpression[] {
  const node = unwrapped(expression);
  const inEach = (parts: readonly ts.Expression[], names = followed) =>
    parts.flatMap((part) => objectsIn(values, part, names));
  if (ts.isObjectLiteralExpression(node)) {
    return [node];
  }
  if (ts.isIdentifier(node)) {
    return followed.has(node.text)
      ? []
      : inEach(values.get(node.text) ?? [], new Set([...followed, node.text]));
  }
  if (ts.isConditionalExpression(node)) {
    return inEach([node.whenTrue, node.whenFalse]);
  }
  if (ts.isBinaryExpression(node)) {
    return inEach([node.left, node.right]);
  }
  return ts.isCallExpression(node) ? inEach(node.arguments) : [];
}

function entriesIn(
  values: Values,
  expression: ts.Expression,
  opened: ReadonlySet<ts.Node> = new Set(),
): [string | undefined, ts.Expression][] {
  return objectsIn(values, expression)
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
                values,
                property.expression,
                new Set([...opened, object]),
              )
            : [];
        },
      ),
    );
}

function selectionsIn(
  values: Values,
  expression: ts.Expression,
): ts.Expression[] {
  return entriesIn(values, expression)
    .filter(([name]) => name !== undefined && SELECTIONS.includes(name))
    .map(([, selection]) => selection);
}

function countedModels(
  { models, values }: QueryFile,
  model: string,
  count: ts.Expression,
): string[] {
  const relations = models.get(model) ?? new Map<string, Relation>();
  if (objectsIn(values, count).length === 0) {
    return [...relations.values()]
      .filter(({ isList }) => isList)
      .map((relation) => relation.model);
  }
  return selectionsIn(values, count)
    .flatMap((selection) => entriesIn(values, selection))
    .flatMap(([name]) => relations.get(name ?? "")?.model ?? []);
}

function broughtModels(
  file: QueryFile,
  model: string,
  query: ts.Expression,
  visited: Set<string>,
): string[] {
  return selectionsIn(file.values, query)
    .flatMap((selection) => entriesIn(file.values, selection))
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
  const query =
    ts.isCallExpression(parent) && parent.expression === node
      ? parent.arguments[0]
      : undefined;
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
