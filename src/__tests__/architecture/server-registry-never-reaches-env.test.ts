// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { resolvedPath } from "../../../scripts/lib/architecture/import-specifiers";
import { readRepoFile } from "../../../scripts/lib/architecture/repo-files";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const REGISTRY = "src/server-registry.generated.ts";
const ENV = "src/env.ts";
const STORAGE_ATTACHMENTS = "src/features/storage/mail-attachments.ts";
// WHY: core-reads-the-server-registry.test.ts requires these imports, and the files use the registry
// only inside functions, after it has loaded. An import of env.ts is still reported for them.
const LAZY_REGISTRY_READERS = [
  "src/shared/lib/audit.ts",
  "src/shared/lib/commands/run-command.ts",
  "src/shared/lib/events/emit-event.ts",
  "src/shared/lib/modules/setup.ts",
];
const RESOLVE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

type ReadSource = (file: string) => string | null;

function hasOnlyTypeNames(
  names: ts.NamedImportBindings | ts.NamedExportBindings | undefined,
): boolean {
  return (
    names !== undefined &&
    (ts.isNamedImports(names) || ts.isNamedExports(names)) &&
    names.elements.length > 0 &&
    names.elements.every((element) => element.isTypeOnly)
  );
}

function loadsNoCode(
  statement: ts.ImportDeclaration | ts.ExportDeclaration,
): boolean {
  if (ts.isExportDeclaration(statement)) {
    return statement.isTypeOnly || hasOnlyTypeNames(statement.exportClause);
  }
  const clause = statement.importClause;
  return (
    clause !== undefined &&
    (clause.isTypeOnly ||
      (clause.name === undefined && hasOnlyTypeNames(clause.namedBindings)))
  );
}

function staticSpecifiers(file: string, source: string): string[] {
  return ts
    .createSourceFile(file, source, ts.ScriptTarget.Latest, false)
    .statements.flatMap((statement) =>
      (ts.isImportDeclaration(statement) ||
        ts.isExportDeclaration(statement)) &&
      statement.moduleSpecifier !== undefined &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      !loadsNoCode(statement)
        ? [statement.moduleSpecifier.text]
        : [],
    );
}

function walkFromRegistry(read: ReadSource): {
  visited: string[];
  cycles: string[];
} {
  const chains = new Map<string, string[]>([[REGISTRY, [REGISTRY]]]);
  const cycles: string[] = [];
  for (const [file, chain] of chains) {
    for (const specifier of staticSpecifiers(file, read(file) ?? "")) {
      const base = resolvedPath(file, specifier);
      const target = RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`).find(
        (candidate) => read(candidate) !== null,
      );
      if (target === REGISTRY && LAZY_REGISTRY_READERS.includes(file)) {
        continue;
      }
      if (target === ENV || target === REGISTRY) {
        cycles.push([...chain, target].join(" -> "));
      } else if (target !== undefined && !chains.has(target)) {
        chains.set(target, [...chain, target]);
      }
    }
  }
  return { visited: [...chains.keys()], cycles };
}

function walkFixture(files: Record<string, string>) {
  return walkFromRegistry((file) => files[file] ?? null);
}

const readFromRepo: ReadSource = (file) =>
  fs.existsSync(path.join(repoRoot, file))
    ? readRepoFile(repoRoot, file)
    : null;

describe("the walk over static imports", () => {
  it("reports the whole chain to env through an alias, a relative import, a re-export and an index file", () => {
    expect(
      walkFixture({
        [REGISTRY]: 'import { source } from "@/features/x/source";',
        "src/features/x/source.ts": 'export { source } from "./lib";',
        "src/features/x/lib/index.ts": 'export * from "../token";',
        "src/features/x/token.ts": 'import { env } from "@/env";',
        [ENV]: 'export { env } from "@/server-registry.generated";',
      }).cycles,
    ).toEqual([
      "src/server-registry.generated.ts -> src/features/x/source.ts -> src/features/x/lib/index.ts -> src/features/x/token.ts -> src/env.ts",
    ]);
  });

  it("reports a chain back to the registry itself", () => {
    expect(
      walkFixture({
        [REGISTRY]: 'import "@/features/x/source";',
        "src/features/x/source.ts":
          'import { modules } from "@/server-registry.generated";',
      }).cycles,
    ).toEqual([
      "src/server-registry.generated.ts -> src/features/x/source.ts -> src/server-registry.generated.ts",
    ]);
  });

  it("accepts the registry but not env in a core file that reads the registry lazily", () => {
    expect(
      walkFixture({
        [REGISTRY]: 'import "@/shared/lib/audit";',
        "src/shared/lib/audit.ts":
          'import { auditSinks } from "@/server-registry.generated";\nimport { env } from "@/env";',
        [ENV]: "",
      }).cycles,
    ).toEqual([
      "src/server-registry.generated.ts -> src/shared/lib/audit.ts -> src/env.ts",
    ]);
  });

  it("reports every file that imports env, not only the first one", () => {
    expect(
      walkFixture({
        [REGISTRY]: 'import "@/a";\nimport "@/b";',
        "src/a.ts": 'import { env } from "@/env";',
        "src/b.ts": 'import { env } from "./env";',
        [ENV]: "",
      }).cycles,
    ).toEqual([
      "src/server-registry.generated.ts -> src/a.ts -> src/env.ts",
      "src/server-registry.generated.ts -> src/b.ts -> src/env.ts",
    ]);
  });

  it.each([
    'import { type CoreEnv, env } from "@/env";',
    'import env, { type CoreEnv } from "@/env";',
    'import * as env from "@/env";',
    'import "@/env";',
    'export { type CoreEnv, env } from "@/env";',
    'export * as env from "@/env";',
  ])("follows %s", (statement) => {
    expect(walkFixture({ [REGISTRY]: statement, [ENV]: "" }).cycles).toEqual([
      "src/server-registry.generated.ts -> src/env.ts",
    ]);
  });

  it.each([
    'import type { CoreEnv } from "@/env";',
    'import { type CoreEnv } from "@/env";',
    'export type { CoreEnv } from "@/env";',
    'export { type CoreEnv } from "@/env";',
    'export const load = async () => (await import("@/env")).env;',
  ])("does not follow %s", (statement) => {
    expect(walkFixture({ [REGISTRY]: statement, [ENV]: "" }).cycles).toEqual(
      [],
    );
  });
});

describe("server-registry.generated.ts", () => {
  const { visited, cycles } = walkFromRegistry(readFromRepo);

  it("is walked into the modules it registers", () => {
    expect(visited).toContain("src/features/organizations/subscribers.ts");
    expect(visited).toContain("src/shared/lib/modules/gato-config.ts");
  });

  it.runIf(fs.existsSync(path.join(repoRoot, STORAGE_ATTACHMENTS)))(
    "is walked into the storage module when the project has it",
    () => {
      expect(visited).toContain("src/features/storage/mail-attachments.ts");
    },
  );

  it("reaches neither env.ts nor, outside the lazy core readers, itself through static imports", () => {
    expect(
      cycles,
      `env.ts re-exports the registry, so these static imports close a cycle; load @/env with a dynamic import inside a function:\n${cycles.join("\n")}`,
    ).toEqual([]);
  });
});
