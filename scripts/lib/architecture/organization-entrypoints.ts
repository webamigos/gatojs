import ts from "typescript";
import {
  API_KEY_ROUTE,
  API_KEY_ROUTE_MODULE,
  boundNames,
  exportedNames,
  hasModifier,
  HTTP_METHODS,
  isFunctionValue,
  isUseServerDirective,
  parse,
  ROUTE_FILE,
} from "./module-entry-points";
import type { Finding } from "./project-exceptions";
import { unique } from "./repo-files";
import {
  DEFAULT_EXPORT,
  type ImportedValue,
  isDynamicImport,
  isProductionSource,
  lineOf,
  moduleOf,
  namesTakenFrom,
  nameTakenAs,
  valueImports,
  valueSpecifiers,
  WHOLE_MODULE,
} from "./source-imports";
import { applyExceptions } from "./tenant-guard-exceptions";
import { memberName } from "./user-writes";

const CONTEXT_SOURCES: ReadonlySet<string> = new Set([
  "getOrgContext",
  "resolveOrgContext",
  "requireModuleAccess",
  "checkModuleAccess",
  "requirePermission",
  "checkPermission",
  "authenticateApiKey",
  "checkApiKey",
]);
const SCOPE_RUNNERS: ReadonlySet<string> = new Set([
  "runCommand",
  "runInRequestOrganization",
]);
// WHY: it scopes only its callback, often to another organization than the one of the caller, so
// the rest of the entry point still needs a scope of its own.
const OTHER_ORGANIZATION_RUNNER = "runForOrganization";
const APP_DIRECTORY = "src/app/";
// WHY: a hook of the better-auth setup opens a scope of its own, so reading the setup would let
// every entry point that reads a session pass without a wrapper.
const AUTH_SETUP = "src/shared/lib/auth/index.ts";
const RUNNER_DIRECTORY = "src/shared/lib/";
const MODULE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const USE_SERVER = "use server";
const NOT_FOLLOWED = null;

type LocalValue = ts.Node | typeof NOT_FOLLOWED | undefined;

interface SourceUnit {
  path: string;
  sourceFile: ts.SourceFile;
  imports: ReadonlyMap<string, ImportedValue>;
  exportLists: ReadonlyMap<string, ImportedValue>;
  reexportedModules: readonly string[];
}

type Target = LocalValue | ImportedValue;

type UnitOf = (path: string) => SourceUnit | undefined;

interface Use {
  called: boolean;
  member?: string;
}

interface EntryPoint {
  name: string;
  start: (walk: Walk) => void;
}

function readUnit(path: string, source: string): SourceUnit {
  const sourceFile = parse(path, source);
  const exportLists = new Map<string, ImportedValue>();
  const reexportedModules: string[] = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) {
      continue;
    }
    const { exportClause, moduleSpecifier } = statement;
    const modulePath =
      moduleSpecifier === undefined ? path : moduleOf(path, moduleSpecifier);
    if (exportClause === undefined) {
      reexportedModules.push(modulePath);
    } else if (ts.isNamedExports(exportClause)) {
      for (const { local, source: name } of valueSpecifiers(
        exportClause.elements,
      )) {
        exportLists.set(local, { modulePath, name });
      }
    } else {
      exportLists.set(exportClause.name.text, {
        modulePath,
        name: WHOLE_MODULE,
      });
    }
  }
  return {
    path,
    sourceFile,
    imports: new Map(
      sourceFile.statements.flatMap((statement) =>
        valueImports(path, statement),
      ),
    ),
    exportLists,
    reexportedModules,
  };
}

function isFollowed(path: string): boolean {
  return isProductionSource(path) && path !== AUTH_SETUP;
}

function unitReader(files: ReadonlyMap<string, string>): UnitOf {
  const units = new Map<string, SourceUnit>();
  return (path) => {
    const source = files.get(path);
    if (source !== undefined && isFollowed(path) && !units.has(path)) {
      units.set(path, readUnit(path, source));
    }
    return units.get(path);
  };
}

function isInlineAction(node: ts.Node): boolean {
  const { body } = node as ts.FunctionLikeDeclaration;
  return (
    body !== undefined &&
    ts.isBlock(body) &&
    isUseServerDirective(body.statements[0])
  );
}

function isDefaultExport(statement: ts.Statement): boolean {
  return (
    ts.isExportAssignment(statement) ||
    (ts.isFunctionDeclaration(statement) &&
      hasModifier(statement, ts.SyntaxKind.DefaultKeyword))
  );
}

function importCallIn(
  node: ts.Node | null | undefined,
): ts.CallExpression | undefined {
  return node && ts.isAwaitExpression(node) && isDynamicImport(node.expression)
    ? node.expression
    : undefined;
}

// WHY: only a function is followed from a nested variable. Another value, such as the context of
// the page around an inline action, was made before the action was called.
function declaredValue(
  scope: ts.SourceFile | ts.Block,
  name: string,
): LocalValue {
  for (const statement of scope.statements) {
    if (ts.isFunctionDeclaration(statement) && !statement.body) {
      continue;
    }
    if (
      (ts.isFunctionDeclaration(statement) && statement.name?.text === name) ||
      (name === DEFAULT_EXPORT && isDefaultExport(statement))
    ) {
      return statement;
    }
    const declaration = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.find((candidate) =>
          boundNames(candidate.name).includes(name),
        )
      : undefined;
    if (declaration !== undefined) {
      const { initializer } = declaration;
      const hasFollowedValue =
        ts.isSourceFile(scope) ||
        isFunctionValue(initializer) ||
        importCallIn(initializer) !== undefined;
      return hasFollowedValue && initializer ? initializer : NOT_FOLLOWED;
    }
  }
  return undefined;
}

function hasParameter(node: ts.Node, name: string): boolean {
  return (
    ts.isFunctionLike(node) &&
    node.parameters.some((parameter) =>
      boundNames(parameter.name).includes(name),
    )
  );
}

function localValue(from: ts.Node, name: string): LocalValue {
  if (ts.isSourceFile(from)) {
    return declaredValue(from, name);
  }
  if (hasParameter(from, name)) {
    return NOT_FOLLOWED;
  }
  const declared = ts.isBlock(from) ? declaredValue(from, name) : undefined;
  return declared === undefined ? localValue(from.parent, name) : declared;
}

function targetOf(unit: SourceUnit, from: ts.Node, name: string): Target {
  const local = localValue(from, name);
  if (local === undefined) {
    return unit.imports.get(name);
  }
  const call = importCallIn(local);
  if (local === NOT_FOLLOWED || call === undefined) {
    return local;
  }
  const { name: binding } = local.parent as ts.VariableDeclaration;
  const taken = nameTakenAs(binding, name);
  return taken === undefined
    ? NOT_FOLLOWED
    : { modulePath: moduleOf(unit.path, call.arguments[0]), name: taken };
}

function isImported(target: Target): target is ImportedValue {
  return !!target && "modulePath" in target;
}

function isReference(node: ts.Node): node is ts.Identifier {
  if (!ts.isIdentifier(node)) {
    return false;
  }
  const { parent } = node;
  if (ts.isShorthandPropertyAssignment(parent)) {
    return true;
  }
  return (
    (parent as ts.NamedDeclaration).name !== node &&
    !(ts.isBindingElement(parent) && parent.propertyName === node)
  );
}

function readUse(node: ts.Identifier): Use {
  const { parent } = node;
  const member =
    (ts.isPropertyAccessExpression(parent) ||
      ts.isElementAccessExpression(parent)) &&
    parent.expression === node
      ? memberName(parent)
      : undefined;
  return { called: isCallee(member === undefined ? node : parent), member };
}

function isCallee(node: ts.Node): boolean {
  return ts.isCallExpression(node.parent) && node.parent.expression === node;
}

function isScopeRunner({ modulePath, name }: ImportedValue): boolean {
  return (
    (SCOPE_RUNNERS.has(name) && modulePath.startsWith(RUNNER_DIRECTORY)) ||
    (name === API_KEY_ROUTE && modulePath === API_KEY_ROUTE_MODULE)
  );
}

class Walk {
  private takesContext = false;
  private entersScope = false;
  private readonly visited = new Set<ts.Node | string>();

  constructor(private readonly unitOf: UnitOf) {}

  get isUnscoped(): boolean {
    return this.takesContext && !this.entersScope;
  }

  visitFunction(unit: SourceUnit, node: ts.Node): void {
    if (this.isFirstVisit(node)) {
      this.visitNode(unit, node);
    }
  }

  visitExport(unit: SourceUnit, name: string, use: Use): void {
    const key = `${unit.path}#${name}#${use.called}#${use.member}`;
    if (!this.isFirstVisit(key)) {
      return;
    }
    const listed = unit.exportLists.get(name);
    if (listed !== undefined && listed.modulePath !== unit.path) {
      this.visitImport(listed, use);
      return;
    }
    const target = targetOf(unit, unit.sourceFile, listed?.name ?? name);
    this.visitTarget(unit, target, use);
    for (const modulePath of unit.reexportedModules) {
      this.visitImport({ modulePath, name }, use);
    }
  }

  private isFirstVisit(key: ts.Node | string): boolean {
    const isFirst = !this.visited.has(key);
    this.visited.add(key);
    return isFirst;
  }

  private visitNode(unit: SourceUnit, node: ts.Node): void {
    if (isReference(node)) {
      this.visitTarget(
        unit,
        targetOf(unit, node.parent, node.text),
        readUse(node),
      );
    } else if (isDynamicImport(node)) {
      const modulePath = moduleOf(unit.path, node.arguments[0]);
      for (const name of namesTakenFrom(node)) {
        this.visitImport({ modulePath, name }, { called: false });
      }
    }
    ts.forEachChild(node, (child) => {
      if (!ts.isTypeNode(child) && !isInlineAction(child)) {
        this.visitNode(unit, child);
      }
    });
  }

  private visitTarget(unit: SourceUnit, target: Target, use: Use): void {
    if (isImported(target)) {
      this.visitImport(target, use);
    } else if (target) {
      this.visitFunction(unit, target);
    }
  }

  private visitImport({ modulePath, name }: ImportedValue, use: Use): void {
    const { called, member } = use;
    if (name === WHOLE_MODULE && member !== undefined) {
      this.visitImport({ modulePath, name: member }, { called });
      return;
    }
    if (CONTEXT_SOURCES.has(name)) {
      this.takesContext = true;
      return;
    }
    if (
      name === OTHER_ORGANIZATION_RUNNER &&
      modulePath.startsWith(RUNNER_DIRECTORY)
    ) {
      return;
    }
    if (isScopeRunner({ modulePath, name })) {
      this.entersScope ||= called && member === undefined;
      return;
    }
    const unit = MODULE_SUFFIXES.map((suffix) =>
      this.unitOf(`${modulePath}${suffix}`),
    ).find((candidate) => candidate !== undefined);
    if (unit !== undefined) {
      this.visitExport(unit, name, use);
    }
  }
}

function isActionFile({ sourceFile }: SourceUnit): boolean {
  return isUseServerDirective(sourceFile.statements[0]);
}

function isRoute(path: string): boolean {
  return path.startsWith(APP_DIRECTORY) && ROUTE_FILE.test(path);
}

function exportedEntryPoints(unit: SourceUnit): EntryPoint[] {
  const isAction = isActionFile(unit);
  if (!isAction && !isRoute(unit.path)) {
    return [];
  }
  const names = unit.sourceFile.statements
    .flatMap((statement) => exportedNames(statement, new Map()))
    .map(({ name }) => name);
  return unique(names)
    .filter((name) => isAction || HTTP_METHODS.includes(name))
    .map((name) => ({
      name,
      start: (walk) => walk.visitExport(unit, name, { called: true }),
    }));
}

function inlineActionName(node: ts.Node): string {
  const named = ts.isVariableDeclaration(node.parent) ? node.parent : node;
  const { name } = named as ts.NamedDeclaration;
  return name !== undefined && ts.isIdentifier(name)
    ? name.text
    : String(lineOf(node));
}

function inlineEntryPoints(unit: SourceUnit): EntryPoint[] {
  const actions: EntryPoint[] = [];
  const visit = (node: ts.Node) => {
    if (isInlineAction(node)) {
      actions.push({
        name: inlineActionName(node),
        start: (walk) => walk.visitFunction(unit, node),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(unit.sourceFile);
  return actions;
}

function unscopedIn(unit: SourceUnit, unitOf: UnitOf): Finding[] {
  return [...exportedEntryPoints(unit), ...inlineEntryPoints(unit)]
    .filter(({ start }) => {
      const walk = new Walk(unitOf);
      start(walk);
      return walk.isUnscoped;
    })
    .map(({ name }) => ({
      key: `${unit.path}#${name}`,
      message: `${unit.path}#${name} takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command. If it needs no scope, add it with a reason to entrypoints in tenant-guard.project.json.`,
    }));
}

export function findUnscopedEntrypoints({
  files,
  exceptions,
}: {
  files: ReadonlyMap<string, string>;
  exceptions: ReadonlyMap<string, string>;
}): string[] {
  const unitOf = unitReader(files);
  const findings = [...files]
    .filter(
      ([path, source]) =>
        isFollowed(path) && (isRoute(path) || source.includes(USE_SERVER)),
    )
    .flatMap(([path]) => {
      const unit = unitOf(path);
      return unit === undefined ? [] : unscopedIn(unit, unitOf);
    });
  return applyExceptions("entrypoints", findings, exceptions);
}
