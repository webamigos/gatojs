import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FIXTURE = fileURLToPath(
  new URL("./fixtures/reports-module/", import.meta.url),
);
const FEATURE = path.join(FIXTURE, "src/features/reports");
const TEST_FILE = /(__tests__|\.test\.)/;
const FEATURE_IMPORT = /["'](@\/features\/[^"']+)["']/g;

type Manifest = {
  name: string;
  requires: string[];
  files: string[];
};

function manifest(): Manifest {
  return JSON.parse(
    readFileSync(path.join(FIXTURE, "manifest.json"), "utf8"),
  ) as Manifest;
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function featureImports(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(FEATURE_IMPORT)].map(
    (match) => match[1]!,
  );
}

function isTestFile(file: string): boolean {
  return TEST_FILE.test(path.relative(FEATURE, file));
}

function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

describe("reports fixture module", () => {
  it("is the project module reports", () => {
    expect(manifest().name).toBe("reports");
  });

  it("requires storage only, not uploads", () => {
    expect(manifest().requires).toEqual(["storage"]);
  });

  it("owns src/features/reports/**", () => {
    expect(manifest().files).toContain("src/features/reports/**");
  });

  it("has the report-files service and its test", () => {
    expect(existsSync(path.join(FEATURE, "services/report-files.ts"))).toBe(
      true,
    );
    expect(
      existsSync(path.join(FEATURE, "__tests__/report-files.test.ts")),
    ).toBe(true);
  });

  it("reaches other features from its code only through @/features/storage/api", () => {
    const imports = sortedUnique(
      sourceFiles(FEATURE)
        .filter((file) => !isTestFile(file))
        .flatMap(featureImports)
        .filter((specifier) => !specifier.startsWith("@/features/reports/")),
    );

    expect(imports).toEqual(["@/features/storage/api"]);
  });

  it("reaches other features from its tests only through the storage api and testing entry points", () => {
    const imports = sortedUnique(
      sourceFiles(FEATURE)
        .filter(isTestFile)
        .flatMap(featureImports)
        .filter((specifier) => !specifier.startsWith("@/features/reports/")),
    );

    expect(imports).toEqual([
      "@/features/storage/api",
      "@/features/storage/testing",
    ]);
  });
});
