// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  forbiddenCallers,
  type GuardedEntry,
} from "../../../../scripts/lib/architecture/entry-callers";

const repoRoot = path.resolve(import.meta.dirname, "../../../..");
const ENTRY: GuardedEntry = {
  entryFile: "src/features/workflows/seed.ts",
  modules: [
    "src/features/workflows/seed",
    "src/features/workflows/services/seed-transition",
  ],
};

const IMPORT = 'import { seedTransition } from "@/features/workflows/seed";\n';

describe("the check of who imports seedTransition", () => {
  let root: string;

  const write = (file: string, content: string) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "seed-transition-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ["a file of the app", "src/app/x/page.ts", IMPORT],
    [
      "a server action",
      "src/features/invoices/services/commands/approve.ts",
      `"use server";\n${IMPORT}`,
    ],
    [
      "an action written inside a function",
      "src/features/invoices/components/approve-form.tsx",
      `${IMPORT}export const Form = () => {\n  async function send() {\n    "use server";\n  }\n  return <form action={send} />;\n};\n`,
    ],
    [
      "a client component",
      "src/features/invoices/components/button.tsx",
      `"use client";\n${IMPORT}`,
    ],
    [
      "a route that loads it later",
      "src/app/api/seed/route.ts",
      'export const load = () => import("@/features/workflows/seed");\n',
    ],
    [
      "a server action that takes it by a relative path",
      "src/features/invoices/services/commands/approve.ts",
      '"use server";\nimport * as seed from "../../../workflows/seed.ts";\n',
    ],
    [
      "a route that goes around the entry",
      "src/app/api/seed/route.ts",
      'import { seedTransition } from "@/features/workflows/services/seed-transition";\n',
    ],
    [
      "a file that passes it on under another path",
      "src/features/invoices/services/seeding.ts",
      'export { seedTransition } from "@/features/workflows/seed";\n',
    ],
    [
      "a file of the app that imports a type and the function in one declaration",
      "src/app/x/page.ts",
      'import { type SeedMember, seedTransition } from "@/features/workflows/seed";\n',
    ],
    [
      "a file that imports it and exports it again",
      "src/features/invoices/services/seeding.ts",
      `${IMPORT}export { seedTransition };\n`,
    ],
    [
      "a file that imports it and exports it again under another name",
      "src/features/invoices/services/seeding.ts",
      `${IMPORT}export { seedTransition as run };\n`,
    ],
    [
      "a file that imports it under another name and exports that name",
      "src/features/invoices/services/seeding.ts",
      'import { seedTransition as run } from "@/features/workflows/seed";\nexport { run };\n',
    ],
    [
      "a file that imports the whole entry and exports it again",
      "src/features/invoices/services/seeding.ts",
      'import * as seed from "@/features/workflows/seed";\nexport { seed };\n',
    ],
  ])("names %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root, ENTRY)).toEqual([file]);
  });

  it.each([
    ["a seed script of a feature", "src/features/x/scripts/seed.ts", IMPORT],
    ["a seed script of the project", "scripts/seed-demo.ts", IMPORT],
    [
      "a page that uses only a type",
      "src/app/[locale]/(app)/invoices/page.tsx",
      'import type { SeedMember } from "@/features/workflows/seed";\n',
    ],
    [
      "a server action that uses the ordinary API",
      "src/features/invoices/services/commands/approve.ts",
      '"use server";\nimport { runTransition } from "@/features/workflows/api";\n',
    ],
    ["a test", "src/app/api/seed/__tests__/route.test.ts", IMPORT],
    [
      "a file of the app that imports only a type by a type specifier",
      "src/app/x/page.ts",
      'import { type SeedMember } from "@/features/workflows/seed";\n',
    ],
    [
      "a file that passes on only a type by a type specifier",
      "src/features/invoices/services/seeding.ts",
      'export { type SeedMember } from "@/features/workflows/seed";\n',
    ],
    [
      "a file that imports it and exports it again only as a type",
      "src/features/invoices/services/seeding.ts",
      `${IMPORT}export { type seedTransition };\n`,
    ],
    [
      "a file that imports it and exports something else",
      "src/features/invoices/services/seeding.ts",
      `${IMPORT}const other = 1;\nexport { other };\n`,
    ],
  ])("accepts %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root, ENTRY)).toEqual([]);
  });

  it.each([
    [
      "a file that imports the default export and exports it again",
      "src/features/invoices/services/seeding.ts",
      'import seed from "@/features/workflows/seed";\nexport { seed };\n',
    ],
    [
      "a file of the app that imports the default export next to a type",
      "src/app/x/page.ts",
      'import seed, { type SeedMember } from "@/features/workflows/seed";\n',
    ],
    [
      "a file of the app with an empty import of the entry",
      "src/app/x/page.ts",
      'import {} from "@/features/workflows/seed";\n',
    ],
  ])("names %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root, ENTRY)).toEqual([file]);
  });

  it.each([
    [
      "a file that passes on only a type by a type-only export",
      "src/features/invoices/services/seeding.ts",
      'export type { SeedMember } from "@/features/workflows/seed";\n',
    ],
    [
      "a file that imports it and exports it again by a type-only export",
      "src/features/invoices/services/seeding.ts",
      `${IMPORT}export type { seedTransition };\n`,
    ],
    [
      "a feature file without a directive that imports the entry for its side effects",
      "src/features/invoices/services/seeding.ts",
      'import "@/features/workflows/seed";\n',
    ],
    [
      "a feature file without a directive that loads the entry later",
      "src/features/invoices/services/seeding.ts",
      'export const f = () => import("@/features/workflows/seed");\n',
    ],
    [
      "a file of the app that passes the path to a function other than import",
      "src/app/x/page.ts",
      'const x = load("@/features/workflows/seed");\n',
    ],
    [
      "a script outside src with a server directive",
      "scripts/x.ts",
      `"use server";\n${IMPORT}`,
    ],
    ["a test next to a page", "src/app/x/page.test.ts", IMPORT],
    ["a backup that is not a source file", "src/app/x/page.ts.bak", IMPORT],
    [
      "a file of the app that loads a module named by a variable",
      "src/app/x/page.ts",
      'const name = "x";\nexport const f = () => import(name);\n',
    ],
  ])("accepts %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root, ENTRY)).toEqual([]);
  });
});

describe("seedTransition in this project", () => {
  it("has its own entry", () => {
    expect(fs.existsSync(path.join(repoRoot, ENTRY.entryFile))).toBe(true);
  });

  it("is used by no server action, route, page or client component, and is not passed on", () => {
    expect(forbiddenCallers(repoRoot, ENTRY)).toEqual([]);
  });
});
