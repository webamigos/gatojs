import ts from "typescript";
import { globToRegExp } from "./glob";
import { listFiles, readRepoFile } from "./repo-files";

export const USER_WRITE_METHODS = [
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "upsert",
  "delete",
  "deleteMany",
] as const;

export const USER_WRITE_OWNERS = [
  "src/features/users/**",
  "src/features/auth/**",
  "src/shared/lib/auth/**",
  "scripts/admin-*.ts",
  "scripts/lib/admin-*.ts",
] as const;

export interface UserWrite {
  method: string;
  line: number;
}

const WRITE_METHODS: ReadonlySet<string> = new Set(USER_WRITE_METHODS);
const OWNER_PATTERNS = USER_WRITE_OWNERS.map(globToRegExp);
const CLIENT_NAME = "prisma";
const TRANSACTION_CLIENT_NAME = "tx";
const TRANSACTION_METHOD = "$transaction";
const USER_DELEGATE = "user";
const SCANNED_DIRECTORIES = ["src", "scripts", "prisma"];
const SCANNED_EXTENSIONS = [".ts", ".tsx", ".mts", ".mjs"];
const SKIPPED_PREFIXES = ["src/test/", "e2e/", "src/generated/"];
const SKIPPED_FILE = /\.(test|spec)\.[^/]+$/;

export function memberName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  return undefined;
}

function collectClientNames(file: ts.SourceFile): Set<string> {
  const names = new Set([CLIENT_NAME, TRANSACTION_CLIENT_NAME]);
  const initializers: [string, string][] = [];

  const visit = (node: ts.Node) => {
    if (ts.isImportSpecifier(node)) {
      const imported = (node.propertyName ?? node.name).text;
      if (imported === CLIENT_NAME) {
        names.add(node.name.text);
      }
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isIdentifier(node.initializer)
    ) {
      initializers.push([node.name.text, node.initializer.text]);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);

  let grew = true;
  while (grew) {
    grew = false;
    for (const [alias, source] of initializers) {
      if (names.has(source) && !names.has(alias)) {
        names.add(alias);
        grew = true;
      }
    }
  }
  return names;
}

function addTransactionParameters(
  file: ts.SourceFile,
  names: Set<string>,
): void {
  let grew = true;
  while (grew) {
    grew = false;
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        memberName(node.expression) === TRANSACTION_METHOD &&
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        names.has(node.expression.expression.text)
      ) {
        const callback = node.arguments[0];
        const parameter =
          callback &&
          (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
            ? callback.parameters[0]
            : undefined;
        if (
          parameter &&
          ts.isIdentifier(parameter.name) &&
          !names.has(parameter.name.text)
        ) {
          names.add(parameter.name.text);
          grew = true;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
}

export function findUserWrites(
  source: string,
  fileName = "source.tsx",
): UserWrite[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const clients = collectClientNames(file);
  addTransactionParameters(file, clients);

  const writes: UserWrite[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const method = memberName(node.expression);
      const callee = node.expression;
      if (
        method !== undefined &&
        WRITE_METHODS.has(method) &&
        (ts.isPropertyAccessExpression(callee) ||
          ts.isElementAccessExpression(callee)) &&
        memberName(callee.expression) === USER_DELEGATE
      ) {
        const delegate = callee.expression as
          ts.PropertyAccessExpression | ts.ElementAccessExpression;
        if (
          ts.isIdentifier(delegate.expression) &&
          clients.has(delegate.expression.text)
        ) {
          const { line } = file.getLineAndCharacterOfPosition(
            node.getStart(file),
          );
          writes.push({ method, line: line + 1 });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return writes;
}

export function isUserWriteOwner(repoPath: string): boolean {
  return OWNER_PATTERNS.some((pattern) => pattern.test(repoPath));
}

function isScannedSource(repoPath: string): boolean {
  return (
    SCANNED_EXTENSIONS.some((extension) => repoPath.endsWith(extension)) &&
    !SKIPPED_FILE.test(repoPath) &&
    !repoPath.split("/").includes("__tests__") &&
    !SKIPPED_PREFIXES.some((prefix) => repoPath.startsWith(prefix))
  );
}

export function findUserWriteSites(root: string): string[] {
  const files = SCANNED_DIRECTORIES.flatMap((directory) =>
    listFiles(root, directory, isScannedSource),
  ).sort();
  return files.flatMap((file) =>
    findUserWrites(readRepoFile(root, file), file).map(
      ({ method, line }) => `${file}:${line} user.${method}`,
    ),
  );
}

export function findForbiddenUserWrites(root: string): string[] {
  return findUserWriteSites(root).filter(
    (site) => !isUserWriteOwner(site.slice(0, site.lastIndexOf(":"))),
  );
}
