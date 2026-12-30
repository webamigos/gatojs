import ts from "typescript";
import { PROJECT_FILE, PROJECT_SECTION } from "./data-scope-exceptions";
import { readLocalValues } from "./local-values";
import {
  type DataScopeSource,
  findDefinitions,
  type ModelDefinition,
  modelsNamed,
  originalName,
  type SourceUnit,
  unitsWith,
} from "./model-definitions";
import { boundNames, propertyName } from "./module-entry-points";
import {
  modelsReadAt,
  namesThatReach,
  readPrismaModels,
  readQueryFile,
  type PrismaModels,
} from "./prisma-queries";
import { applyProjectExceptions, type Finding } from "./project-exceptions";
import { unique } from "./repo-files";
import { DEFAULT_EXPORT } from "./source-imports";
import { scopesWidenedAt } from "./widened-scopes";

export {
  DATA_SCOPE_EXCEPTIONS,
  readDataScopeExceptions,
} from "./data-scope-exceptions";
export type { DataScopeSource } from "./model-definitions";

interface ModelUse {
  used: Set<string>;
  scoped: Set<string>;
}

interface Definitions {
  scopes: readonly ModelDefinition[];
  runnable: readonly ModelDefinition[];
}

interface ScopeCall {
  model: string;
  name: string;
  method: string;
}

const SCOPE_FACTORIES = ["defineDataScope"];
const RUNNABLE_FACTORIES = ["defineWorkflow", "defineArchive"];
const RUNNERS = [
  "runTransition",
  "applyTransition",
  "applyTransitionWithActor",
  "runArchive",
  "runRestore",
  "getStatusHistoryQuery",
];
const HISTORY_COMPONENT = "StatusHistory";
const HISTORY_WORKFLOW = "workflow";
const CONDITION_METHOD = "where";
const SCOPE_METHODS = [CONDITION_METHOD, "every", "assertVisible"];
const MODULE_LEVEL = "<module>";

export function findDataScopes(
  files: readonly DataScopeSource[],
): ModelDefinition[] {
  return findDefinitions(files, SCOPE_FACTORIES).definitions;
}

function scopeCallAt(
  unit: SourceUnit,
  node: ts.Node,
  scopes: readonly ModelDefinition[],
): ScopeCall | undefined {
  if (
    !ts.isCallExpression(node) ||
    !ts.isPropertyAccessExpression(node.expression)
  ) {
    return undefined;
  }
  const { expression: scope, name } = node.expression;
  const method = name.text;
  if (!SCOPE_METHODS.includes(method)) {
    return undefined;
  }
  const [model, ...others] = modelsNamed(unit, scope, scopes);
  return model === undefined || others.length > 0
    ? undefined
    : { model, name: scope.getText(), method };
}

function shownWorkflow(
  node: ts.JsxOpeningLikeElement,
): ts.Expression | undefined {
  for (const attribute of node.attributes.properties) {
    if (
      ts.isJsxAttribute(attribute) &&
      attribute.name.getText() === HISTORY_WORKFLOW &&
      attribute.initializer !== undefined &&
      ts.isJsxExpression(attribute.initializer)
    ) {
      return attribute.initializer.expression;
    }
  }
  return undefined;
}

function modelsRunAt(
  unit: SourceUnit,
  node: ts.Node,
  runnable: readonly ModelDefinition[],
): string[] {
  if (ts.isCallExpression(node)) {
    return RUNNERS.includes(originalName(unit, node.expression))
      ? node.arguments.flatMap((argument) => [
          ...modelsNamed(unit, argument, runnable),
        ])
      : [];
  }
  return (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
    originalName(unit, node.tagName) === HISTORY_COMPONENT
    ? [...modelsNamed(unit, shownWorkflow(node), runnable)]
    : [];
}

function ownName(node: ts.Node): string | undefined {
  if (ts.isVariableDeclaration(node)) {
    return boundNames(node.name).join(",");
  }
  if (ts.isFunctionDeclaration(node)) {
    return node.name?.text ?? DEFAULT_EXPORT;
  }
  if (ts.isExportAssignment(node)) {
    return DEFAULT_EXPORT;
  }
  if (ts.isConstructorDeclaration(node)) {
    return "constructor";
  }
  return ts.isMethodDeclaration(node) ||
    ts.isAccessor(node) ||
    ts.isPropertyDeclaration(node)
    ? propertyName(node.name)
    : undefined;
}

function visitWithOwner(
  { sourceFile }: SourceUnit,
  see: (node: ts.Node, owner: ts.Node) => void,
): void {
  const visit = (node: ts.Node, outer: ts.Node | undefined) => {
    const owner = outer ?? (ownName(node) === undefined ? undefined : node);
    see(node, owner ?? sourceFile);
    ts.forEachChild(node, (child) => visit(child, owner));
  };
  visit(sourceFile, undefined);
}

function keyOf({ path }: SourceUnit, owner: ts.Node): string {
  return `${path}#${ownName(owner) ?? MODULE_LEVEL}`;
}

function usesByOwner(
  unit: SourceUnit,
  { scopes, runnable }: Definitions,
  models: PrismaModels,
): Map<ts.Node, ModelUse> {
  const queries = readQueryFile(unit.sourceFile, models);
  const uses = new Map<ts.Node, ModelUse>();
  visitWithOwner(unit, (node, owner) => {
    const use = uses.get(owner) ?? { used: new Set(), scoped: new Set() };
    uses.set(owner, use);
    for (const model of [
      ...modelsReadAt(queries, node),
      ...modelsRunAt(unit, node, runnable),
    ]) {
      use.used.add(model);
    }
    const call = scopeCallAt(unit, node, scopes);
    if (call !== undefined) {
      use.scoped.add(call.model);
    }
  });
  return uses;
}

function findingOf(key: string, { model, name }: ModelDefinition): Finding {
  return {
    key,
    message: `${key} reads ${model} without its data scope. Use ${name}.where(...), ${name}.assertVisible(...) or ${name}.every("<reason>").`,
  };
}

export function findUnscopedUses(
  files: readonly DataScopeSource[],
  prismaSchema: string,
): Finding[] {
  const scopes = findDataScopes(files);
  if (scopes.length === 0) {
    return [];
  }
  const scopeOf = new Map(scopes.map((scope) => [scope.model, scope]));
  const models = readPrismaModels(prismaSchema);
  const runnable = findDefinitions(files, RUNNABLE_FACTORIES).definitions;
  const texts = [
    ...namesThatReach(models, new Set(scopeOf.keys())),
    ...RUNNERS,
    HISTORY_COMPONENT,
  ];
  const findings = unitsWith(files, texts).flatMap((unit) =>
    [...usesByOwner(unit, { scopes, runnable }, models)].flatMap(
      ([owner, { used, scoped }]) =>
        [...used]
          .filter((model) => !scoped.has(model))
          .flatMap((model) => scopeOf.get(model) ?? [])
          .map((scope) => findingOf(keyOf(unit, owner), scope)),
    ),
  );
  return [
    ...new Map(findings.map((finding) => [finding.message, finding])).values(),
  ];
}

function findUnreadableScopes(files: readonly DataScopeSource[]): string[] {
  return findDefinitions(files, SCOPE_FACTORIES).unreadablePaths.map(
    (path) =>
      `${path}: write the model of defineDataScope as a string, for example model: "Request". The test cannot read it otherwise.`,
  );
}

function findWidenedScopes(files: readonly DataScopeSource[]): string[] {
  const scopes = findDataScopes(files);
  if (scopes.length === 0) {
    return [];
  }
  return unitsWith(files, [`.${CONDITION_METHOD}`]).flatMap((unit) => {
    const valueOf = readLocalValues(unit.sourceFile);
    const conditionOf = (node: ts.Node) => {
      const call = scopeCallAt(unit, node, scopes);
      return call?.method === CONDITION_METHOD ? call.name : undefined;
    };
    const problems: string[] = [];
    visitWithOwner(unit, (node, owner) => {
      for (const name of scopesWidenedAt(valueOf, conditionOf, node)) {
        problems.push(
          `${keyOf(unit, owner)} spreads ${name}.where(...) or puts it in an OR. Pass the other conditions as filters.`,
        );
      }
    });
    return problems;
  });
}

export function findDataScopeProblems({
  files,
  prismaSchema,
  exceptions,
  shippedExceptions,
}: {
  files: readonly DataScopeSource[];
  prismaSchema: string;
  exceptions: ReadonlyMap<string, string>;
  shippedExceptions: Readonly<Record<string, string>>;
}): string[] {
  const unscopedUses = findUnscopedUses(files, prismaSchema).filter(
    ({ key }) => !Object.hasOwn(shippedExceptions, key),
  );
  return [
    ...unique([...findUnreadableScopes(files), ...findWidenedScopes(files)]),
    ...applyProjectExceptions(
      `${PROJECT_FILE}: ${PROJECT_SECTION}`,
      unscopedUses,
      exceptions,
    ),
  ];
}
