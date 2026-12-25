// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  resolvedPath,
  specifiersOf,
} from "../../../scripts/lib/architecture/import-specifiers";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";
import {
  memberName,
  USER_WRITE_METHODS,
} from "../../../scripts/lib/architecture/user-writes";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const TOOL_FILE = /^src\/features\/[^/]+\/mcp-tools\.ts$/;
const COMMAND_FILE = /\/services\/commands\//;
const SOURCE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];
const PRISMA_FILE = "src/shared/lib/prisma.ts";
const CLIENT_NAMES: ReadonlySet<string> = new Set(["prisma", "authPrisma"]);
const RAW_WRITES: ReadonlySet<string> = new Set([
  "$executeRaw",
  "$executeRawUnsafe",
]);
const MODEL_WRITES: ReadonlySet<string> = new Set([
  ...USER_WRITE_METHODS,
  "updateManyAndReturn",
]);

function sourceOf(file: string, source: string): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
}

function isServerActionFile(root: string, file: string): boolean {
  const [first] = sourceOf(file, readRepoFile(root, file)).statements;
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === "use server"
  );
}

function localImportsOf(root: string, file: string): string[] {
  return specifiersOf(file, readRepoFile(root, file)).flatMap((specifier) => {
    const target = resolvedPath(file, specifier);
    const found = SOURCE_SUFFIXES.map((suffix) => `${target}${suffix}`).find(
      (candidate) => fs.existsSync(path.join(root, candidate)),
    );
    return target === null || found === undefined ? [] : [found];
  });
}

function chainsFrom(root: string, toolFile: string): string[][] {
  return localImportsOf(root, toolFile).flatMap((direct) => [
    [toolFile, direct],
    ...localImportsOf(root, direct).map((next) => [toolFile, direct, next]),
  ]);
}

function toolFiles(root: string): string[] {
  return listFiles(root, "src/features", (file) => TOOL_FILE.test(file));
}

function findToolsThatReachCommands(root: string): string[] {
  return toolFiles(root)
    .flatMap((toolFile) => chainsFrom(root, toolFile))
    .filter((chain) => {
      const target = chain.at(-1) ?? "";
      return COMMAND_FILE.test(target) || isServerActionFile(root, target);
    })
    .map((chain) => chain.join(" -> "));
}

function clientNamesIn(file: ts.SourceFile): Set<string> {
  const names = new Set(CLIENT_NAMES);
  const visit = (node: ts.Node) => {
    if (
      ts.isImportSpecifier(node) &&
      CLIENT_NAMES.has((node.propertyName ?? node.name).text)
    ) {
      names.add(node.name.text);
    }
    if (
      ts.isCallExpression(node) &&
      memberName(node.expression) === "$transaction"
    ) {
      const [callback] = node.arguments;
      const parameter =
        callback !== undefined && ts.isArrowFunction(callback)
          ? callback.parameters[0]?.name
          : undefined;
      if (parameter !== undefined && ts.isIdentifier(parameter)) {
        names.add(parameter.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

function rootOf(node: ts.Expression): ts.Expression {
  return ts.isPropertyAccessExpression(node) ||
    ts.isElementAccessExpression(node)
    ? rootOf(node.expression)
    : node;
}

function databaseWritesIn(root: string, repoPath: string): string[] {
  const file = sourceOf(repoPath, readRepoFile(root, repoPath));
  const clients = clientNamesIn(file);
  const writes: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAccessExpression(node) ||
      ts.isElementAccessExpression(node)
    ) {
      const method = memberName(node) ?? "";
      const client = rootOf(node);
      if (
        (MODEL_WRITES.has(method) || RAW_WRITES.has(method)) &&
        ts.isIdentifier(client) &&
        clients.has(client.text)
      ) {
        writes.push(`${repoPath} calls ${method}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return writes;
}

function findToolsThatWrite(root: string): string[] {
  const reached = toolFiles(root).flatMap((toolFile) => [
    toolFile,
    ...chainsFrom(root, toolFile).map((chain) => chain.at(-1) ?? toolFile),
  ]);
  return [...new Set(reached)]
    .filter((file) => file !== PRISMA_FILE)
    .flatMap((file) => databaseWritesIn(root, file));
}

const TOOLS = "src/features/x/mcp-tools.ts";
const QUERY = "src/features/x/services/queries/list-query.ts";
const COMMAND = "src/features/x/services/commands/delete-command.ts";

let root: string;

function write(relative: string, content: string) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-tools-only-read-"));
  write(COMMAND, '"use server";\nexport async function remove() {}\n');
  write(
    QUERY,
    'import { prisma } from "@/shared/lib/prisma";\nexport const list = () => prisma.file.findMany();\n',
  );
  write(
    TOOLS,
    'import { list } from "./services/queries/list-query";\nexport const mcpTools = { list };\n',
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the check for tools that reach a command", () => {
  it("allows a tool that runs a query", () => {
    expect(findToolsThatReachCommands(root)).toEqual([]);
  });

  it.each([
    'import { remove } from "./services/commands/delete-command";',
    'import { remove } from "@/features/x/services/commands/delete-command";',
    'export { remove } from "./services/commands/delete-command";',
    'const remove = () => import("./services/commands/delete-command");',
  ])("reports %s", (line) => {
    write(TOOLS, `${line}\nexport const mcpTools = {};\n`);

    expect(findToolsThatReachCommands(root)).toEqual([
      "src/features/x/mcp-tools.ts -> src/features/x/services/commands/delete-command.ts",
    ]);
  });

  it("reports a command behind one local file", () => {
    write(
      QUERY,
      'export { remove as list } from "../commands/delete-command";',
    );

    expect(findToolsThatReachCommands(root)).toEqual([
      "src/features/x/mcp-tools.ts -> src/features/x/services/queries/list-query.ts -> src/features/x/services/commands/delete-command.ts",
    ]);
  });

  it("reports a file in services/commands without the directive, and a server action elsewhere", () => {
    write(COMMAND, "export async function remove() {}\n");
    write(
      "src/features/x/lib/action.ts",
      '"use server";\nexport async function act() {}\n',
    );
    write(
      TOOLS,
      'import { remove } from "./services/commands/delete-command";\nimport { act } from "./lib/action";\nexport const mcpTools = { remove, act };\n',
    );

    expect(findToolsThatReachCommands(root)).toEqual([
      "src/features/x/mcp-tools.ts -> src/features/x/services/commands/delete-command.ts",
      "src/features/x/mcp-tools.ts -> src/features/x/lib/action.ts",
    ]);
  });
});

describe("the check for tools that write", () => {
  it("allows a query that reads", () => {
    expect(findToolsThatWrite(root)).toEqual([]);
  });

  it.each([
    ["prisma.file.update({})", "update"],
    ["prisma.file.deleteMany()", "deleteMany"],
    ["prisma.$executeRaw`DELETE FROM files`", "$executeRaw"],
    ["prisma.$transaction((tx) => tx.file.create({}))", "create"],
  ])("reports a query with %s", (call, method) => {
    write(
      QUERY,
      `import { prisma } from "@/shared/lib/prisma";\nexport const list = () => ${call};\n`,
    );

    expect(findToolsThatWrite(root)).toEqual([
      `src/features/x/services/queries/list-query.ts calls ${method}`,
    ]);
  });

  it("reports a client under another name, behind one local file", () => {
    write(QUERY, 'export { save as list } from "../save";\n');
    write(
      "src/features/x/services/save.ts",
      'import { prisma as db } from "@/shared/lib/prisma";\nexport const save = () => db.file.upsert({});\n',
    );

    expect(findToolsThatWrite(root)).toEqual([
      "src/features/x/services/save.ts calls upsert",
    ]);
  });
});

describe("the tools in this repository", () => {
  it("include the list of members, so the checks have something to read", () => {
    expect(toolFiles(repoRoot)).toContain(
      "src/features/organizations/mcp-tools.ts",
    );
  });

  it("reach no command and no server action", () => {
    expect(findToolsThatReachCommands(repoRoot)).toEqual([]);
  });

  it("do not write to the database", () => {
    expect(findToolsThatWrite(repoRoot)).toEqual([]);
  });
});
