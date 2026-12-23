import ts from "typescript";
import { parse } from "./module-entry-points";
import type { Finding } from "./project-exceptions";
import {
  isProductionSource,
  lineOf,
  valueImports,
  WHOLE_MODULE,
} from "./source-imports";
import { applyExceptions } from "./tenant-guard-exceptions";
import { memberName } from "./user-writes";

const RAW_METHODS: ReadonlySet<string> = new Set([
  "$queryRaw",
  "$executeRaw",
  "$queryRawUnsafe",
  "$executeRawUnsafe",
  "$queryRawTyped",
]);
const RAW_METHOD_TEXT = /\$(query|execute)Raw/;
const TENANT_SCOPE_MODULE = "src/shared/lib/tenant-scope";
const EXIT = "withoutTenantScope";
const SCOPES = [
  "runInRequestOrganization",
  "runInOrganizationScope",
  "runForOrganization",
];
const DELIBERATE_DIRECTORIES = [
  "src/features/jobs/outbox/",
  `${TENANT_SCOPE_MODULE}/`,
];

type ScopeNames = ReadonlyMap<string, string>;

function scopeNames(file: string, sourceFile: ts.SourceFile): ScopeNames {
  return new Map(
    sourceFile.statements
      .flatMap((statement) => valueImports(file, statement))
      .filter(([, { modulePath }]) =>
        modulePath.startsWith(TENANT_SCOPE_MODULE),
      )
      .map(([local, { name }]) => [local, name]),
  );
}

function importedName(
  callee: ts.Expression,
  names: ScopeNames,
): string | undefined {
  if (ts.isIdentifier(callee)) {
    return names.get(callee.text);
  }
  return (ts.isPropertyAccessExpression(callee) ||
    ts.isElementAccessExpression(callee)) &&
    ts.isIdentifier(callee.expression) &&
    names.get(callee.expression.text) === WHOLE_MODULE
    ? memberName(callee)
    : undefined;
}

function scopeRunning(node: ts.Node, names: ScopeNames): string | undefined {
  const { parent } = node;
  return ts.isCallExpression(parent) && parent.arguments.at(-1) === node
    ? importedName(parent.expression, names)
    : undefined;
}

function isInsideExit(node: ts.Node, names: ScopeNames): boolean {
  if (ts.isSourceFile(node)) {
    return false;
  }
  const scope = scopeRunning(node, names);
  if (scope === EXIT) {
    return ts.isFunctionLike(node);
  }
  if (scope !== undefined && SCOPES.includes(scope)) {
    return false;
  }
  return isInsideExit(node.parent, names);
}

function isRawSql(node: ts.Node): boolean {
  if (!ts.isCallExpression(node) && !ts.isTaggedTemplateExpression(node)) {
    return false;
  }
  const callee = ts.isCallExpression(node) ? node.expression : node.tag;
  return RAW_METHODS.has(memberName(callee) ?? "");
}

function rawSqlOf(file: string, source: string): Finding[] {
  const sourceFile = parse(file, source);
  const names = scopeNames(file, sourceFile);
  const findings: Finding[] = [];
  const visit = (node: ts.Node) => {
    if (isRawSql(node) && !isInsideExit(node, names)) {
      findings.push({
        key: file,
        message: `${file}:${lineOf(node)} runs raw SQL outside withoutTenantScope(reason, …). The guard cannot read SQL: put it in an exit with a reason and filter by organizationId. If it needs no exit, add the file with a reason to rawSql in tenant-guard.project.json.`,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}

function isChecked(file: string): boolean {
  return (
    isProductionSource(file) &&
    !DELIBERATE_DIRECTORIES.some((directory) => file.startsWith(directory))
  );
}

export function findUnscopedRawSql({
  files,
  exceptions,
  shippedExceptions = new Map(),
}: {
  files: ReadonlyMap<string, string>;
  exceptions: ReadonlyMap<string, string>;
  shippedExceptions?: ReadonlyMap<string, string>;
}): string[] {
  const findings = [...files]
    .filter(
      ([file, source]) =>
        isChecked(file) &&
        !shippedExceptions.has(file) &&
        RAW_METHOD_TEXT.test(source),
    )
    .flatMap(([file, source]) => rawSqlOf(file, source));
  return applyExceptions("rawSql", findings, exceptions);
}
