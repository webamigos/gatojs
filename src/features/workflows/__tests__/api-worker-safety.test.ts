// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findWorkerGraphViolations } from "../../../../scripts/lib/architecture/worker-graph";

const source = path.resolve(import.meta.dirname, "../../..");
const FEATURES = "features";

const repo = path.resolve(source, "..");
const RESOLVE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

let root: string;

function runtimeSpecifiers(file: string): string[] {
  const sourceFile = ts.createSourceFile(
    file,
    fs.readFileSync(path.join(repo, file), "utf8"),
    ts.ScriptTarget.Latest,
    false,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    const isRuntimeImport =
      ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly;
    const isRuntimeExport =
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier !== undefined;
    if (
      (isRuntimeImport || isRuntimeExport) &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
}

function sourceOf(file: string, specifier: string): string | undefined {
  let base: string;
  if (specifier.startsWith("@/")) {
    base = `src/${specifier.slice(2)}`;
  } else if (specifier.startsWith("./") || specifier.startsWith("../")) {
    base = path.posix.join(path.posix.dirname(file), specifier);
  } else {
    return undefined;
  }
  return [base, ...RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`)].find(
    (candidate) =>
      /\.tsx?$/.test(candidate) &&
      fs.existsSync(path.join(repo, candidate)) &&
      fs.statSync(path.join(repo, candidate)).isFile(),
  );
}

function importGraphOf(start: string): { files: string[]; packages: string[] } {
  const files = new Set([start]);
  const packages = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    for (const specifier of runtimeSpecifiers(file)) {
      const target = sourceOf(file, specifier);
      if (target === undefined) {
        packages.add(specifier);
      } else if (!files.has(target)) {
        files.add(target);
        queue.push(target);
      }
    }
  }
  return { files: [...files], packages: [...packages] };
}

function isNextIntl(specifier: string): boolean {
  return specifier === "next-intl" || specifier.startsWith("next-intl/");
}

function link(entry: string): void {
  fs.symlinkSync(path.join(source, entry), path.join(root, "src", entry));
}

function workerFileImporting(specifier: string): void {
  const feature = path.join(root, "src", FEATURES, "workflows-probe");
  fs.mkdirSync(feature);
  fs.writeFileSync(
    path.join(feature, "jobs.ts"),
    `import * as imported from "${specifier}";\nexport const jobs = { imported };\n`,
  );
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "workflows-api-"));
  fs.mkdirSync(path.join(root, "src", FEATURES), { recursive: true });
  fs.readdirSync(source)
    .filter((entry) => entry !== FEATURES)
    .forEach(link);
  fs.readdirSync(path.join(source, FEATURES)).forEach((feature) =>
    link(path.join(FEATURES, feature)),
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("a worker file that imports the workflows API", () => {
  it("reaches nothing from Next or React", () => {
    expect(fs.existsSync(path.join(source, "features/workflows/api.ts"))).toBe(
      true,
    );
    workerFileImporting("@/features/workflows/api");

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows-probe/"),
      ),
    ).toEqual([]);
  });

  it("reaches nothing from Next or React through the waiting records", () => {
    expect(
      fs.existsSync(
        path.join(source, "features/workflows/services/waiting-records.ts"),
      ),
    ).toBe(true);
    workerFileImporting("@/features/workflows/services/waiting-records");

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows-probe/"),
      ),
    ).toEqual([]);
  });

  it("reaches nothing from Next or React through the import of a history", () => {
    expect(
      fs.existsSync(path.join(source, "features/workflows/import.ts")),
    ).toBe(true);
    workerFileImporting("@/features/workflows/import");

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows-probe/"),
      ),
    ).toEqual([]);
  });

  it("reaches nothing from Next or React through the seed entry", () => {
    expect(fs.existsSync(path.join(source, "features/workflows/seed.ts"))).toBe(
      true,
    );
    workerFileImporting("@/features/workflows/seed");

    expect(
      findWorkerGraphViolations(root).filter((line) =>
        line.startsWith("src/features/workflows-probe/"),
      ),
    ).toEqual([]);
  });

  it("would be reported if it reached next-intl", () => {
    workerFileImporting("@/shared/lib/commands/command-errors");

    expect(findWorkerGraphViolations(root)).toContain(
      "src/features/workflows-probe/jobs.ts reaches next-intl/server via src/features/workflows-probe/jobs.ts → src/shared/lib/commands/command-errors.ts",
    );
  });
});

describe("the import graph of the seed entry", () => {
  it("reaches seedTransition without server-only or next-intl, which tsx cannot load", () => {
    expect(fs.existsSync(path.join(source, "features/workflows/seed.ts"))).toBe(
      true,
    );
    const { files, packages } = importGraphOf("src/features/workflows/seed.ts");

    expect(files).toContain(
      "src/features/workflows/services/seed-transition.ts",
    );
    expect(packages).not.toContain("server-only");
    expect(packages.filter(isNextIntl)).toEqual([]);
  });

  it("would show server-only and next-intl in the graph of the available transitions", () => {
    const { packages } = importGraphOf(
      "src/features/workflows/services/available-transitions.ts",
    );

    expect(packages).toContain("server-only");
    expect(packages.filter(isNextIntl)).not.toEqual([]);
  });
});
