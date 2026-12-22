import { posix } from "node:path";
import ts from "typescript";
import { z } from "zod";

type Mode = "repository" | "project";

interface SourceInput {
  path: string;
  source: string;
}

interface CommandEventInput {
  files: readonly SourceInput[];
  exceptions: ReadonlyMap<string, string>;
  exceptionsLabel: string;
  mode: Mode;
  installedFeatures: ReadonlySet<string>;
}

type FunctionNode =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration;

interface ImportedName {
  specifier: string;
  name: string;
}

interface Unit {
  path: string;
  file: ts.SourceFile;
  functions: Map<string, FunctionNode>;
  localNameOfExport: Map<string, string>;
  imports: Map<string, ImportedName>;
  prismaNames: Set<string>;
}

interface FunctionInUnit {
  node: FunctionNode;
  unit: Unit;
}

interface Emits {
  emitted: string[];
  unreadableEmits: string[];
}

interface Command {
  key: string;
  path: string;
  location: string;
  events: string[];
  run: (Emits & { writes: string[] }) | null;
}

const PROJECT_FILE = "command-events.project.json";
const GUARD_LIST = "COMMANDS_WITHOUT_EVENTS";
const GUARD_FILE = "src/test/command-events.ts";
const PRISMA_MODULE = "@/shared/lib/prisma";
const COMMAND_DEFINER_MODULE = "@/shared/lib/commands/define-command";
const COMMAND_DEFINER = "defineCommand";
const TRANSACTION_CLIENT = "TransactionClient";
const NAMESPACE = "*";
const DEFAULT_EXPORT = "default";
const EMIT_PARAMETER = 2;
const FEATURE_FOLDER = /^src\/features\/[^/]+\//;

const WRITE_METHODS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

const RAW_WRITES = new Set(["$executeRaw", "$executeRawUnsafe"]);

export const COMMANDS_WITHOUT_EVENTS: ReadonlyMap<string, string> = new Map([
  [
    "users.start-impersonation",
    "better-auth creates the impersonation session (auth.api.impersonateUser) and users.impersonation-started is emitted at that edge (src/shared/lib/auth/impersonation-emit.ts); the only Prisma write in run deletes the half-created session when the start fails",
  ],
]);

const projectFileSchema = z.object({
  commandsWithoutEvents: z.record(z.string(), z.unknown()),
});

function unwrapped(node: ts.Expression): ts.Expression {
  return ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
    ? unwrapped(node.expression)
    : node;
}

function isInlineFunction(
  node: ts.Node,
): node is ts.ArrowFunction | ts.FunctionExpression {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind)
  );
}

function readImport(statement: ts.ImportDeclaration, unit: Unit): void {
  if (!ts.isStringLiteral(statement.moduleSpecifier)) {
    return;
  }
  const specifier = statement.moduleSpecifier.text;
  const clause = statement.importClause;
  const bindings = clause?.namedBindings;
  if (clause?.name) {
    unit.imports.set(clause.name.text, { specifier, name: DEFAULT_EXPORT });
  }
  if (bindings && ts.isNamespaceImport(bindings)) {
    unit.imports.set(bindings.name.text, { specifier, name: NAMESPACE });
  }
  if (bindings && ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) {
      const name = (element.propertyName ?? element.name).text;
      unit.imports.set(element.name.text, { specifier, name });
      if (specifier === PRISMA_MODULE && name === "prisma") {
        unit.prismaNames.add(element.name.text);
      }
    }
  }
}

function readFunctionDeclaration(
  statement: ts.FunctionDeclaration,
  unit: Unit,
): void {
  const name = statement.name?.text ?? DEFAULT_EXPORT;
  unit.functions.set(name, statement);
  if (hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) {
    unit.localNameOfExport.set(DEFAULT_EXPORT, name);
  }
}

function readVariable(declaration: ts.VariableDeclaration, unit: Unit): void {
  if (!ts.isIdentifier(declaration.name) || !declaration.initializer) {
    return;
  }
  const value = unwrapped(declaration.initializer);
  if (isInlineFunction(value)) {
    unit.functions.set(declaration.name.text, value);
  }
  if (ts.isIdentifier(value) && unit.prismaNames.has(value.text)) {
    unit.prismaNames.add(declaration.name.text);
  }
}

function readExportList(statement: ts.ExportDeclaration, unit: Unit): void {
  const clause = statement.exportClause;
  if (statement.moduleSpecifier || !clause || !ts.isNamedExports(clause)) {
    return;
  }
  for (const element of clause.elements) {
    unit.localNameOfExport.set(
      element.name.text,
      (element.propertyName ?? element.name).text,
    );
  }
}

function readUnit({ path, source }: SourceInput): Unit {
  const unit: Unit = {
    path,
    file: ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true),
    functions: new Map(),
    localNameOfExport: new Map(),
    imports: new Map(),
    prismaNames: new Set(),
  };
  for (const statement of unit.file.statements) {
    if (ts.isImportDeclaration(statement)) {
      readImport(statement, unit);
    } else if (ts.isFunctionDeclaration(statement)) {
      readFunctionDeclaration(statement, unit);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        readVariable(declaration, unit);
      }
    } else if (ts.isExportDeclaration(statement)) {
      readExportList(statement, unit);
    }
  }
  return unit;
}

function importedPath(from: string, specifier: string): string | null {
  if (specifier.startsWith(".")) {
    return posix.join(posix.dirname(from), specifier);
  }
  return specifier.startsWith("@/") ? `src/${specifier.slice(2)}` : null;
}

class Sources {
  private readonly inputs: Map<string, SourceInput>;
  private readonly units = new Map<string, Unit>();

  constructor(files: readonly SourceInput[]) {
    this.inputs = new Map(files.map((file) => [file.path, file]));
  }

  unit(path: string): Unit | undefined {
    const known = this.units.get(path);
    const input = this.inputs.get(path);
    if (known || !input) {
      return known;
    }
    const unit = readUnit(input);
    this.units.set(path, unit);
    return unit;
  }

  private importedUnit(from: Unit, specifier: string): Unit | undefined {
    const [feature] = FEATURE_FOLDER.exec(from.path) ?? [];
    const base = importedPath(from.path, specifier);
    if (
      feature === undefined ||
      base === null ||
      !`${base}/`.startsWith(feature)
    ) {
      return undefined;
    }
    const path = [
      `${base}.ts`,
      `${base}.tsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
    ].find((candidate) => this.inputs.has(candidate));
    return path === undefined ? undefined : this.unit(path);
  }

  private importedFunction(
    from: Unit,
    { specifier, name }: ImportedName,
  ): FunctionInUnit | undefined {
    const unit = this.importedUnit(from, specifier);
    const node = unit?.functions.get(unit.localNameOfExport.get(name) ?? name);
    return unit && node ? { node, unit } : undefined;
  }

  functionAt(
    expression: ts.Expression,
    unit: Unit,
  ): FunctionInUnit | undefined {
    if (ts.isIdentifier(expression)) {
      const node = unit.functions.get(expression.text);
      const imported = unit.imports.get(expression.text);
      if (node) {
        return { node, unit };
      }
      return imported && this.importedFunction(unit, imported);
    }
    if (
      ts.isPropertyAccessExpression(expression) &&
      ts.isIdentifier(expression.expression)
    ) {
      const namespace = unit.imports.get(expression.expression.text);
      return namespace?.name === NAMESPACE
        ? this.importedFunction(unit, {
            specifier: namespace.specifier,
            name: expression.name.text,
          })
        : undefined;
    }
    return undefined;
  }
}

function locationOf(node: ts.Node, unit: Unit): string {
  const { line } = unit.file.getLineAndCharacterOfPosition(node.getStart());
  return `${unit.path}:${line + 1}`;
}

function isTransactionClient(type: ts.TypeNode | undefined): boolean {
  if (!type || !ts.isTypeReferenceNode(type)) {
    return false;
  }
  const { typeName } = type;
  const name = ts.isQualifiedName(typeName) ? typeName.right : typeName;
  return name.text === TRANSACTION_CLIENT;
}

function isPrisma(node: ts.Node, prismaNames: ReadonlySet<string>): boolean {
  return ts.isIdentifier(node) && prismaNames.has(node.text);
}

function writeName(
  node: ts.Node,
  prismaNames: ReadonlySet<string>,
): string | null {
  const callee = ts.isTaggedTemplateExpression(node)
    ? node.tag
    : ts.isCallExpression(node) && node.expression;
  if (!callee || !ts.isPropertyAccessExpression(callee)) {
    return null;
  }
  const owner = callee.expression;
  const method = callee.name.text;
  if (RAW_WRITES.has(method) && isPrisma(owner, prismaNames)) {
    return `${owner.getText()}.${method}`;
  }
  return WRITE_METHODS.has(method) &&
    ts.isPropertyAccessExpression(owner) &&
    isPrisma(owner.expression, prismaNames)
    ? `${owner.expression.getText()}.${owner.name.text}.${method}`
    : null;
}

function isTransaction(
  call: ts.CallExpression,
  prismaNames: ReadonlySet<string>,
): boolean {
  return (
    ts.isPropertyAccessExpression(call.expression) &&
    call.expression.name.text === "$transaction" &&
    isPrisma(call.expression.expression, prismaNames)
  );
}

function writesOf(run: FunctionInUnit, sources: Sources): string[] {
  const writes: string[] = [];
  const entered = new Set<ts.Node>();

  const enter = (
    { node, unit }: FunctionInUnit,
    outerNames: ReadonlySet<string>,
    isTransactionCallback = false,
  ): void => {
    if (entered.has(node)) {
      return;
    }
    entered.add(node);
    const prismaNames = new Set(outerNames);
    node.parameters.forEach(({ name, type }, index) => {
      if (!ts.isIdentifier(name)) {
        return;
      }
      if ((isTransactionCallback && index === 0) || isTransactionClient(type)) {
        prismaNames.add(name.text);
      } else {
        prismaNames.delete(name.text);
      }
    });
    ts.forEachChild(node, (child) => visit(child, unit, prismaNames));
  };

  const visitCall = (
    call: ts.CallExpression,
    unit: Unit,
    prismaNames: ReadonlySet<string>,
  ): void => {
    if (isTransaction(call, prismaNames)) {
      for (const callback of call.arguments.filter(isInlineFunction)) {
        enter({ node: callback, unit }, prismaNames, true);
      }
    }
    // WHY: a function passed by name, as in prisma.$transaction(archiveRows), runs too.
    for (const expression of [call.expression, ...call.arguments]) {
      const called = sources.functionAt(expression, unit);
      if (called) {
        enter(called, called.unit.prismaNames);
      }
    }
  };

  const visit = (node: ts.Node, unit: Unit, prismaNames: Set<string>): void => {
    if (isInlineFunction(node) || ts.isFunctionDeclaration(node)) {
      enter({ node, unit }, prismaNames);
      return;
    }
    const write = writeName(node, prismaNames);
    if (write !== null) {
      writes.push(`${write} (${locationOf(node, unit)})`);
    }
    if (ts.isCallExpression(node)) {
      visitCall(node, unit, prismaNames);
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      isPrisma(node.initializer, prismaNames)
    ) {
      prismaNames.add(node.name.text);
    }
    ts.forEachChild(node, (child) => visit(child, unit, prismaNames));
  };

  enter(run, run.unit.prismaNames);
  return writes;
}

function parameterNames({ node }: FunctionInUnit): (string | undefined)[] {
  return node.parameters.map(({ name }) =>
    ts.isIdentifier(name) ? name.text : undefined,
  );
}

function emitsOf(
  run: FunctionInUnit,
  events: readonly string[],
  sources: Sources,
): Emits {
  const emitted: string[] = [];
  const unreadableEmits: string[] = [];
  const entered = new Map<ts.Node, Set<string>>();

  const enter = (called: FunctionInUnit, emitter: string | undefined): void => {
    const known = entered.get(called.node) ?? new Set();
    if (emitter === undefined || known.has(emitter)) {
      return;
    }
    entered.set(called.node, known.add(emitter));
    visit(called.node, called.unit, emitter);
  };

  const visitCall = (
    call: ts.CallExpression,
    unit: Unit,
    emitter: string,
  ): void => {
    const isEmitter = (expression: ts.Expression): boolean => {
      const value = unwrapped(expression);
      return ts.isIdentifier(value) && value.text === emitter;
    };
    if (isEmitter(call.expression)) {
      const [name] = call.arguments;
      if (!name || !ts.isStringLiteralLike(name)) {
        unreadableEmits.push(locationOf(call, unit));
      } else if (events.includes(name.text)) {
        emitted.push(name.text);
      }
      return;
    }
    const called = sources.functionAt(call.expression, unit);
    if (!called) {
      return;
    }
    const names = parameterNames(called);
    call.arguments.forEach((argument, index) => {
      if (isEmitter(argument)) {
        enter(called, names[index]);
      }
    });
  };

  const visit = (node: ts.Node, unit: Unit, emitter: string): void => {
    if (ts.isCallExpression(node)) {
      visitCall(node, unit, emitter);
    }
    ts.forEachChild(node, (child) => visit(child, unit, emitter));
  };

  enter(run, parameterNames(run)[EMIT_PARAMETER]);
  return { emitted, unreadableEmits };
}

function propertyOf(
  definition: ts.ObjectLiteralExpression,
  name: string,
): ts.ObjectLiteralElementLike | undefined {
  return definition.properties.find(
    (property) =>
      property.name !== undefined &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === name,
  );
}

function valueOf(
  definition: ts.ObjectLiteralExpression,
  name: string,
): ts.Expression | null {
  const property = propertyOf(definition, name);
  if (property && ts.isShorthandPropertyAssignment(property)) {
    return property.name;
  }
  return property && ts.isPropertyAssignment(property)
    ? unwrapped(property.initializer)
    : null;
}

function runOf(
  definition: ts.ObjectLiteralExpression,
  unit: Unit,
  sources: Sources,
): FunctionInUnit | undefined {
  const property = propertyOf(definition, "run");
  if (property && ts.isMethodDeclaration(property)) {
    return { node: property, unit };
  }
  const value = valueOf(definition, "run");
  if (value === null) {
    return undefined;
  }
  return isInlineFunction(value)
    ? { node: value, unit }
    : sources.functionAt(value, unit);
}

function eventsOf(definition: ts.ObjectLiteralExpression): string[] {
  const value = valueOf(definition, "events");
  return value && ts.isArrayLiteralExpression(value)
    ? value.elements.filter(ts.isStringLiteralLike).map(({ text }) => text)
    : [];
}

function commandOf(
  call: ts.CallExpression,
  unit: Unit,
  sources: Sources,
): Command | null {
  const [definition] = call.arguments;
  if (!definition || !ts.isObjectLiteralExpression(definition)) {
    return null;
  }
  const key = valueOf(definition, "key");
  if (key === null || !ts.isStringLiteralLike(key)) {
    return null;
  }
  const events = eventsOf(definition);
  const run = runOf(definition, unit, sources);
  return {
    key: key.text,
    path: unit.path,
    location: locationOf(call, unit),
    events,
    run: run
      ? { writes: writesOf(run, sources), ...emitsOf(run, events, sources) }
      : null,
  };
}

function definerCallsIn(unit: Unit): ts.CallExpression[] {
  const isDefiner = (expression: ts.Expression): boolean => {
    const imported = ts.isIdentifier(expression)
      ? unit.imports.get(expression.text)
      : undefined;
    return (
      imported?.specifier === COMMAND_DEFINER_MODULE &&
      imported.name === COMMAND_DEFINER
    );
  };
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isDefiner(node.expression)) {
      calls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(unit.file);
  return calls;
}

function featureOf(key: string): string {
  return key.slice(0, key.indexOf("."));
}

function unreadableKeyProblem(location: string): string {
  return `a defineCommand call has no key this test can read (${location}). Pass an object literal with key as a string literal, such as "invoices.archive".`;
}

function undeclaredProblem(key: string, write: string, mode: Mode): string {
  const feature = featureOf(key);
  const wayOut =
    mode === "repository"
      ? `${GUARD_LIST} in ${GUARD_FILE}; a human approves the entry.`
      : `${PROJECT_FILE}.`;
  return `command ${key} writes with ${write} but declares no event. Declare one in src/features/${feature}/events.ts named ${feature}.<subject>-<past tense>, such as organizations.member-added, add it to the events section of src/features/${feature}/extension-points.json and to the command's events, then call emit("<name>", payload) after the write. If the write is not a domain change, add "${key}" with a reason to ${wayOut}`;
}

function commandProblems(command: Command, mode: Mode): string[] {
  const { key, path, location, events, run } = command;
  if (run === null) {
    return [
      `command ${key} has a run this test cannot read (${location}). Write run as a function in this file or import one from the same feature.`,
    ];
  }
  const [write] = run.writes;
  const [event] = events;
  const [unreadableEmit] = run.unreadableEmits;
  if (write === undefined || run.emitted.length > 0) {
    return [];
  }
  if (event === undefined) {
    return [undeclaredProblem(key, write, mode)];
  }
  if (unreadableEmit !== undefined) {
    return [
      `command ${key} emits an event whose name is not a string literal (${unreadableEmit}). Write the name as a string literal from events so this test can read it.`,
    ];
  }
  return [
    `command ${key} declares events ${events.join(", ")} but run never emits one. Call emit("${event}", payload) after the write in ${path}; a declared event that is never emitted reaches no subscriber.`,
  ];
}

function staleProblems(
  commands: readonly Command[],
  { exceptions, exceptionsLabel, installedFeatures }: CommandEventInput,
): string[] {
  return [...exceptions.keys()].flatMap((key) => {
    const stale = `${exceptionsLabel} entry ${key} is stale:`;
    const named = commands.filter((command) => command.key === key);
    const emitted = new Set(named.flatMap(({ run }) => run?.emitted ?? []));
    if (emitted.size > 0) {
      return [
        `${stale} the command emits ${[...emitted].join(", ")} now. Remove the entry.`,
      ];
    }
    return named.length === 0 && installedFeatures.has(featureOf(key))
      ? [`${stale} no command has this key. Remove the entry.`]
      : [];
  });
}

export function findCommandEventProblems(input: CommandEventInput): string[] {
  const sources = new Sources(input.files);
  const commands: Command[] = [];
  const unreadableKeys: string[] = [];
  for (const { path, source } of input.files) {
    const unit = source.includes(COMMAND_DEFINER) && sources.unit(path);
    if (!unit) {
      continue;
    }
    for (const call of definerCallsIn(unit)) {
      const command = commandOf(call, unit, sources);
      if (command) {
        commands.push(command);
      } else {
        unreadableKeys.push(unreadableKeyProblem(locationOf(call, unit)));
      }
    }
  }
  return [
    ...unreadableKeys,
    ...commands
      .filter(({ key }) => !input.exceptions.has(key))
      .flatMap((command) => commandProblems(command, input.mode)),
    ...staleProblems(commands, input),
  ];
}

function parsedJson(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
}

function exceptionProblem(key: string, reason: unknown): string | null {
  if (key.includes("*")) {
    return `${PROJECT_FILE}: "${key}" is not a command key; list each command`;
  }
  return typeof reason === "string" && reason.trim() !== ""
    ? null
    : `${PROJECT_FILE}: commandsWithoutEvents["${key}"] needs a reason`;
}

export function readProjectExceptions(
  source: string | null,
  mode: Mode,
): { exceptions: ReadonlyMap<string, string>; problems: string[] } {
  const exceptions = new Map<string, string>();
  if (source === null) {
    return { exceptions, problems: [] };
  }
  if (mode === "repository") {
    return {
      exceptions,
      problems: [
        `${PROJECT_FILE} is for projects; in the GatoJS repository add the entry to ${GUARD_LIST} with a reason`,
      ],
    };
  }
  const parsed = projectFileSchema.safeParse(parsedJson(source));
  if (!parsed.success) {
    return {
      exceptions,
      problems: [
        `${PROJECT_FILE} must be JSON like { "commandsWithoutEvents": { "<command key>": "<reason>" } }`,
      ],
    };
  }
  const problems: string[] = [];
  for (const [key, reason] of Object.entries(
    parsed.data.commandsWithoutEvents,
  )) {
    const problem = exceptionProblem(key, reason);
    if (problem === null) {
      exceptions.set(key, String(reason));
    } else {
      problems.push(problem);
    }
  }
  return { exceptions, problems };
}
