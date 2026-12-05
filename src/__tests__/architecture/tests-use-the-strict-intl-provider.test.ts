import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const repositoryRoot = resolve(import.meta.dirname, "../../..");
const BARE_PROVIDER = /\bNextIntlClientProvider\b/;
const SCANNED_ROOTS = ["src", "scripts"];
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".next", ".stryker-tmp"]);

const ALLOWED_FILES = [
  "src/test/intl.tsx",
  "src/__tests__/architecture/tests-use-the-strict-intl-provider.test.ts",
];

function isTestSupportFile(path: string): boolean {
  return (
    /\.test\.tsx?$/.test(path) ||
    /(^|\/)__tests__\/.*\.tsx?$/.test(path) ||
    /^src\/test\/.*\.tsx?$/.test(path)
  );
}

function listFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED_DIRECTORIES.has(entry.name)) {
      return [];
    }
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

function filesUsingTheBareProvider(
  root: string,
  scannedRoots: readonly string[],
  allowedFiles: readonly string[],
): string[] {
  return scannedRoots
    .flatMap((scanned) => listFiles(join(root, scanned)))
    .map((file) => relative(root, file).split("\\").join("/"))
    .filter((file) => isTestSupportFile(file))
    .filter((file) => !allowedFiles.includes(file))
    .filter((file) =>
      BARE_PROVIDER.test(readFileSync(join(root, file), "utf8")),
    )
    .sort();
}

const temporaryRoots: string[] = [];

function fixtureRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "intl-guard-"));
  temporaryRoots.push(root);
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, content);
  }
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("tests render next-intl only through the strict TestIntlProvider", () => {
  it("no test file in this repository imports the bare provider", () => {
    expect(
      filesUsingTheBareProvider(repositoryRoot, SCANNED_ROOTS, ALLOWED_FILES),
    ).toEqual([]);
  });

  it("the allow list names only the helper and this guard", () => {
    expect(ALLOWED_FILES).toEqual([
      "src/test/intl.tsx",
      "src/__tests__/architecture/tests-use-the-strict-intl-provider.test.ts",
    ]);
  });

  it("a test importing the bare provider outside the allow list is reported by its path", () => {
    const root = fixtureRoot({
      "src/features/x/__tests__/x.test.tsx":
        'import { NextIntlClientProvider } from "next-intl";\n',
    });

    expect(filesUsingTheBareProvider(root, ["src"], [])).toEqual([
      "src/features/x/__tests__/x.test.tsx",
    ]);
  });

  it("a helper under __tests__ that is not a test file is checked as well", () => {
    const root = fixtureRoot({
      "src/features/x/__tests__/helpers/render.tsx":
        'import { NextIntlClientProvider } from "next-intl";\n',
    });

    expect(filesUsingTheBareProvider(root, ["src"], [])).toEqual([
      "src/features/x/__tests__/helpers/render.tsx",
    ]);
  });

  it("a test using only TestIntlProvider passes", () => {
    const root = fixtureRoot({
      "src/features/x/__tests__/x.test.tsx":
        'import { TestIntlProvider } from "@/test/intl";\n',
    });

    expect(filesUsingTheBareProvider(root, ["src"], [])).toEqual([]);
  });

  it("a file on the allow list is not reported but another one is", () => {
    const root = fixtureRoot({
      "src/test/intl.tsx":
        'import { NextIntlClientProvider } from "next-intl";\n',
      "src/features/y/__tests__/y.test.tsx":
        'import { NextIntlClientProvider } from "next-intl";\n',
    });

    expect(
      filesUsingTheBareProvider(root, ["src"], ["src/test/intl.tsx"]),
    ).toEqual(["src/features/y/__tests__/y.test.tsx"]);
  });

  it("production files that use the real provider are not reported", () => {
    const root = fixtureRoot({
      "src/app/layout.tsx":
        'import { NextIntlClientProvider } from "next-intl";\n',
    });

    expect(filesUsingTheBareProvider(root, ["src"], [])).toEqual([]);
  });
});
