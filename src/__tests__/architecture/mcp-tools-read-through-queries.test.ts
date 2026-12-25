// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  resolvedPath,
  specifiersOf,
} from "../../../scripts/lib/architecture/import-specifiers";
import {
  listFiles,
  readRepoFile,
} from "../../../scripts/lib/architecture/repo-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const TOOL_FILE = /^src\/features\/[^/]+\/mcp-tools\.ts$/;
const PRISMA_PACKAGE = /^@prisma\//;
const PRISMA_SOURCE =
  /^src\/(shared\/lib\/prisma|generated\/prisma)(\/|\.[cm]?js$|$)/;

function reachesPrisma(file: string, specifier: string): boolean {
  return (
    PRISMA_PACKAGE.test(specifier) ||
    PRISMA_SOURCE.test(resolvedPath(file, specifier) ?? "")
  );
}

function findToolsThatImportPrisma(root: string): string[] {
  return listFiles(root, "src/features", (file) =>
    TOOL_FILE.test(file),
  ).flatMap((file) =>
    specifiersOf(file, readRepoFile(root, file))
      .filter((specifier) => reachesPrisma(file, specifier))
      .map(
        (specifier) =>
          `${file} imports ${specifier}; read through a function in services/queries`,
      ),
  );
}

let root: string;

function write(relative: string, content: string) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-tools-queries-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the check for tools that read the database themselves", () => {
  it("allows a tool that runs a query, and a query that imports Prisma", () => {
    write(
      "src/features/notes/mcp-tools.ts",
      'import { z } from "zod";\nimport { list } from "./services/queries/list-query";\nexport const mcpTools = { list, z };\n',
    );
    write(
      "src/features/notes/services/queries/list-query.ts",
      'import { prisma } from "@/shared/lib/prisma";\nexport const list = () => prisma.note.findMany();\n',
    );

    expect(findToolsThatImportPrisma(root)).toEqual([]);
  });

  it("allows a local file whose name only starts like Prisma", () => {
    write(
      "src/features/notes/mcp-tools.ts",
      'import { text } from "@/shared/lib/prisma-errors";\nexport const mcpTools = { text };\n',
    );

    expect(findToolsThatImportPrisma(root)).toEqual([]);
  });

  it.each([
    ['import { prisma } from "@/shared/lib/prisma";', "@/shared/lib/prisma"],
    [
      'import { prisma as db } from "../../shared/lib/prisma";',
      "../../shared/lib/prisma",
    ],
    [
      'import { prisma } from "@/shared/lib/prisma.ts";',
      "@/shared/lib/prisma.ts",
    ],
    ['import { PrismaClient } from "@prisma/client";', "@prisma/client"],
    [
      'import { PrismaClient } from "@/generated/prisma/client";',
      "@/generated/prisma/client",
    ],
    ['export { prisma } from "@/shared/lib/prisma";', "@/shared/lib/prisma"],
    [
      'const load = () => import("@/shared/lib/prisma");',
      "@/shared/lib/prisma",
    ],
    [
      "const load = () => import(`@/generated/prisma/client`);",
      "@/generated/prisma/client",
    ],
  ])("reports a module of the project with %s", (line, specifier) => {
    write(
      "src/features/notes/mcp-tools.ts",
      `${line}\nexport const mcpTools = {};\n`,
    );

    expect(findToolsThatImportPrisma(root)).toEqual([
      `src/features/notes/mcp-tools.ts imports ${specifier}; read through a function in services/queries`,
    ]);
  });
});

describe("the tools in this repository", () => {
  it("do not import Prisma", () => {
    expect(findToolsThatImportPrisma(repoRoot)).toEqual([]);
  });
});
