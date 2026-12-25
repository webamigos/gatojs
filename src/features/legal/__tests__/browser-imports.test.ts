import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { browserImports, type PackageImport } from "./browser-imports.fixture";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");

const PROJECT_CONFIG = "src/features/legal/legal.config.ts";

const ALLOWED_LEGAL_PACKAGES = [
  "next-intl",
  "react",
  "react/jsx-runtime",
  "zod/mini",
];

function describeImport({ specifier, chain }: PackageImport): string {
  return [...chain, specifier].join(" -> ");
}

function isFullZod({ specifier }: PackageImport): boolean {
  return (
    specifier === "zod" ||
    (specifier.startsWith("zod/") && specifier !== "zod/mini")
  );
}

function isLegalImport({ chain }: PackageImport): boolean {
  const importer = chain[chain.length - 1];
  return (
    importer.startsWith("src/features/legal/") && importer !== PROJECT_CONFIG
  );
}

describe.each([
  "src/features/legal/components/cookie-banner.tsx",
  "src/features/legal/consent/index.ts",
  "src/features/legal/components/cookie-settings-button.tsx",
  "src/features/legal/components/legal-links.tsx",
])("the browser code of %s", (entry) => {
  it("does not load the full zod, directly or through another file", () => {
    expect(
      browserImports(repoRoot, entry)
        .packages.filter(isFullZod)
        .map(describeImport),
    ).toEqual([]);
  });

  it("loads no workspace package", () => {
    expect(
      browserImports(repoRoot, entry)
        .packages.filter(({ specifier }) => specifier.startsWith("@gatojs/"))
        .map(describeImport),
    ).toEqual([]);
  });

  it("the legal files import only react, next-intl and zod/mini", () => {
    expect(
      browserImports(repoRoot, entry)
        .packages.filter(isLegalImport)
        .filter(({ specifier }) => !ALLOWED_LEGAL_PACKAGES.includes(specifier))
        .map(describeImport),
    ).toEqual([]);
  });

  it("still validates the project config and the stored consent with the schemas", () => {
    const { files } = browserImports(repoRoot, entry);

    expect(files).toContain(
      "src/features/legal/contracts/legal-config.schemas.ts",
    );
    expect(files).toContain("src/features/legal/contracts/consent.schemas.ts");
  });
});

describe("browserImports", () => {
  let root: string;

  const write = (file: string, source: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), source);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "browser-imports-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ["an import", 'import { z } from "zod";\nexport const a = z;'],
    ["a side effect import", 'import "zod";'],
    ["a namespace import", 'import * as z from "zod";\nexport const a = z;'],
    ["an export from", 'export { z } from "zod";'],
    ["an export all", 'export * from "zod";'],
    ["a dynamic import", 'export const load = () => import("zod");'],
    [
      "a dynamic import in a template",
      "export const load = () => import(`zod`);",
    ],
    ["a require call", 'export const z = require("zod");'],
    [
      "an import that mixes a type and a value",
      'import { type ZodType, z } from "zod";\nexport const a: ZodType = z.string();',
    ],
  ])("finds a package loaded by %s", (_label, source) => {
    write("src/entry.ts", source);

    expect(browserImports(root, "src/entry.ts")).toEqual({
      files: ["src/entry.ts"],
      packages: [{ specifier: "zod", chain: ["src/entry.ts"] }],
    });
  });

  it.each([
    [
      "import type",
      'import type { z } from "zod";\nimport type { A } from "./a";\nexport type B = z.ZodType | A;',
    ],
    [
      "inline type names",
      'import { type ZodType } from "zod";\nimport { type A } from "./a";\nexport type B = ZodType | A;',
    ],
    [
      "export type from",
      'export type { ZodType } from "zod";\nexport type { A } from "./a";',
    ],
    ["a type query", 'export type B = import("zod").ZodType;'],
    ["a string", "export const text = 'import { z } from \"zod\"';"],
  ])("does not count %s", (_label, source) => {
    write("src/entry.ts", source);
    write("src/a.ts", 'import "zod";\nexport type A = 1;');

    expect(browserImports(root, "src/entry.ts")).toEqual({
      files: ["src/entry.ts"],
      packages: [],
    });
  });

  it("follows aliases, relative paths, index files, re-exports and dynamic imports", () => {
    write(
      "src/features/x/entry.tsx",
      'import { b } from "@/shared/b";\nexport const Entry = () => b;',
    );
    write("src/shared/b.ts", 'export { c as b } from "../lib";');
    write(
      "src/lib/index.ts",
      'export * from "./c";\nexport const later = () => import("./later");',
    );
    write("src/lib/c.tsx", 'export { z as c } from "zod";');
    write("src/lib/later.ts", 'import "left-pad";');

    expect(browserImports(root, "src/features/x/entry.tsx")).toEqual({
      files: [
        "src/features/x/entry.tsx",
        "src/shared/b.ts",
        "src/lib/index.ts",
        "src/lib/c.tsx",
        "src/lib/later.ts",
      ],
      packages: [
        {
          specifier: "zod",
          chain: [
            "src/features/x/entry.tsx",
            "src/shared/b.ts",
            "src/lib/index.ts",
            "src/lib/c.tsx",
          ],
        },
        {
          specifier: "left-pad",
          chain: [
            "src/features/x/entry.tsx",
            "src/shared/b.ts",
            "src/lib/index.ts",
            "src/lib/later.ts",
          ],
        },
      ],
    });
  });

  it("ends on files that import each other", () => {
    write("src/a.ts", 'import { b } from "./b";\nexport const a = () => b;');
    write("src/b.ts", 'import { a } from "./a";\nexport const b = () => a;');

    expect(browserImports(root, "src/a.ts")).toEqual({
      files: ["src/a.ts", "src/b.ts"],
      packages: [],
    });
  });

  it("fails on an import of a repository file that does not exist", () => {
    write("src/a.ts", 'import "@/missing";');

    expect(() => browserImports(root, "src/a.ts")).toThrow(
      "src/a.ts imports @/missing, which does not exist",
    );
  });
});
