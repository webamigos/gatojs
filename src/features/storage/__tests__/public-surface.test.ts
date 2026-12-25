// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../../..");
const STORAGE = path.join(SRC, "features/storage");
const ALLOWED_OUTSIDE_IMPORTS = ["api", "testing"];
const LINK_ROUTE = "app/api/storage/links/[token]/route.ts";
const KNOWN_EXCEPTIONS = new Set([
  `${LINK_ROUTE}@link-route`,
  "features/uploads/services/read-upload.ts@services/content-disposition",
  "shared/lib/modules/__tests__/generated-registries-apply-config.test.ts@env",
]);

const SOURCE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
const TEST_FILE = /(\.test\.|\.spec\.|__tests__)/;
const STORAGE_IMPORT = /["']@\/features\/storage\/([^"']+)["']/g;
const LINK_ROUTE_IMPORT =
  /["'](?:@\/features\/storage|(?:\.\.?\/)+(?:[^"']*\/)?)\/?link-route(?:\.ts)?["']/;
const SERVER_ONLY_FIRST = /^\s*import\s+["']server-only["']/;

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" || entry.name === ".next"
        ? []
        : walk(full);
    }
    return SOURCE_FILE.test(entry.name) ? [full] : [];
  });
}

function relative(file: string): string {
  return path.relative(SRC, file).split(path.sep).join("/");
}

function storageImports(source: string): string[] {
  return [...source.matchAll(STORAGE_IMPORT)].map((match) => match[1]!);
}

function startsWithDirective(source: string, directive: string): boolean {
  const first = source
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");
  return first === `"${directive}";` || first === `"${directive}"`;
}

function isInsideStorage(file: string): boolean {
  return file.startsWith(`${STORAGE}${path.sep}`);
}

const allFiles = walk(SRC);
const nonTestFiles = allFiles.filter((file) => !TEST_FILE.test(file));

describe("scanner helpers", () => {
  it("finds storage imports in a source text", () => {
    expect(
      storageImports(
        `import a from "@/features/storage/api";\nimport b from '@/features/storage/services/x';`,
      ),
    ).toEqual(["api", "services/x"]);
  });

  it.each([
    [`import { a } from "@/features/storage/link-route";`, true],
    [`const b = await import("@/features/storage/link-route");`, true],
    [`export { c } from "./link-route";`, true],
    [`import { d } from "../../features/storage/link-route";`, true],
    [`import { e } from "@/features/storage/api";`, false],
    [`import { f } from "./services/link-requests";`, false],
    [`import { g } from "./my-link-route";`, false],
  ])("detects an import of the link route module in %s", (source, expected) => {
    expect(LINK_ROUTE_IMPORT.test(source)).toBe(expected);
  });

  it("detects a use client directive at the top of a file", () => {
    expect(
      startsWithDirective(`"use client";\nimport x from "y";`, "use client"),
    ).toBe(true);
    expect(startsWithDirective(`import x from "y";`, "use client")).toBe(false);
  });
});

describe("storage public surface", () => {
  it("is imported from outside only through api and testing", () => {
    const offenders = allFiles
      .filter((file) => !isInsideStorage(file))
      .filter((file) => !file.endsWith(".generated.ts"))
      .flatMap((file) =>
        storageImports(readFileSync(file, "utf8"))
          .filter((target) => !ALLOWED_OUTSIDE_IMPORTS.includes(target))
          .map((target) => `${relative(file)}@${target}`),
      )
      .filter((entry) => !KNOWN_EXCEPTIONS.has(entry));

    expect(offenders).toEqual([]);
  });

  it("lets only the route of the links import link-route", () => {
    const importers = nonTestFiles
      .filter((file) => LINK_ROUTE_IMPORT.test(readFileSync(file, "utf8")))
      .map(relative);

    expect(importers).toEqual([LINK_ROUTE]);
  });

  it("starts link-route.ts with the server-only import", () => {
    expect(readFileSync(path.join(STORAGE, "link-route.ts"), "utf8")).toMatch(
      SERVER_ONLY_FIRST,
    );
  });

  it("has no use server file", () => {
    const offenders = walk(STORAGE)
      .filter((file) =>
        startsWithDirective(readFileSync(file, "utf8"), "use server"),
      )
      .map(relative);

    expect(offenders).toEqual([]);
  });

  it("has exactly one file under src/app/api/storage, the route of the links", () => {
    const apiRoot = path.join(SRC, "app/api");
    const files = readdirSync(apiRoot)
      .filter((entry) => entry.startsWith("storage"))
      .flatMap((entry) =>
        readdirSync(path.join(apiRoot, entry), {
          recursive: true,
          withFileTypes: true,
        }),
      )
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relative(path.join(entry.parentPath, entry.name)));

    expect(files).toEqual(["app/api/storage/links/[token]/route.ts"]);
  });

  it("keeps module.ts free of imports from services", () => {
    const source = readFileSync(path.join(STORAGE, "module.ts"), "utf8");

    expect(source).not.toMatch(/from\s+["'][^"']*services/);
    expect(source).not.toMatch(/import\(\s*["'][^"']*services/);
  });

  it("is not imported by non-test code outside storage through testing", () => {
    const offenders = nonTestFiles
      .filter((file) => !isInsideStorage(file))
      .filter((file) =>
        storageImports(readFileSync(file, "utf8")).includes("testing"),
      )
      .map(relative);

    expect(offenders).toEqual([]);
  });

  it("starts api.ts with the server-only import", () => {
    expect(readFileSync(path.join(STORAGE, "api.ts"), "utf8")).toMatch(
      SERVER_ONLY_FIRST,
    );
  });

  it("starts testing/index.ts with the server-only import when it exists", () => {
    const file = path.join(STORAGE, "testing/index.ts");

    if (existsSync(file)) {
      expect(readFileSync(file, "utf8")).toMatch(SERVER_ONLY_FIRST);
    }
  });

  it("is not imported by any use client file", () => {
    const offenders = allFiles
      .filter((file) => !TEST_FILE.test(file))
      .filter((file) => {
        const source = readFileSync(file, "utf8");
        return (
          startsWithDirective(source, "use client") &&
          storageImports(source).some((target) =>
            ALLOWED_OUTSIDE_IMPORTS.includes(target),
          )
        );
      })
      .map(relative);

    expect(offenders).toEqual([]);
  });
});
