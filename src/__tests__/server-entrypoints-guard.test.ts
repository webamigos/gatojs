// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");

const SESSION_GUARDS = new Set([
  "getOrgContext",
  "requireModuleAccess",
  "requirePermission",
  "checkPermission",
  "getAdminUserOrNull",
  "requireUser",
  "getCurrentUser",
  "getImpersonatedByUserId",
  "getSession",
  "readAuthoritativeSession",
  "getSelfContext",
]);

const UNGUARDED_ALLOWED = new Map([
  [
    "src/features/inquiries/services/commands/submit-inquiry-command.ts#submitInquiryCommand",
    "a visitor without an account; withInquiryForm checks the address of the form, and public-pages-use-share-link.test.ts checks that all work is inside it",
  ],
  [
    "src/features/quotes/services/commands/answer-quote.ts#answerQuote",
    "a customer without an account; withShareLink checks the link, and public-pages-use-share-link.test.ts checks that all work is inside it",
  ],
  [
    "src/features/share-links/services/commands/record-opening.ts#recordOpening",
    "a visitor without an account; withShareLink checks the link, and public-pages-use-share-link.test.ts checks that all work is inside it",
  ],
  [
    "src/features/organizations/services/queries/default-organization-query.ts#getDefaultActiveOrganizationId",
    "called by the session.create.before hook with the userId of the session being created",
  ],
  [
    "src/features/organizations/services/queries/get-joined-invitation-query.ts#hasJoinedByInvitation",
    "called only by the accept-invitation page with the id and the email of the user of its session",
  ],
  [
    "src/features/organizations/services/queries/member-list-where.ts#memberListWhere",
    "pure function with no I/O; the caller passes the organizationId of its own context",
  ],
  [
    "src/features/jobs/services/queries/failed-reason.ts#truncateFailedReason",
    "pure function with no I/O, called only from getJobsOverviewQuery after requireModuleAccess",
  ],
  [
    "src/features/jobs/services/queries/worker-presence.ts#summarizeWorkers",
    "pure function with no I/O, called only from getJobsOverviewQuery after requireModuleAccess",
  ],
  [
    "src/features/jobs/services/queries/worker-presence.ts#readWorkerHeartbeats",
    "Redis read called only from getJobsOverviewQuery after requireModuleAccess",
  ],
  [
    "src/features/jobs/services/queries/outbox-stats.ts#readOutboxStats",
    "platform-wide outbox read called only from getJobsOverviewQuery after requireModuleAccess",
  ],
  [
    "src/features/users/services/queries/user-list-where.ts#userListWhere",
    "pure function with no I/O, called only from listUserAccountsQuery after the admin check",
  ],
]);

type FunctionLike =
  ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

interface LocalFunction {
  node: FunctionLike;
  exported: boolean;
}

interface SourceScope {
  functions: Map<string, LocalFunction>;
  importedNames: Map<string, string>;
  prismaBindings: Set<string>;
  selfCommands: Set<string>;
}

const PRISMA_MODULE = "@/shared/lib/prisma";

function isExported(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    )
  );
}

function collectFunctions(file: ts.SourceFile): Map<string, LocalFunction> {
  const functions = new Map<string, LocalFunction>();
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      functions.set(statement.name.text, {
        node: statement,
        exported: isExported(statement),
      });
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer;
        if (
          ts.isIdentifier(declaration.name) &&
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
        ) {
          functions.set(declaration.name.text, {
            node: init,
            exported: isExported(statement),
          });
        }
      }
    }
  }
  for (const statement of file.statements) {
    if (
      ts.isExportDeclaration(statement) &&
      !statement.moduleSpecifier &&
      statement.exportClause &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const specifier of statement.exportClause.elements) {
        const localName = (specifier.propertyName ?? specifier.name).text;
        const local = functions.get(localName);
        if (local) {
          local.exported = true;
        }
      }
    }
  }
  return functions;
}

function importedLocalNames(declaration: ts.ImportDeclaration): string[] {
  const clause = declaration.importClause;
  if (!clause) {
    return [];
  }
  const bindings = clause.namedBindings;
  const named =
    bindings && ts.isNamedImports(bindings)
      ? bindings.elements.map((specifier) => specifier.name.text)
      : [];
  const namespace =
    bindings && ts.isNamespaceImport(bindings) ? [bindings.name.text] : [];
  const defaultName = clause.name ? [clause.name.text] : [];
  return [...defaultName, ...namespace, ...named];
}

function isModuleImport(
  declaration: ts.ImportDeclaration,
  moduleName: string,
): boolean {
  return (
    ts.isStringLiteral(declaration.moduleSpecifier) &&
    declaration.moduleSpecifier.text === moduleName
  );
}

const COMMAND_DEFINER = "defineCommand";

const COMMAND_DEFINER_MODULE = "@/shared/lib/commands/define-command";

const SELF_ACCESS = "self";

function declaredNameCounts(file: ts.SourceFile): Map<string, number> {
  const counts = new Map<string, number>();
  const visit = (node: ts.Node) => {
    const name = (node as ts.Node & { name?: ts.Node }).name;
    const declares =
      ts.isVariableDeclaration(node) ||
      ts.isParameter(node) ||
      ts.isBindingElement(node) ||
      ts.isFunctionLike(node) ||
      ts.isClassLike(node) ||
      ts.isImportClause(node) ||
      ts.isImportSpecifier(node) ||
      ts.isNamespaceImport(node);
    if (declares && name && ts.isIdentifier(name)) {
      counts.set(name.text, (counts.get(name.text) ?? 0) + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return counts;
}

function commandDefinerNames(file: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of file.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !isModuleImport(statement, COMMAND_DEFINER_MODULE)
    ) {
      continue;
    }
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const specifier of bindings.elements) {
        if (
          (specifier.propertyName ?? specifier.name).text === COMMAND_DEFINER
        ) {
          names.add(specifier.name.text);
        }
      }
    }
  }
  return names;
}

function isProvenSelfDefinition(definition: ts.Expression | undefined) {
  if (!definition || !ts.isObjectLiteralExpression(definition)) {
    return false;
  }
  const isOpaque = definition.properties.some(
    (property) =>
      ts.isSpreadAssignment(property) ||
      ts.isComputedPropertyName(property.name),
  );
  const access = definition.properties.filter(
    (property) =>
      property.name !== undefined &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === "access",
  );
  const [only] = access;
  return (
    !isOpaque &&
    access.length === 1 &&
    only !== undefined &&
    ts.isPropertyAssignment(only) &&
    ts.isStringLiteral(only.initializer) &&
    only.initializer.text === SELF_ACCESS
  );
}

function provenSelfCommands(file: ts.SourceFile): Set<string> {
  const definers = commandDefinerNames(file);
  const declared = declaredNameCounts(file);
  const proven = new Set<string>();
  for (const statement of file.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !(statement.declarationList.flags & ts.NodeFlags.Const)
    ) {
      continue;
    }
    for (const { name, initializer } of statement.declarationList
      .declarations) {
      if (
        ts.isIdentifier(name) &&
        declared.get(name.text) === 1 &&
        initializer &&
        ts.isCallExpression(initializer) &&
        ts.isIdentifier(initializer.expression) &&
        definers.has(initializer.expression.text) &&
        declared.get(initializer.expression.text) === 1 &&
        isProvenSelfDefinition(initializer.arguments[0])
      ) {
        proven.add(name.text);
      }
    }
  }
  return proven;
}

function scopeOf(file: ts.SourceFile): SourceScope {
  const scope: SourceScope = {
    functions: collectFunctions(file),
    importedNames: new Map(),
    prismaBindings: new Set(["prisma"]),
    selfCommands: provenSelfCommands(file),
  };
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement)) {
      const bindings = statement.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const specifier of bindings.elements) {
          scope.importedNames.set(
            specifier.name.text,
            (specifier.propertyName ?? specifier.name).text,
          );
        }
      }
      if (isModuleImport(statement, PRISMA_MODULE)) {
        for (const localName of importedLocalNames(statement)) {
          scope.prismaBindings.add(localName);
        }
      }
    }
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer;
        if (
          ts.isIdentifier(declaration.name) &&
          init &&
          ts.isIdentifier(init)
        ) {
          scope.importedNames.set(
            declaration.name.text,
            originalName(init.text, scope),
          );
          if (scope.prismaBindings.has(init.text)) {
            scope.prismaBindings.add(declaration.name.text);
          }
        }
      }
    }
  }
  return scope;
}

function originalName(name: string, scope: SourceScope): string {
  return scope.importedNames.get(name) ?? name;
}

function isPrismaReference(node: ts.Node, scope: SourceScope): boolean {
  return (
    ts.isIdentifier(node) &&
    (scope.prismaBindings.has(node.text) ||
      originalName(node.text, scope) === "prisma")
  );
}

function calleeName(
  call: ts.CallExpression,
  scope: SourceScope,
): string | null {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) {
    return originalName(callee.text, scope);
  }
  if (ts.isPropertyAccessExpression(callee)) {
    return callee.name.text;
  }
  return null;
}

function localCalleeName(call: ts.CallExpression): string | null {
  return ts.isIdentifier(call.expression) ? call.expression.text : null;
}

const COMMAND_RUNNER = "runCommand";

function isReturnedDirectly(
  call: ts.CallExpression,
  fn: FunctionLike,
): boolean {
  const value = ts.isAwaitExpression(call.parent) ? call.parent : call;
  const holder = value.parent;
  return (
    (ts.isReturnStatement(holder) &&
      holder.expression === value &&
      holder.parent === fn.body) ||
    fn.body === value
  );
}

function isCommandRun(call: ts.CallExpression, scope: SourceScope): boolean {
  const localName = localCalleeName(call);
  return (
    localName !== null && originalName(localName, scope) === COMMAND_RUNNER
  );
}

function isSelfCommandRun(
  call: ts.CallExpression,
  scope: SourceScope,
): boolean {
  const [command] = call.arguments;
  return (
    isCommandRun(call, scope) &&
    command !== undefined &&
    ts.isIdentifier(command) &&
    scope.selfCommands.has(command.text)
  );
}

function isReturnedCommandRun(
  call: ts.CallExpression,
  fn: FunctionLike,
  scope: SourceScope,
): boolean {
  return isCommandRun(call, scope) && isReturnedDirectly(call, fn);
}

interface Access {
  kind: "guard" | "prisma";
  position: number;
}

function accessesOf(
  node: FunctionLike,
  scope: SourceScope,
  visiting: Set<string> = new Set(),
): Access[] {
  const found: Access[] = [];
  const visit = (child: ts.Node) => {
    if (isPrismaReference(child, scope)) {
      found.push({ kind: "prisma", position: child.getStart() });
    }
    if (ts.isCallExpression(child)) {
      const name = calleeName(child, scope);
      if (name && SESSION_GUARDS.has(name)) {
        found.push({ kind: "guard", position: child.getStart() });
      }
      if (isReturnedCommandRun(child, node, scope)) {
        found.push({ kind: "guard", position: child.getEnd() });
      }
      const localName = localCalleeName(child);
      const local = localName ? scope.functions.get(localName) : undefined;
      if (localName && local && !visiting.has(localName)) {
        const inner = accessesOf(
          local.node,
          scope,
          new Set([...visiting, localName]),
        );
        const first = inner.sort((a, b) => a.position - b.position)[0];
        if (first) {
          found.push({ kind: first.kind, position: child.getStart() });
        }
      }
    }
    ts.forEachChild(child, visit);
  };
  ts.forEachChild(node, visit);
  return found.sort((a, b) => a.position - b.position);
}

function hasUseServerDirective(file: ts.SourceFile): boolean {
  const [first] = file.statements;
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === "use server"
  );
}

function findUnguardedEntrypoints(
  path: string,
  source: string,
  isEntrypointFile: (file: ts.SourceFile) => boolean,
): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  if (!isEntrypointFile(file)) {
    return [];
  }
  const scope = scopeOf(file);
  const violations: string[] = [];
  for (const [name, fn] of scope.functions) {
    if (!fn.exported || UNGUARDED_ALLOWED.has(`${path}#${name}`)) {
      continue;
    }
    const [first] = accessesOf(fn.node, scope);
    if (first?.kind !== "guard") {
      violations.push(`${path}#${name}`);
    }
  }
  return violations;
}

type ServiceModeEvent = "orgContext" | "confirmation" | "prisma";

const SERVICE_MODE_CONFIRMATION = "assertServiceModeConfirmed";

const ORG_CONTEXT_SOURCES = new Set([
  "getOrgContext",
  "requireModuleAccess",
  "requirePermission",
  "checkPermission",
]);

function isAssignmentOperator(kind: ts.SyntaxKind): boolean {
  return (
    kind >= ts.SyntaxKind.FirstAssignment &&
    kind <= ts.SyntaxKind.LastAssignment
  );
}

function reassignedNames(fn: FunctionLike): Set<string> {
  const names = new Set<string>();
  const visit = (child: ts.Node) => {
    if (
      ts.isBinaryExpression(child) &&
      isAssignmentOperator(child.operatorToken.kind) &&
      ts.isIdentifier(child.left)
    ) {
      names.add(child.left.text);
    }
    ts.forEachChild(child, visit);
  };
  if (fn.body) {
    visit(fn.body);
  }
  return names;
}

function parameterNames(fn: FunctionLike): string[] {
  const reassigned = reassignedNames(fn);
  return fn.parameters.map((parameter) =>
    ts.isIdentifier(parameter.name) &&
    !parameter.initializer &&
    !reassigned.has(parameter.name.text)
      ? parameter.name.text
      : "",
  );
}

function isTrustedConfirmation(
  argument: ts.Expression | undefined,
  trusted: Set<string>,
): boolean {
  return (
    argument !== undefined &&
    ts.isIdentifier(argument) &&
    trusted.has(argument.text)
  );
}

function serviceModeEventsOf(
  fn: FunctionLike,
  scope: SourceScope,
  trusted: Set<string>,
  visiting: Set<string> = new Set(),
): ServiceModeEvent[] {
  const events: ServiceModeEvent[] = [];
  const visit = (child: ts.Node) => {
    if (isPrismaReference(child, scope)) {
      events.push("prisma");
    }
    ts.forEachChild(child, visit);
    if (!ts.isCallExpression(child)) {
      return;
    }
    const name = calleeName(child, scope);
    if (name && ORG_CONTEXT_SOURCES.has(name)) {
      events.push("orgContext");
    }
    if (
      name === SERVICE_MODE_CONFIRMATION &&
      isTrustedConfirmation(child.arguments[1], trusted)
    ) {
      events.push("confirmation");
    }
    const isOrganizationRun =
      isCommandRun(child, scope) && !isSelfCommandRun(child, scope);
    if (isOrganizationRun) {
      events.push("orgContext");
    }
    if (
      isOrganizationRun &&
      isReturnedCommandRun(child, fn, scope) &&
      isTrustedConfirmation(child.arguments[2], trusted)
    ) {
      events.push("confirmation");
    }
    const localName = localCalleeName(child);
    const local = localName ? scope.functions.get(localName) : undefined;
    if (localName && local && !visiting.has(localName)) {
      const helperTrusted = new Set(
        parameterNames(local.node).filter(
          (parameter, index) =>
            parameter !== "" &&
            isTrustedConfirmation(child.arguments[index], trusted),
        ),
      );
      events.push(
        ...serviceModeEventsOf(
          local.node,
          scope,
          helperTrusted,
          new Set([...visiting, localName]),
        ),
      );
    }
  };
  ts.forEachChild(fn, visit);
  return events;
}

function confirmsServiceModeBeforePrisma(events: ServiceModeEvent[]): boolean {
  const confirmation = events.indexOf("confirmation");
  if (confirmation === -1) {
    return false;
  }
  const prisma = events.indexOf("prisma");
  return prisma === -1 || confirmation < prisma;
}

function findUnconfirmedServiceModeEntrypoints(
  path: string,
  source: string,
  isEntrypointFile: (file: ts.SourceFile) => boolean,
): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  if (!isEntrypointFile(file)) {
    return [];
  }
  const scope = scopeOf(file);
  const violations: string[] = [];
  for (const [name, fn] of scope.functions) {
    if (!fn.exported) {
      continue;
    }
    const events = serviceModeEventsOf(
      fn.node,
      scope,
      new Set(parameterNames(fn.node).filter((parameter) => parameter !== "")),
    );
    if (
      events.includes("orgContext") &&
      !confirmsServiceModeBeforePrisma(events)
    ) {
      violations.push(`${path}#${name}`);
    }
  }
  return violations;
}

function topLevelDeclarations(file: ts.SourceFile): Map<string, ts.Node> {
  const declarations = new Map<string, ts.Node>();
  for (const statement of file.statements) {
    if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement)) &&
      statement.name
    ) {
      declarations.set(statement.name.text, statement);
    }
    if (ts.isVariableStatement(statement)) {
      for (const { name, initializer } of statement.declarationList
        .declarations) {
        if (ts.isIdentifier(name) && initializer) {
          declarations.set(name.text, initializer);
        }
      }
    }
  }
  return declarations;
}

function withoutAssertions(node: ts.Node | undefined): ts.Node | undefined {
  return node &&
    (ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isParenthesizedExpression(node))
    ? withoutAssertions(node.expression)
    : node;
}

function literalProperty(
  definition: ts.ObjectLiteralExpression,
  key: string,
): string | undefined {
  for (const property of definition.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      !ts.isComputedPropertyName(property.name) &&
      property.name.getText().replace(/["']/g, "") === key
    ) {
      const value = withoutAssertions(property.initializer);
      return value && ts.isStringLiteralLike(value) ? value.text : undefined;
    }
  }
  return undefined;
}

function isNameOfMember(node: ts.Identifier): boolean {
  const { parent } = node;
  return (
    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
    (ts.isPropertyAssignment(parent) && parent.name === node) ||
    (ts.isMethodDeclaration(parent) && parent.name === node)
  );
}

function reachesOrganizationContext(
  root: ts.Node,
  scope: SourceScope,
  declarations: Map<string, ts.Node>,
): boolean {
  const visited = new Set<ts.Node>();
  const reaches = (node: ts.Node): boolean => {
    if (ts.isTypeNode(node)) {
      return false;
    }
    if (ts.isIdentifier(node)) {
      if (ORG_CONTEXT_SOURCES.has(originalName(node.text, scope))) {
        return true;
      }
      const local = isNameOfMember(node)
        ? undefined
        : declarations.get(node.text);
      if (local && !visited.has(local)) {
        visited.add(local);
        return reaches(local);
      }
    }
    return ts.forEachChild(node, reaches) ?? false;
  };
  return reaches(root);
}

function findSelfCommandsWithOrganizationContext(
  path: string,
  source: string,
): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const scope = scopeOf(file);
  const declarations = topLevelDeclarations(file);
  const violations: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      calleeName(node, scope) === COMMAND_DEFINER
    ) {
      const argument = withoutAssertions(node.arguments[0]);
      const definition =
        argument && ts.isIdentifier(argument)
          ? withoutAssertions(declarations.get(argument.text))
          : argument;
      if (
        definition &&
        ts.isObjectLiteralExpression(definition) &&
        literalProperty(definition, "access") === SELF_ACCESS &&
        reachesOrganizationContext(definition, scope, declarations)
      ) {
        const name =
          ts.isVariableDeclaration(node.parent) &&
          ts.isIdentifier(node.parent.name)
            ? node.parent.name.text
            : literalProperty(definition, "key");
        violations.push(`${path}#${name ?? "unnamed self command"}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return violations;
}

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ["__tests__", "generated"].includes(entry.name)
        ? []
        : listSourceFiles(path);
    }
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const isServerEntrypoint = (file: ts.SourceFile) =>
  hasUseServerDirective(file) || /\/services\/queries\//.test(file.fileName);

const anyFile = () => true;

describe("findUnguardedEntrypoints", () => {
  it("akcja bez guardu sesji → naruszenie", () => {
    const source = `export async function deleteAll() { await prisma.user.deleteMany(); }`;
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#deleteAll",
    ]);
  });

  it("Prisma przed guardem → naruszenie", () => {
    const source = [
      "export async function list() {",
      "  const rows = await prisma.user.findMany();",
      "  await getOrgContext();",
      "  return rows;",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("eksportowana funkcja strzałkowa bez guardu → naruszenie", () => {
    const source = `export const list = async () => prisma.user.findMany();`;
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("Prisma ukryta w lokalnym helperze przed guardem → naruszenie", () => {
    const source = [
      "async function load() { return prisma.user.findMany(); }",
      "export async function list() { const rows = await load(); await getOrgContext(); return rows; }",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("bez wywołania czegokolwiek → naruszenie", () => {
    expect(
      findUnguardedEntrypoints(
        "a.ts",
        "export async function noop() { return 1; }",
        anyFile,
      ),
    ).toEqual(["a.ts#noop"]);
  });

  it("guard przez lokalny helper przed Prismą → zgodne", () => {
    const source = [
      "async function context() { return getOrgContext(); }",
      "export async function list() {",
      "  const { organizationId } = await context();",
      "  return prisma.item.findMany({ where: { organizationId } });",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([]);
  });

  it("guard auth.api.getSession przed operacją → zgodne", () => {
    const source = `export async function change() { const s = await auth.api.getSession({}); await prisma.user.update({}); }`;
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([]);
  });

  it("readAuthoritativeSession before Prisma is a session guard", () => {
    const source = [
      'import { readAuthoritativeSession } from "@/shared/lib/auth/request-auth";',
      "export async function enter() {",
      "  const session = await readAuthoritativeSession();",
      "  await prisma.session.update({ where: { id: session.session.id }, data: {} });",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([]);
  });

  it("readAuthoritativeSession under an import alias before Prisma is a session guard", () => {
    const source = [
      'import { readAuthoritativeSession as readSession } from "@/shared/lib/auth/request-auth";',
      "export async function enter() {",
      "  await readSession();",
      "  return prisma.member.findFirst();",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([]);
  });

  it("Prisma before readAuthoritativeSession is a violation", () => {
    const source = [
      "export async function enter() {",
      "  const rows = await prisma.member.findMany();",
      "  await readAuthoritativeSession();",
      "  return rows;",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#enter",
    ]);
  });

  it("another function imported as readAuthoritativeSession is not a session guard", () => {
    const source = [
      'import { noop as readAuthoritativeSession } from "./noop";',
      "export async function enter() {",
      "  await readAuthoritativeSession();",
      "  return prisma.member.findMany();",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#enter",
    ]);
  });

  it("nieeksportowane helpery nie są punktami wejścia", () => {
    const source = `async function helper() { await prisma.user.findMany(); }`;
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([]);
  });
});

describe("findUnconfirmedServiceModeEntrypoints", () => {
  it("getOrgContext i Prisma bez potwierdzenia → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const { organizationId } = await getOrgContext();",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("getOrgContext bez potwierdzenia i bez Prismy → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  return service.create(context, input);",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("potwierdzenie po dostępie do Prismy → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  const row = await prisma.item.create({ data: { organizationId: context.organizationId } });",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return row;",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("Prisma przed getOrgContext i potwierdzeniem → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const existing = await prisma.user.findUnique({ where: { email: input.email } });",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("getOrgContext, potwierdzenie, potem Prisma → zgodne", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual([]);
  });

  it("getOrgContext i potwierdzenie w lokalnym helperze przed Prismą → zgodne", () => {
    const source = [
      "async function confirmedContext(confirmation) {",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return context;",
      "}",
      "export async function create(input, confirmation) {",
      "  const { organizationId } = await confirmedContext(confirmation);",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual([]);
  });

  it("lokalny helper woła getOrgContext bez potwierdzenia → naruszenie", () => {
    const source = [
      "async function context() { return getOrgContext(); }",
      "export async function create(input, confirmation) {",
      "  const { organizationId } = await context();",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("potwierdzenie w helperze wołanym po Prismie → naruszenie", () => {
    const source = [
      "function confirm(context, confirmation) { assertServiceModeConfirmed(context, confirmation); }",
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  const row = await prisma.item.create({ data: { organizationId: context.organizationId } });",
      "  confirm(context, confirmation);",
      "  return row;",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("Prisma ukryta w helperze przed potwierdzeniem → naruszenie", () => {
    const source = [
      "async function load(organizationId) { return prisma.item.findMany({ where: { organizationId } }); }",
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  const rows = await load(context.organizationId);",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return rows;",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("eksportowana funkcja strzałkowa z getOrgContext bez potwierdzenia → naruszenie", () => {
    const source = [
      "export const create = async (input, confirmation) => {",
      "  const { organizationId } = await getOrgContext();",
      "  return prisma.item.create({ data: { organizationId } });",
      "};",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("akcja bez getOrgContext nie podlega regule", () => {
    const source = [
      "export async function changePassword(input) {",
      "  const admin = await getAdminUserOrNull();",
      "  return prisma.user.update({ where: { id: admin.id }, data: input });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual([]);
  });

  it("nieeksportowany helper nie jest punktem wejścia", () => {
    const source = [
      "async function helper() {",
      "  const { organizationId } = await getOrgContext();",
      "  return prisma.item.findMany({ where: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual([]);
  });

  it("plik poza punktami wejścia jest pomijany", () => {
    const source = [
      "export async function create() {",
      "  const { organizationId } = await getOrgContext();",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual([]);
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        `"use server";\n${source}`,
        hasUseServerDirective,
      ),
    ).toEqual(["a.ts#create"]);
  });
});

describe("findUnguardedEntrypoints: aliasy i re-eksporty", () => {
  it("Prisma pod aliasem importu przed guardem → naruszenie", () => {
    const source = [
      'import { prisma as db } from "@/shared/lib/prisma";',
      "export async function list() {",
      "  const rows = await db.user.findMany();",
      "  await getOrgContext();",
      "  return rows;",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("guard pod aliasem importu przed Prismą → zgodne", () => {
    const source = [
      'import { getOrgContext as ctx } from "@/shared/lib/auth/org-context";',
      "export async function list() {",
      "  const { organizationId } = await ctx();",
      "  return prisma.item.findMany({ where: { organizationId } });",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([]);
  });

  it("dowolna funkcja zaimportowana pod nazwą guardu nie jest guardem → naruszenie", () => {
    const source = [
      'import { noop as getOrgContext } from "./noop";',
      "export async function list() {",
      "  await getOrgContext();",
      "  return prisma.item.findMany();",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("funkcja wyeksportowana przez export { } bez guardu → naruszenie", () => {
    const source = [
      "async function list() { return prisma.item.findMany(); }",
      "export { list };",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("funkcja wyeksportowana przez export { x as y } bez guardu → naruszenie", () => {
    const source = [
      "const list = async () => prisma.item.findMany();",
      "export { list as listItems };",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });
});

describe("findUnconfirmedServiceModeEntrypoints: obejścia", () => {
  it("Prisma pod aliasem importu zapisuje przed potwierdzeniem → naruszenie", () => {
    const source = [
      'import { prisma as db } from "@/shared/lib/prisma";',
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  const row = await db.item.create({ data: { organizationId: context.organizationId } });",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return row;",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("getOrgContext pod aliasem importu bez potwierdzenia → naruszenie", () => {
    const source = [
      'import { getOrgContext as ctx } from "@/shared/lib/auth/org-context";',
      "export async function create(input, confirmation) {",
      "  const { organizationId } = await ctx();",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("funkcja wyeksportowana przez export { } bez potwierdzenia → naruszenie", () => {
    const source = [
      "async function create(input, confirmation) {",
      "  const { organizationId } = await getOrgContext();",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
      "export { create };",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("potwierdzenie podrobione literałem → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, { serviceModeConfirmed: true, organizationId: context.organizationId });",
      "  return prisma.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("potwierdzenie z lokalnej zmiennej zamiast parametru → naruszenie", () => {
    const source = [
      "export async function create(input) {",
      "  const context = await getOrgContext();",
      "  const confirmation = { serviceModeConfirmed: true, organizationId: context.organizationId };",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("helper dostaje podrobione potwierdzenie zamiast parametru → naruszenie", () => {
    const source = [
      "async function confirmedContext(confirmation) {",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return context;",
      "}",
      "export async function create(input, confirmation) {",
      "  const { organizationId } = await confirmedContext({ serviceModeConfirmed: true });",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("Prisma w argumencie potwierdzenia wykonuje się przed nim → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, confirmation, await prisma.item.create({ data: {} }));",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });
});

describe("findUnguardedEntrypoints: Prisma pod inną nazwą", () => {
  it("dowolny import z modułu Prismy nazwany lokalnie prisma przed guardem → naruszenie", () => {
    const source = [
      'import { client as prisma } from "@/shared/lib/prisma";',
      "export async function list() {",
      "  const rows = await prisma.item.findMany();",
      "  await getOrgContext();",
      "  return rows;",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("dowolny import z modułu Prismy pod dowolną nazwą przed guardem → naruszenie", () => {
    const source = [
      'import { client as store } from "@/shared/lib/prisma";',
      "export async function list() {",
      "  const rows = await store.item.findMany();",
      "  await getOrgContext();",
      "  return rows;",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("import przestrzeni nazw modułu Prismy przed guardem → naruszenie", () => {
    const source = [
      'import * as database from "@/shared/lib/prisma";',
      "export async function list() {",
      "  const rows = await database.client.item.findMany();",
      "  await getOrgContext();",
      "  return rows;",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("alias Prismy przez stałą modułu przed guardem → naruszenie", () => {
    const source = [
      'import { prisma } from "@/shared/lib/prisma";',
      "const db = prisma;",
      "export async function list() {",
      "  const rows = await db.item.findMany();",
      "  await getOrgContext();",
      "  return rows;",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([
      "a.ts#list",
    ]);
  });

  it("alias guardu przez stałą modułu przed Prismą → zgodne", () => {
    const source = [
      "const ctx = getOrgContext;",
      "export async function list() {",
      "  const { organizationId } = await ctx();",
      "  return prisma.item.findMany({ where: { organizationId } });",
      "}",
    ].join("\n");
    expect(findUnguardedEntrypoints("a.ts", source, anyFile)).toEqual([]);
  });
});

describe("findUnconfirmedServiceModeEntrypoints: aliasy przez stałe i podrobiony parametr", () => {
  it("alias Prismy przez stałą modułu zapisuje przed potwierdzeniem → naruszenie", () => {
    const source = [
      'import { prisma } from "@/shared/lib/prisma";',
      "const db = prisma;",
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  const row = await db.item.create({ data: { organizationId: context.organizationId } });",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return row;",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("alias getOrgContext przez stałą modułu bez potwierdzenia → naruszenie", () => {
    const source = [
      "const ctx = getOrgContext;",
      "export async function create(input, confirmation) {",
      "  await getAdminUserOrNull();",
      "  const { organizationId } = await ctx();",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("alias Prismy z importu pod inną nazwą zapisuje przed potwierdzeniem → naruszenie", () => {
    const source = [
      'import { client as store } from "@/shared/lib/prisma";',
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  const row = await store.item.create({ data: {} });",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return row;",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("parametr potwierdzenia z wartością domyślną → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation = { serviceModeConfirmed: true, organizationId: 'org-1' }) {",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("parametr potwierdzenia nadpisany w ciele funkcji przed potwierdzeniem → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  confirmation = { serviceModeConfirmed: true, organizationId: context.organizationId };",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("parametr potwierdzenia uzupełniony przez ??= → naruszenie", () => {
    const source = [
      "export async function create(input, confirmation) {",
      "  const context = await getOrgContext();",
      "  confirmation ??= { serviceModeConfirmed: true, organizationId: context.organizationId };",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("helper nadpisuje przekazany parametr potwierdzenia → naruszenie", () => {
    const source = [
      "async function confirmedContext(confirmation) {",
      "  const context = await getOrgContext();",
      "  confirmation = { serviceModeConfirmed: true, organizationId: context.organizationId };",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return context;",
      "}",
      "export async function create(input, confirmation) {",
      "  const { organizationId } = await confirmedContext(confirmation);",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("helper z wartością domyślną parametru potwierdzenia → naruszenie", () => {
    const source = [
      "async function confirmedContext(confirmation = { serviceModeConfirmed: true }) {",
      "  const context = await getOrgContext();",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return context;",
      "}",
      "export async function create(input, confirmation) {",
      "  const { organizationId } = await confirmedContext(confirmation);",
      "  return prisma.item.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#create"]);
  });

  it("parametr przekazany bez zmian i potwierdzony przed Prismą → zgodne", () => {
    const source = [
      'import { prisma as db } from "@/shared/lib/prisma";',
      "const ctx = getOrgContext;",
      "export async function create(input, confirmation) {",
      "  const context = await ctx();",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return db.item.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual([]);
  });
});

describe("findUnconfirmedServiceModeEntrypoints: requireModuleAccess jako źródło kontekstu", () => {
  it('akcja "use server" z requireModuleAccess i Prismą bez potwierdzenia → naruszenie', () => {
    const source = [
      '"use server";',
      "export async function createNote(input, confirmation) {",
      '  const { organizationId } = await requireModuleAccess("notes");',
      "  return prisma.note.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual(["a.ts#createNote"]);
  });

  it('akcja "use server" z requireModuleAccess i potwierdzeniem przed Prismą → zgodne', () => {
    const source = [
      '"use server";',
      "export async function createNote(input, confirmation) {",
      '  const context = await requireModuleAccess("notes");',
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.note.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual([]);
  });

  it("potwierdzenie po Prismie przy requireModuleAccess → naruszenie", () => {
    const source = [
      "export async function createNote(input, confirmation) {",
      '  const context = await requireModuleAccess("notes");',
      "  const note = await prisma.note.create({ data: { organizationId: context.organizationId } });",
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return note;",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#createNote"]);
  });

  it("requireModuleAccess pod aliasem importu bez potwierdzenia → naruszenie", () => {
    const source = [
      'import { requireModuleAccess as access } from "@/shared/lib/auth/require-module-access";',
      "export async function createNote(input, confirmation) {",
      '  const { organizationId } = await access("notes");',
      "  return prisma.note.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#createNote"]);
  });

  it("requireModuleAccess przez stałą modułu bez potwierdzenia → naruszenie", () => {
    const source = [
      "const access = requireModuleAccess;",
      "export async function createNote(input, confirmation) {",
      '  const { organizationId } = await access("notes");',
      "  return prisma.note.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#createNote"]);
  });

  it("requireModuleAccess w lokalnym helperze bez potwierdzenia → naruszenie", () => {
    const source = [
      'async function context() { return requireModuleAccess("notes"); }',
      "export async function createNote(input, confirmation) {",
      "  const { organizationId } = await context();",
      "  return prisma.note.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints("a.ts", source, anyFile),
    ).toEqual(["a.ts#createNote"]);
  });
});

describe("runCommand as a session guard and a service-mode confirmation", () => {
  const COMMAND_PREAMBLE = [
    '"use server";',
    'import { runCommand } from "@/shared/lib/commands/run-command";',
    'import { defineCommand } from "@/shared/lib/commands/define-command";',
    'const cmd = defineCommand({ key: "billing.archive", module: "billing", access: "member" });',
  ];

  const guardViolations = (source: string) =>
    findUnguardedEntrypoints("a.ts", source, hasUseServerDirective);

  const serviceModeViolations = (source: string) =>
    findUnconfirmedServiceModeEntrypoints(
      "a.ts",
      source,
      hasUseServerDirective,
    );

  it("an export returning runCommand(cmd, input, confirmation) passes both rules", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  return runCommand(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });

  it("an arrow export whose concise body is runCommand passes both rules", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export const archive = async (input, confirmation) => runCommand(cmd, input, confirmation);",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });

  it("an export returning the awaited runCommand passes both rules", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  return await runCommand(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });

  it("runCommand imported under an alias passes both rules", () => {
    const source = [
      '"use server";',
      'import { runCommand as run } from "@/shared/lib/commands/run-command";',
      "export async function archive(input, confirmation) {",
      "  return run(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });

  it("a forged literal confirmation passed to runCommand is a service-mode violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      '  return runCommand(cmd, input, { serviceModeConfirmed: true, organizationId: "x" });',
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("a confirmation reassigned before runCommand is a service-mode violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      '  confirmation = { serviceModeConfirmed: true, organizationId: "x" };',
      "  return runCommand(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(serviceModeViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("a confirmation parameter with a default value passed to runCommand is a service-mode violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      'export async function archive(input, confirmation = { serviceModeConfirmed: true, organizationId: "x" }) {',
      "  return runCommand(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(serviceModeViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("runCommand without a confirmation argument is a service-mode violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  return runCommand(cmd, input);",
      "}",
    ].join("\n");
    expect(serviceModeViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("an awaited runCommand followed by Prisma is a guard violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  await runCommand(cmd, input, confirmation);",
      "  return prisma.item.deleteMany({});",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("an awaited runCommand stored in a variable and returned later is a guard violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  const result = await runCommand(cmd, input, confirmation);",
      "  return result;",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("runCommand chained with then before it is returned is a guard violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  return runCommand(cmd, input, confirmation).then((result) => result);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("Prisma before the returned runCommand violates both rules", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  await prisma.item.findMany();",
      "  return runCommand(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
    expect(serviceModeViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("Prisma inside runCommand's arguments runs before it and violates both rules", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  return runCommand(cmd, await prisma.item.findFirst(), confirmation);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
    expect(serviceModeViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("a function imported under the name runCommand from elsewhere is not a guard", () => {
    const source = [
      '"use server";',
      'import { noop as runCommand } from "./noop";',
      "export async function archive(input, confirmation) {",
      "  return runCommand(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("runCommand called as a property of another object is not a guard", () => {
    const source = [
      '"use server";',
      "export async function archive(input, confirmation) {",
      "  return commands.runCommand(cmd, input, confirmation);",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
  });

  it.each([
    [
      "an if without braces",
      [
        "  if (input.soft) return runCommand(cmd, input, confirmation);",
        "  return prisma.invoice.deleteMany({});",
      ],
    ],
    [
      "an if block",
      [
        "  if (input.soft) {",
        "    return runCommand(cmd, input, confirmation);",
        "  }",
        "  return prisma.invoice.deleteMany({});",
      ],
    ],
    [
      "a try with a finally that touches Prisma",
      [
        "  try {",
        "    return runCommand(cmd, input, confirmation);",
        "  } finally {",
        "    await prisma.invoice.deleteMany({});",
        "  }",
      ],
    ],
    [
      "the concise body of an inner arrow called after Prisma",
      [
        "  const later = () => runCommand(cmd, input, confirmation);",
        "  await prisma.invoice.deleteMany({});",
        "  return later();",
      ],
    ],
    [
      "the block body of an inner arrow called after Prisma",
      [
        "  const later = async () => {",
        "    return runCommand(cmd, input, confirmation);",
        "  };",
        "  await prisma.invoice.deleteMany({});",
        "  return later();",
      ],
    ],
    [
      "an awaited return in an if block",
      [
        "  if (input.soft) {",
        "    return await runCommand(cmd, input, confirmation);",
        "  }",
        "  return prisma.invoice.deleteMany({});",
      ],
    ],
    [
      "a bare block",
      [
        "  {",
        "    return runCommand(cmd, input, confirmation);",
        "  }",
        "  return prisma.invoice.deleteMany({});",
      ],
    ],
    [
      "a loop",
      [
        "  for (const item of input.items) {",
        "    return runCommand(cmd, item, confirmation);",
        "  }",
        "  return prisma.invoice.deleteMany({});",
      ],
    ],
    [
      "a switch case",
      [
        "  switch (input.mode) {",
        '    case "soft":',
        "      return runCommand(cmd, input, confirmation);",
        "  }",
        "  return prisma.invoice.deleteMany({});",
      ],
    ],
  ])("a runCommand returned from %s violates both rules", (_place, body) => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      ...body,
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
    expect(serviceModeViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("a runCommand returned only from an if, with no other access, is a guard violation", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export async function archive(input, confirmation) {",
      "  if (input.soft) return runCommand(cmd, input, confirmation);",
      "  return { success: false };",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#archive"]);
  });

  it("an arrow export whose block body returns runCommand at its top level passes both rules", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export const archive = async (input, confirmation) => {",
      "  return runCommand(cmd, input, confirmation);",
      "};",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });

  it("a function expression export returning runCommand at its top level passes both rules", () => {
    const source = [
      ...COMMAND_PREAMBLE,
      "export const archive = async function (input, confirmation) {",
      "  return runCommand(cmd, input, confirmation);",
      "};",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });
});

function isOfMissingFeature(entry: string): boolean {
  const feature = /^src\/features\/([^/]+)\//.exec(entry)?.[1];
  return (
    feature !== undefined &&
    !existsSync(join(process.cwd(), "src/features", feature))
  );
}

describe("punkty wejścia serwera w src", () => {
  const files = listSourceFiles(SRC)
    .map((path) => ({
      path: relative(process.cwd(), path),
      source: readFileSync(path, "utf8"),
    }))
    .filter(({ path, source }) =>
      isServerEntrypoint(
        ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true),
      ),
    );

  it("skan obejmuje znane akcje serwerowe i queries", () => {
    expect(files.map(({ path }) => path)).toEqual(
      expect.arrayContaining([
        "src/features/users/services/commands/invite-user-command.ts",
        "src/features/auth/services/commands/change-password-command.ts",
        "src/features/organizations/services/queries/organization-queries.ts",
        "src/features/users/services/queries/user-account-queries.ts",
      ]),
    );
  });

  it("każda eksportowana akcja i query wywołuje guard sesji przed dostępem do Prismy", () => {
    const violations = files.flatMap(({ path, source }) =>
      findUnguardedEntrypoints(path, source, isServerEntrypoint),
    );
    expect(violations).toEqual([]);
  });

  it('każda akcja "use server" z getOrgContext potwierdza tryb serwisowy przed dostępem do Prismy', () => {
    const violations = files.flatMap(({ path, source }) =>
      findUnconfirmedServiceModeEntrypoints(
        path,
        source,
        hasUseServerDirective,
      ),
    );
    expect(violations).toEqual([]);
  });

  it("inviteUserCommand returns runCommand(inviteUser, input, confirmation) and both rules cover it without a violation", () => {
    const path = "src/features/users/services/commands/invite-user-command.ts";
    const invite = files.find((entry) => entry.path === path);
    expect(invite).toBeDefined();
    const source = invite?.source ?? "";
    const file = ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true,
    );
    const scope = scopeOf(file);
    const entry = scope.functions.get("inviteUserCommand");
    expect(entry?.exported).toBe(true);
    const fn = entry?.node;
    const body = fn && fn.body && ts.isBlock(fn.body) ? fn.body : undefined;
    const [statement] = body?.statements ?? [];
    expect(body?.statements).toHaveLength(1);
    const returned =
      statement && ts.isReturnStatement(statement)
        ? statement.expression
        : undefined;
    const call =
      returned && ts.isCallExpression(returned) ? returned : undefined;
    expect(call && localCalleeName(call)).toBe("runCommand");
    expect(call?.arguments.map((argument) => argument.getText())).toEqual([
      "inviteUser",
      "input",
      "confirmation",
    ]);
    expect(fn ? parameterNames(fn) : []).toEqual(["input", "confirmation"]);
    expect(scope.importedNames.get("runCommand")).toBe("runCommand");
    expect(source).toContain(
      'import { runCommand } from "@/shared/lib/commands/run-command";',
    );
    expect(source).toMatch(/const inviteUser = defineCommand\(\{/);
    expect(source).toContain('key: "users.invite"');
    expect(source).toContain('module: "users"');
    expect(source).toContain('access: "global-admin"');
    expect(
      fn
        ? serviceModeEventsOf(
            fn,
            scope,
            new Set(parameterNames(fn).filter((name) => name !== "")),
          )
        : [],
    ).toEqual(["orgContext", "confirmation"]);
    expect(accessesOf(fn as FunctionLike, scope)).toEqual([
      expect.objectContaining({ kind: "guard" }),
    ]);
    expect(
      findUnconfirmedServiceModeEntrypoints(
        path,
        source,
        hasUseServerDirective,
      ),
    ).toEqual([]);
    expect(findUnguardedEntrypoints(path, source, isServerEntrypoint)).toEqual(
      [],
    );
  });

  it("wyjątki z listy UNGUARDED_ALLOWED nadal istnieją", () => {
    const exported = files.flatMap(({ path, source }) => {
      const file = ts.createSourceFile(
        path,
        source,
        ts.ScriptTarget.Latest,
        true,
      );
      return [...collectFunctions(file)]
        .filter(([, fn]) => fn.exported)
        .map(([name]) => `${path}#${name}`);
    });
    const installedEntries = [...UNGUARDED_ALLOWED.keys()].filter(
      (entry) => !isOfMissingFeature(entry),
    );
    expect(exported).toEqual(expect.arrayContaining(installedEntries));
  });
});

describe("requirePermission and checkPermission as session guards", () => {
  it('accepts a "use server" export that calls requirePermission, then assertServiceModeConfirmed, then Prisma', () => {
    const source = [
      '"use server";',
      'import { requirePermission } from "@/shared/lib/auth/require-permission";',
      "export async function issueInvoice(input, confirmation) {",
      '  const context = await requirePermission("uploads.delete-others");',
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.invoice.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnguardedEntrypoints("a.ts", source, hasUseServerDirective),
    ).toEqual([]);
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual([]);
  });

  it('accepts a "use server" export that calls checkPermission, then assertServiceModeConfirmed, then Prisma', () => {
    const source = [
      '"use server";',
      'import { checkPermission } from "@/shared/lib/auth/require-permission";',
      "export async function issueInvoice(input, confirmation) {",
      '  const context = await checkPermission("uploads.delete-others");',
      "  assertServiceModeConfirmed(context, confirmation);",
      "  return prisma.invoice.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnguardedEntrypoints("a.ts", source, hasUseServerDirective),
    ).toEqual([]);
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual([]);
  });

  it("still flags a use server export that calls Prisma without any guard", () => {
    const source = [
      '"use server";',
      "export async function issueInvoice(input) {",
      "  return prisma.invoice.create({ data: input });",
      "}",
    ].join("\n");
    expect(
      findUnguardedEntrypoints("a.ts", source, hasUseServerDirective),
    ).toEqual(["a.ts#issueInvoice"]);
  });

  it("flags Prisma before requirePermission", () => {
    const source = [
      '"use server";',
      "export async function issueInvoice(input, confirmation) {",
      "  const rows = await prisma.invoice.findMany();",
      '  await requirePermission("uploads.delete-others");',
      "  return rows;",
      "}",
    ].join("\n");
    expect(
      findUnguardedEntrypoints("a.ts", source, hasUseServerDirective),
    ).toEqual(["a.ts#issueInvoice"]);
  });

  it("flags requirePermission followed by Prisma without the service-mode confirmation", () => {
    const source = [
      '"use server";',
      "export async function issueInvoice(input, confirmation) {",
      '  const { organizationId } = await requirePermission("uploads.delete-others");',
      "  return prisma.invoice.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual(["a.ts#issueInvoice"]);
  });

  it("flags checkPermission followed by Prisma without the service-mode confirmation", () => {
    const source = [
      '"use server";',
      "export async function issueInvoice(input, confirmation) {",
      '  const context = await checkPermission("uploads.delete-others");',
      "  return prisma.invoice.create({ data: { organizationId: context.organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual(["a.ts#issueInvoice"]);
  });

  it("flags requirePermission under an import alias without the service-mode confirmation", () => {
    const source = [
      '"use server";',
      'import { requirePermission as allow } from "@/shared/lib/auth/require-permission";',
      "export async function issueInvoice(input, confirmation) {",
      '  const { organizationId } = await allow("uploads.delete-others");',
      "  return prisma.invoice.create({ data: { organizationId } });",
      "}",
    ].join("\n");
    expect(
      findUnconfirmedServiceModeEntrypoints(
        "a.ts",
        source,
        hasUseServerDirective,
      ),
    ).toEqual(["a.ts#issueInvoice"]);
  });
});

describe("getSelfContext as a session guard", () => {
  const guardViolations = (source: string) =>
    findUnguardedEntrypoints("a.ts", source, hasUseServerDirective);

  const serviceModeViolations = (source: string) =>
    findUnconfirmedServiceModeEntrypoints(
      "a.ts",
      source,
      hasUseServerDirective,
    );

  it('accepts a "use server" export that calls getSelfContext, then Prisma, without a service-mode confirmation', () => {
    const source = [
      '"use server";',
      'import { getSelfContext } from "@/shared/lib/auth/self-context";',
      "export async function rename(input) {",
      "  const { userId } = await getSelfContext();",
      "  await prisma.user.update({ where: { id: userId }, data: input });",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });

  it("flags the same export without the getSelfContext call", () => {
    const source = [
      '"use server";',
      "export async function rename(input) {",
      "  await prisma.user.update({ where: { id: input.id }, data: input });",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#rename"]);
  });

  it("flags Prisma before getSelfContext", () => {
    const source = [
      '"use server";',
      'import { getSelfContext } from "@/shared/lib/auth/self-context";',
      "export async function rename(input) {",
      "  await prisma.user.update({ where: { id: input.id }, data: input });",
      "  await getSelfContext();",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#rename"]);
  });

  it("flags another function imported under the name getSelfContext", () => {
    const source = [
      '"use server";',
      'import { noop as getSelfContext } from "./noop";',
      "export async function rename(input) {",
      "  await getSelfContext();",
      "  await prisma.user.update({ where: { id: input.id }, data: input });",
      "}",
    ].join("\n");
    expect(guardViolations(source)).toEqual(["a.ts#rename"]);
  });

  it("getSelfContext does not replace the confirmation of an export that also reads the organization context", () => {
    const source = [
      '"use server";',
      "export async function rename(input) {",
      "  await getSelfContext();",
      "  const { organizationId } = await getOrgContext();",
      "  await prisma.item.updateMany({ where: { organizationId }, data: input });",
      "}",
    ].join("\n");
    expect(serviceModeViolations(source)).toEqual(["a.ts#rename"]);
  });
});

describe("findSelfCommandsWithOrganizationContext", () => {
  const PREAMBLE = [
    '"use server";',
    'import { defineCommand } from "@/shared/lib/commands/define-command";',
  ];

  const violationsOf = (...lines: string[]) =>
    findSelfCommandsWithOrganizationContext(
      "a.ts",
      [...PREAMBLE, ...lines].join("\n"),
    );

  it.each([
    ["getOrgContext", "getOrgContext()"],
    ["requireModuleAccess", 'requireModuleAccess("account")'],
    ["requirePermission", 'requirePermission("account.edit")'],
    ["checkPermission", 'checkPermission("account.edit")'],
  ])("reports a self command whose run calls %s", (_name, call) => {
    expect(
      violationsOf(
        "const rename = defineCommand({",
        '  key: "account.rename",',
        '  access: "self",',
        "  run: async (input) => {",
        `    const { organizationId } = await ${call};`,
        "    await prisma.item.updateMany({ where: { organizationId }, data: input });",
        "    return { success: true };",
        "  },",
        "});",
      ),
    ).toEqual(["a.ts#rename"]);
  });

  it.each([
    [
      "an import alias",
      [
        'import { getOrgContext as ctx } from "@/shared/lib/auth/org-context";',
        'const rename = defineCommand({ access: "self", run: async () => ctx() });',
      ],
    ],
    [
      "a module constant alias",
      [
        "const ctx = getOrgContext;",
        'const rename = defineCommand({ access: "self", run: async () => ctx() });',
      ],
    ],
    [
      "a namespace import",
      [
        'import * as org from "@/shared/lib/auth/org-context";',
        'const rename = defineCommand({ access: "self", run: async () => org.getOrgContext() });',
      ],
    ],
    [
      "a function passed as a value",
      [
        'const rename = defineCommand({ access: "self", run: async () => retry(getOrgContext) });',
      ],
    ],
    [
      "a method shorthand run",
      [
        'const rename = defineCommand({ access: "self", async run() { return getOrgContext(); } });',
      ],
    ],
    [
      "a local helper",
      [
        "async function load() { return getOrgContext(); }",
        'const rename = defineCommand({ access: "self", run: async () => load() });',
      ],
    ],
    [
      "a helper called by a helper that also calls itself",
      [
        "const inner = async () => getOrgContext();",
        "async function outer(again) { return again ? outer(false) : inner(); }",
        'const rename = defineCommand({ access: "self", run: async () => outer(true) });',
      ],
    ],
    [
      "a helper object",
      [
        "const helpers = { load: () => getOrgContext() };",
        'const rename = defineCommand({ access: "self", run: async () => helpers.load() });',
      ],
    ],
    [
      "a run declared outside the definition",
      [
        "async function save() { return getOrgContext(); }",
        'const rename = defineCommand({ access: "self", run: save });',
      ],
    ],
    [
      "a shorthand run declared outside the definition",
      [
        "const run = async () => getOrgContext();",
        'const rename = defineCommand({ access: "self", run });',
      ],
    ],
    [
      "a property other than run",
      [
        'const rename = defineCommand({ access: "self", invalidInputCode: () => getOrgContext(), run });',
      ],
    ],
    [
      "a const access",
      [
        'const rename = defineCommand({ access: "self" as const, run: () => getOrgContext() });',
      ],
    ],
    [
      "a definition held in a constant",
      [
        'const definition = { access: "self", run: () => getOrgContext() } as const;',
        "const rename = defineCommand(definition);",
      ],
    ],
  ])("reports organization context reached through %s", (_case, lines) => {
    expect(violationsOf(...lines)).toEqual(["a.ts#rename"]);
  });

  it("reports only the offending command of a file, a nameless one by its key", () => {
    expect(
      violationsOf(
        'const clean = defineCommand({ access: "self", run: async (input, context) => context.userId });',
        'const rename = defineCommand({ access: "self", run: () => getOrgContext() });',
        'register(defineCommand({ key: "account.inline", access: "self", run: () => getOrgContext() }));',
      ),
    ).toEqual(["a.ts#rename", "a.ts#account.inline"]);
  });

  it("accepts a self command that uses only its self context", () => {
    expect(
      violationsOf(
        "async function save(userId, data) { return prisma.user.update({ where: { id: userId }, data }); }",
        "const rename = defineCommand({",
        '  access: "self",',
        "  run: async (input, context) => save(context.userId, input),",
        "});",
      ),
    ).toEqual([]);
  });

  it("accepts organization context elsewhere in the file of a self command", () => {
    expect(
      violationsOf(
        "async function list() { return getOrgContext(); }",
        'const rename = defineCommand({ access: "self", run: async (input) => input.list });',
      ),
    ).toEqual([]);
  });

  it.each([["member"], ["module"], ["global-admin"]])(
    "leaves a %s command alone",
    (access) => {
      expect(
        violationsOf(
          `const rename = defineCommand({ access: "${access}", run: () => getOrgContext() });`,
        ),
      ).toEqual([]);
    },
  );

  it("no self command in src reaches the organization context", () => {
    const files = listSourceFiles(SRC)
      .map((path) => ({
        path: relative(process.cwd(), path),
        source: readFileSync(path, "utf8"),
      }))
      .filter(({ source }) => source.includes(COMMAND_DEFINER));

    expect(files.map(({ path }) => path)).toContain(
      "src/features/users/services/commands/invite-user-command.ts",
    );
    expect(
      files.flatMap(({ path, source }) =>
        findSelfCommandsWithOrganizationContext(path, source),
      ),
    ).toEqual([]);
  });
});

describe("runCommand on a self command needs no service-mode confirmation", () => {
  const RUNNER =
    'import { runCommand } from "@/shared/lib/commands/run-command";';
  const DEFINER =
    'import { defineCommand } from "@/shared/lib/commands/define-command";';
  const SELF =
    'const rename = defineCommand({ key: "account.rename", module: "account", access: "self", run });';
  const EXPORT =
    "export async function renameCommand(input) { return runCommand(rename, input); }";

  const sourceOf = (...lines: string[]) =>
    ['"use server";', RUNNER, ...lines].join("\n");

  const guardViolations = (source: string) =>
    findUnguardedEntrypoints("a.ts", source, hasUseServerDirective);

  const serviceModeViolations = (source: string) =>
    findUnconfirmedServiceModeEntrypoints(
      "a.ts",
      source,
      hasUseServerDirective,
    );

  it.each([
    ["without a confirmation argument", [DEFINER, SELF, EXPORT]],
    [
      "with an explicit undefined",
      [
        DEFINER,
        SELF,
        "export const renameCommand = async (input) => runCommand(rename, input, undefined);",
      ],
    ],
    [
      "with defineCommand under an import alias",
      [
        'import { defineCommand as command } from "@/shared/lib/commands/define-command";',
        'const rename = command({ access: "self", run });',
        EXPORT,
      ],
    ],
  ])("accepts a local self command run %s", (_case, lines) => {
    const source = sourceOf(...lines);
    expect(guardViolations(source)).toEqual([]);
    expect(serviceModeViolations(source)).toEqual([]);
  });

  it.each([
    [
      "an organization command",
      [
        DEFINER,
        'const rename = defineCommand({ access: "member", run });',
        EXPORT,
      ],
    ],
    [
      "a command without access",
      [DEFINER, "const rename = defineCommand({ run });", EXPORT],
    ],
    ["an unresolved command", [DEFINER, EXPORT]],
    [
      "an imported command",
      ['import { rename } from "./rename-command";', EXPORT],
    ],
    [
      "an access held in a variable",
      [
        DEFINER,
        'const access = "self";',
        "const rename = defineCommand({ access, run });",
        EXPORT,
      ],
    ],
    [
      "a computed access",
      [
        DEFINER,
        'const rename = defineCommand({ access: isOwn ? "self" : "member", run });',
        EXPORT,
      ],
    ],
    [
      "a spread that may override the access",
      [
        DEFINER,
        'const rename = defineCommand({ access: "self", ...definition });',
        EXPORT,
      ],
    ],
    [
      "a computed key that may override the access",
      [
        DEFINER,
        'const rename = defineCommand({ access: "self", [key]: "member" });',
        EXPORT,
      ],
    ],
    [
      "an access declared twice",
      [
        DEFINER,
        'const rename = defineCommand({ access: "self", access: "member" });',
        EXPORT,
      ],
    ],
    [
      "self only in another property",
      [
        DEFINER,
        'const rename = defineCommand({ access: "member", scope: "self", nested: { access: "self" } });',
        EXPORT,
      ],
    ],
    [
      "a reassignable binding",
      [DEFINER, 'let rename = defineCommand({ access: "self", run });', EXPORT],
    ],
    [
      "a plain object",
      [DEFINER, 'const rename = { access: "self", run };', EXPORT],
    ],
    [
      "a wrapped definition",
      [
        DEFINER,
        'const rename = widen(defineCommand({ access: "self", run }));',
        EXPORT,
      ],
    ],
    [
      "defineCommand from another module",
      ['import { defineCommand } from "./fake";', SELF, EXPORT],
    ],
    [
      "another function imported as defineCommand",
      [
        'import { noop as defineCommand } from "@/shared/lib/commands/define-command";',
        SELF,
        EXPORT,
      ],
    ],
    [
      "a parameter that shadows the self command",
      [
        DEFINER,
        SELF,
        "export async function renameCommand(rename, input) { return runCommand(rename, input); }",
      ],
    ],
    [
      "a local that shadows the self command",
      [
        DEFINER,
        SELF,
        "export async function renameCommand(input) { const { rename } = commands; return runCommand(rename, input); }",
      ],
    ],
    [
      "a choice between two commands",
      [
        DEFINER,
        SELF,
        "export async function renameCommand(input) { return runCommand(input.own ? rename : other, input); }",
      ],
    ],
  ])("still requires a confirmation for %s", (_case, lines) => {
    expect(serviceModeViolations(sourceOf(...lines))).toEqual([
      "a.ts#renameCommand",
    ]);
  });

  it("a self command does not cover an organization command run without a confirmation in the same file", () => {
    const source = sourceOf(
      DEFINER,
      SELF,
      'const archive = defineCommand({ access: "member", run });',
      EXPORT,
      "export async function archiveCommand(input) { return runCommand(archive, input); }",
    );
    expect(serviceModeViolations(source)).toEqual(["a.ts#archiveCommand"]);
  });

  it("a confirmation handed to a self command confirms nothing for an organization context read beside it", () => {
    const source = sourceOf(
      DEFINER,
      SELF,
      "export async function renameCommand(input, confirmation) {",
      "  await getOrgContext();",
      "  return runCommand(rename, input, confirmation);",
      "}",
    );
    expect(serviceModeViolations(source)).toEqual(["a.ts#renameCommand"]);
  });

  it("Prisma before a self command is still a guard violation", () => {
    const source = sourceOf(
      DEFINER,
      SELF,
      "export async function renameCommand(input) {",
      "  await prisma.user.findMany();",
      "  return runCommand(rename, input);",
      "}",
    );
    expect(guardViolations(source)).toEqual(["a.ts#renameCommand"]);
  });
});
