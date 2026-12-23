import ts from "typescript";
import {
  boundNames,
  exportedNames,
  hasModifier,
  HTTP_METHODS,
  isFunctionValue,
  isUseServerDirective,
  parse,
  ROUTE_FILE,
} from "./module-entry-points";
import {
  DEFAULT_EXPORT,
  type ImportedValue,
  isDynamicImport,
  isProductionSource,
  lineOf,
  moduleOf,
  namesTakenFrom,
  valueImports,
  valueSpecifiers,
  WHOLE_MODULE,
} from "./source-imports";
import { applyExceptions, type Finding } from "./tenant-guard-exceptions";

const CONTEXT_SOURCES: ReadonlySet<string> = new Set([
  "getOrgContext",
  "resolveOrgContext",
  "requireModuleAccess",
  "checkModuleAccess",
  "requirePermission",
  "checkPermission",
  "authenticateApiKey",
]);
const SCOPE_RUNNERS: ReadonlySet<string> = new Set([
  "runCommand",
  "runInRequestOrganization",
]);
const APP_DIRECTORY = "src/app/";
const FEATURES_DIRECTORY = "src/features/";
const FOLLOWED_DIRECTORIES = [FEATURES_DIRECTORY, "src/app/api/"];
const INLINE_ACTION_DIRECTORIES = [FEATURES_DIRECTORY, APP_DIRECTORY];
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

type UnitOf = (path: string) => SourceUnit | undefined;

interface EntryPoint {
  name: string;
  start: (walk: Walk) => void;
}

function isUnder(directories: readonly string[], path: string): boolean {
  return directories.some((directory) => path.startsWith(directory));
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

function unitReader(files: ReadonlyMap<string, string>): UnitOf {
  const units = new Map<string, SourceUnit>();
  return (path) => {
    const source = files.get(path);
    if (source !== undefined && !units.has(path)) {
      units.set(path, readUnit(path, source));
    }
    return units.get(path);
  };
}

function isInlineAction(node: ts.Node): boolean {
  return (
    (ts.isFunctionDeclaration(node) || isFunctionValue(node)) &&
    node.body !== undefined &&
    ts.isBlock(node.body) &&
    isUseServerDirective(node.body.statements[0])
  );
}

function isDefaultExport(statement: ts.Statement): boolean {
  return (
    ts.isExportAssignment(statement) ||
    (ts.isFunctionDeclaration(statement) &&
      hasModifier(statement, ts.SyntaxKind.DefaultKeyword))
  );
}

// WHY: only a function is followed from a nested variable. Another value, such as the context of
// the page around an inline action, was made before the action was called.
function declaredValue(
  scope: ts.SourceFile | ts.Block,
  name: string,
): LocalValue {
  for (const statement of scope.statements) {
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
      const isFollowed = ts.isSourceFile(scope) || isFunctionValue(initializer);
      return isFollowed && initializer ? initializer : NOT_FOLLOWED;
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

function isCallee(node: ts.Node): boolean {
  return ts.isCallExpression(node.parent) && node.parent.expression === node;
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

  visitExport(unit: SourceUnit, name: string, called: boolean): void {
    if (!this.isFirstVisit(`${unit.path}#${name}#${called}`)) {
      return;
    }
    const listed = unit.exportLists.get(name);
    if (listed !== undefined && listed.modulePath !== unit.path) {
      this.visitImport(listed, called);
      return;
    }
    this.visitName(unit, unit.sourceFile, listed?.name ?? name, called);
    for (const modulePath of unit.reexportedModules) {
      this.visitImport({ modulePath, name }, called);
    }
  }

  private isFirstVisit(key: ts.Node | string): boolean {
    const isFirst = !this.visited.has(key);
    this.visited.add(key);
    return isFirst;
  }

  private visitNode(unit: SourceUnit, node: ts.Node): void {
    if (isReference(node)) {
      this.visitReference(unit, node);
    } else if (isDynamicImport(node)) {
      const modulePath = moduleOf(unit.path, node.arguments[0]);
      for (const name of namesTakenFrom(node)) {
        this.visitImport({ modulePath, name }, false);
      }
    }
    ts.forEachChild(node, (child) => {
      if (!ts.isTypeNode(child) && !isInlineAction(child)) {
        this.visitNode(unit, child);
      }
    });
  }

  private visitReference(unit: SourceUnit, node: ts.Identifier): void {
    const { parent } = node;
    const imported = unit.imports.get(node.text);
    if (
      imported?.name === WHOLE_MODULE &&
      ts.isPropertyAccessExpression(parent)
    ) {
      const { modulePath } = imported;
      this.visitImport(
        { modulePath, name: parent.name.text },
        isCallee(parent),
      );
      return;
    }
    this.visitName(unit, parent, node.text, isCallee(node));
  }

  private visitName(
    unit: SourceUnit,
    from: ts.Node,
    name: string,
    called: boolean,
  ): void {
    const local = localValue(from, name);
    const imported = unit.imports.get(name);
    if (local) {
      this.visitFunction(unit, local);
    } else if (local === undefined && imported !== undefined) {
      this.visitImport(imported, called);
    }
  }

  private visitImport(
    { modulePath, name }: ImportedValue,
    called: boolean,
  ): void {
    this.takesContext ||= CONTEXT_SOURCES.has(name);
    const unit = this.followedUnit(modulePath);
    if (unit !== undefined) {
      this.visitExport(unit, name, called);
      return;
    }
    this.entersScope ||= called && SCOPE_RUNNERS.has(name);
  }

  private followedUnit(modulePath: string): SourceUnit | undefined {
    if (!isUnder(FOLLOWED_DIRECTORIES, modulePath)) {
      return undefined;
    }
    return MODULE_SUFFIXES.map((suffix) =>
      this.unitOf(`${modulePath}${suffix}`),
    ).find((unit) => unit !== undefined);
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
  return unit.sourceFile.statements
    .flatMap((statement) => exportedNames(statement, new Map()))
    .filter(({ name }) => isAction || HTTP_METHODS.includes(name))
    .map(({ name }) => ({
      name,
      start: (walk) => walk.visitExport(unit, name, true),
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
  if (!isUnder(INLINE_ACTION_DIRECTORIES, unit.path)) {
    return [];
  }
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
      message: `${unit.path}#${name} takes an organization context but runs outside its scope. Wrap the work in runInRequestOrganization(context, fn), or use a command.`,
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
        isProductionSource(path) &&
        (isRoute(path) || source.includes(USE_SERVER)),
    )
    .flatMap(([path]) => {
      const unit = unitOf(path);
      return unit === undefined ? [] : unscopedIn(unit, unitOf);
    });
  return applyExceptions("entrypoints", findings, exceptions);
}
