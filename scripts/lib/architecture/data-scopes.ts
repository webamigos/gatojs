import ts from "typescript";
import { z } from "zod";
import { boundNames, parse, propertyName } from "./module-entry-points";
import {
  modelsReadAt,
  namesThatReach,
  readPrismaModels,
  readQueryFile,
  type PrismaModels,
} from "./prisma-queries";
import {
  applyProjectExceptions,
  type Finding,
  readProjectFile,
} from "./project-exceptions";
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

interface ModelDefinition {
  model: string;
  name: string;
  path: string;
}

interface SourceUnit {
  path: string;
  sourceFile: ts.SourceFile;
  imports: ReadonlyMap<string, ImportedValue>;
}

interface ModelUse {
  used: Set<string>;
  scoped: Set<string>;
}

interface Definitions {
  scopes: readonly ModelDefinition[];
  runnable: readonly ModelDefinition[];
}

const PROJECT_FILE = "data-scope.project.json";
const PROJECT_SECTION = "withoutDataScope";
const MALFORMED = `${PROJECT_FILE} must be JSON like { "${PROJECT_SECTION}": { "<path>#<function>": "<reason>" } }`;

const SCOPE_FACTORIES = ["defineDataScope"];
const RUNNABLE_FACTORIES = ["defineWorkflow", "defineArchive"];
const RUNNERS = [
  "runTransition",
  "runArchive",
  "runRestore",
  "getStatusHistoryQuery",
];
const HISTORY_COMPONENT = "StatusHistory";
const HISTORY_WORKFLOW = "workflow";
const SCOPE_METHODS = ["where", "every", "assertVisible"];
const MODULE_LEVEL = "<module>";
const MODULE_SUFFIX = /(\/index)?\.tsx?$/;

const UPLOADS = "src/features/uploads/services";

export const DATA_SCOPE_EXCEPTIONS: Readonly<Record<string, string>> = {
  [`${UPLOADS}/save-upload.ts#refusalBeforeWrite`]:
    "Checks that the id chosen by server code is free in the organization. It selects the id only and answers uploads.exists.",
  [`${UPLOADS}/store-upload.ts#isRecorded`]:
    "Looks for the row that this same call has just written, after a commit without an answer. It returns a boolean.",
  [`${UPLOADS}/delete-upload.ts#deleteRow`]:
    "Part of deleteUpload, which server code calls also from a job or for an API key, without a person. It checks the organization, and the caller decides who may delete.",
  [`${UPLOADS}/commands/upload-commands.ts#deleteUpload`]:
    "The permission uploads.delete-others decides, not the scope. A person who has it without uploads.view-all can delete a file by its id, and a member learns that a file with a known id exists. No data of the file is returned.",
  [`${UPLOADS}/open-upload.ts#openUpload`]:
    "Server code calls it also from a job or for an API key, without a person. It checks the organization, and the caller checks the record that owns the file first (D15).",
  [`${UPLOADS}/read-upload.ts#readUploadForDownload`]:
    "The link of a file checks the organization only, and a public file has no session (D15). A project with secret files serves them through its own route.",
  [`${UPLOADS}/jobs/delete-orphaned-uploads.ts#findOrphanKeysInNamespace`]:
    "The cleanup job has no person. It must know the key of every file of the organization, or it would delete a file that is in use.",
};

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

function unitsWith(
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

function originalName({ imports }: SourceUnit, node: ts.Node): string {
  return ts.isIdentifier(node)
    ? (imports.get(node.text)?.name ?? node.text)
    : (memberName(node) ?? "");
}

function definedModel({ arguments: [options] }: ts.CallExpression): string[] {
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return [];
  }
  return options.properties.flatMap((property) =>
    ts.isPropertyAssignment(property) &&
    propertyName(property.name) === "model" &&
    ts.isStringLiteralLike(property.initializer)
      ? [property.initializer.text]
      : [],
  );
}

function variableNameOf(node: ts.Node): string {
  if (ts.isSourceFile(node)) {
    return DEFAULT_EXPORT;
  }
  return ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
    ? node.name.text
    : variableNameOf(node.parent);
}

function findDefinitions(
  files: readonly DataScopeSource[],
  factories: readonly string[],
): ModelDefinition[] {
  return unitsWith(files, factories).flatMap((unit) => {
    const found: ModelDefinition[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        factories.includes(originalName(unit, node.expression))
      ) {
        for (const model of definedModel(node)) {
          found.push({ model, name: variableNameOf(node), path: unit.path });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(unit.sourceFile);
    return found;
  });
}

export function findDataScopes(
  files: readonly DataScopeSource[],
): ModelDefinition[] {
  return findDefinitions(files, SCOPE_FACTORIES);
}

// WHY: a module can hand on a definition from its api.ts, so a path that is not the one of the
// definition leaves the name to decide.
function modelsNamed(
  { imports, path }: SourceUnit,
  node: ts.Node | undefined,
  definitions: readonly ModelDefinition[],
): Set<string> {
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

function modelScopedAt(
  unit: SourceUnit,
  node: ts.Node,
  scopes: readonly ModelDefinition[],
): string | undefined {
  if (!ts.isCallExpression(node)) {
    return undefined;
  }
  const { expression } = node;
  if (
    !ts.isPropertyAccessExpression(expression) ||
    !SCOPE_METHODS.includes(expression.name.text)
  ) {
    return undefined;
  }
  const models = [...modelsNamed(unit, expression.expression, scopes)];
  return models.length === 1 ? models[0] : undefined;
}

function shownWorkflow(node: ts.JsxOpeningLikeElement): ts.Node | undefined {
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
): Iterable<string> {
  if (ts.isCallExpression(node)) {
    return RUNNERS.includes(originalName(unit, node.expression))
      ? modelsNamed(unit, node.arguments[0], runnable)
      : [];
  }
  return (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
    originalName(unit, node.tagName) === HISTORY_COMPONENT
    ? modelsNamed(unit, shownWorkflow(node), runnable)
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

function usesByOwner(
  unit: SourceUnit,
  { scopes, runnable }: Definitions,
  models: PrismaModels,
): Map<ts.Node, ModelUse> {
  const queries = readQueryFile(unit.sourceFile, models);
  const uses = new Map<ts.Node, ModelUse>();
  const visit = (node: ts.Node, outer: ts.Node | undefined) => {
    const owner = outer ?? (ownName(node) === undefined ? undefined : node);
    const key = owner ?? unit.sourceFile;
    const use = uses.get(key) ?? { used: new Set(), scoped: new Set() };
    uses.set(key, use);
    for (const model of [
      ...modelsReadAt(queries, node),
      ...modelsRunAt(unit, node, runnable),
    ]) {
      use.used.add(model);
    }
    const scoped = modelScopedAt(unit, node, scopes);
    if (scoped !== undefined) {
      use.scoped.add(scoped);
    }
    ts.forEachChild(node, (child) => visit(child, owner));
  };
  visit(unit.sourceFile, undefined);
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
  const definitions = {
    scopes,
    runnable: findDefinitions(files, RUNNABLE_FACTORIES),
  };
  const texts = [
    ...namesThatReach(models, new Set(scopeOf.keys())),
    ...RUNNERS,
    HISTORY_COMPONENT,
  ];
  const findings = unitsWith(files, texts).flatMap((unit) =>
    [...usesByOwner(unit, definitions, models)].flatMap(
      ([owner, { used, scoped }]) => {
        const key = `${unit.path}#${ownName(owner) ?? MODULE_LEVEL}`;
        return [...used]
          .filter((model) => !scoped.has(model))
          .flatMap((model) => scopeOf.get(model) ?? [])
          .map((scope) => findingOf(key, scope));
      },
    ),
  );
  return [
    ...new Map(findings.map((finding) => [finding.message, finding])).values(),
  ];
}

const projectFileSchema = z.strictObject({
  [PROJECT_SECTION]: z.record(z.string(), z.string()).default({}),
});

export function readDataScopeExceptions(source: string | null): {
  exceptions: ReadonlyMap<string, string>;
  problems: string[];
} {
  const projectFile = readProjectFile(projectFileSchema, source);
  return projectFile === null
    ? { exceptions: new Map(), problems: [MALFORMED] }
    : {
        exceptions: new Map(Object.entries(projectFile[PROJECT_SECTION])),
        problems: [],
      };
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
  return applyProjectExceptions(
    `${PROJECT_FILE}: ${PROJECT_SECTION}`,
    findUnscopedUses(files, prismaSchema).filter(
      ({ key }) => !Object.hasOwn(shippedExceptions, key),
    ),
    exceptions,
  );
}
