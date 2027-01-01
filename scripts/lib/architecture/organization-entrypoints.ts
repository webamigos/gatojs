import ts from "typescript";
import {
  API_KEY_ROUTE,
  API_KEY_ROUTE_MODULE,
  exportedNames,
  HTTP_METHODS,
  ROUTE_FILE,
} from "./module-entry-points";
import type { Finding } from "./project-exceptions";
import { unique } from "./repo-files";
import { type ImportedValue, isProductionSource } from "./source-imports";
import {
  inlineActionName,
  isActionFile,
  isInlineAction,
  type SourceUnit,
  SourceWalk,
  unitReader,
  type UnitOf,
  type Use,
} from "./source-walk";
import { applyExceptions } from "./tenant-guard-exceptions";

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
const USE_SERVER = "use server";
interface EntryPoint {
  name: string;
  start: (walk: Walk) => void;
}

function isFollowed(path: string): boolean {
  return isProductionSource(path) && path !== AUTH_SETUP;
}

function isScopeRunner({ modulePath, name }: ImportedValue): boolean {
  return (
    (SCOPE_RUNNERS.has(name) && modulePath.startsWith(RUNNER_DIRECTORY)) ||
    (name === API_KEY_ROUTE && modulePath === API_KEY_ROUTE_MODULE)
  );
}

function isRoute(path: string): boolean {
  return path.startsWith(APP_DIRECTORY) && ROUTE_FILE.test(path);
}

class Walk extends SourceWalk {
  private takesContext = false;
  private entersScope = false;

  get isUnscoped(): boolean {
    return this.takesContext && !this.entersScope;
  }

  protected takesImport(
    { modulePath, name }: ImportedValue,
    { called, member }: Use,
  ): boolean {
    if (CONTEXT_SOURCES.has(name)) {
      this.takesContext = true;
      return true;
    }
    if (isScopeRunner({ modulePath, name })) {
      this.entersScope ||= called && member === undefined;
      return true;
    }
    return (
      name === OTHER_ORGANIZATION_RUNNER &&
      modulePath.startsWith(RUNNER_DIRECTORY)
    );
  }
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
  const unitOf = unitReader(files, isFollowed);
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
