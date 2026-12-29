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
  entryFile: "src/features/workflows/import.ts",
  modules: [
    "src/features/workflows/import",
    "src/features/workflows/services/import-status-history",
  ],
};

const IMPORT =
  'import { importStatusHistory } from "@/features/workflows/import";\n';
const JOB_FILE = "src/features/invoices/services/jobs/import-invoices.ts";

describe("the check of who imports the history import", () => {
  let root: string;

  const write = (file: string, content: string) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "history-import-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    [
      "a server action",
      "src/features/invoices/services/commands/import.ts",
      `"use server";\n${IMPORT}`,
    ],
    [
      "an action written inside a function",
      "src/features/invoices/components/import-form.tsx",
      `${IMPORT}export const Form = () => {\n  async function send() {\n    "use server";\n  }\n  return <form action={send} />;\n};\n`,
    ],
    ["a route", "src/app/api/import/route.ts", IMPORT],
    ["a page", "src/app/[locale]/(app)/invoices/page.tsx", IMPORT],
    [
      "a client component",
      "src/features/invoices/components/button.tsx",
      `"use client";\n${IMPORT}`,
    ],
    [
      "a route that loads it later",
      "src/app/api/import/route.ts",
      'export const load = () => import("@/features/workflows/import");\n',
    ],
    [
      "a server action that takes it by a relative path",
      "src/features/invoices/services/commands/import.ts",
      '"use server";\nimport * as history from "../../../workflows/import.ts";\n',
    ],
    [
      "a route that goes around the entry",
      "src/app/api/import/route.ts",
      'import { importStatusHistory } from "@/features/workflows/services/import-status-history";\n',
    ],
    [
      "a file that passes it on under another path",
      "src/features/invoices/services/history.ts",
      'export { importStatusHistory } from "@/features/workflows/import";\n',
    ],
    [
      "a file of the app that imports a type and the function in one declaration",
      "src/app/x/page.ts",
      'import { type ImportedChange, importStatusHistory } from "@/features/workflows/import";\n',
    ],
    [
      "a file that imports it and exports it again",
      "src/features/invoices/services/history.ts",
      `${IMPORT}export { importStatusHistory };\n`,
    ],
    [
      "a file that imports it and exports it again under another name",
      "src/features/invoices/services/history.ts",
      `${IMPORT}export { importStatusHistory as run };\n`,
    ],
    [
      "a file that imports it under another name and exports that name",
      "src/features/invoices/services/history.ts",
      'import { importStatusHistory as run } from "@/features/workflows/import";\nexport { run };\n',
    ],
    [
      "a file that imports the whole entry and exports it again",
      "src/features/invoices/services/history.ts",
      'import * as history from "@/features/workflows/import";\nexport { history };\n',
    ],
  ])("names %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root, ENTRY)).toEqual([file]);
  });

  it.each([
    ["a job", JOB_FILE, IMPORT],
    ["the steps of an import", "src/features/invoices/old-app.ts", IMPORT],
    [
      "a page that uses only a type",
      "src/app/[locale]/(app)/invoices/page.tsx",
      'import type { ImportedChange } from "@/features/workflows/import";\n',
    ],
    [
      "a server action that uses the ordinary API",
      "src/features/invoices/services/commands/submit.ts",
      '"use server";\nimport { runTransition } from "@/features/workflows/api";\n',
    ],
    ["a test", "src/app/api/import/__tests__/route.test.ts", IMPORT],
    [
      "a file of the app that imports only a type by a type specifier",
      "src/app/x/page.ts",
      'import { type ImportedChange } from "@/features/workflows/import";\n',
    ],
    [
      "a file that passes on only a type by a type specifier",
      "src/features/invoices/services/history.ts",
      'export { type ImportedChange } from "@/features/workflows/import";\n',
    ],
    [
      "a file that imports it and exports it again only as a type",
      "src/features/invoices/services/history.ts",
      `${IMPORT}export { type importStatusHistory };\n`,
    ],
    [
      "a file that imports it and exports something else",
      "src/features/invoices/services/history.ts",
      `${IMPORT}const other = 1;\nexport { other };\n`,
    ],
  ])("accepts %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root, ENTRY)).toEqual([]);
  });

  it.each([
    [
      "a file that imports the default export and exports it again",
      "src/features/invoices/services/history.ts",
      'import history from "@/features/workflows/import";\nexport { history };\n',
    ],
    [
      "a file of the app that imports the default export next to a type",
      "src/app/x/page.ts",
      'import history, { type ImportedChange } from "@/features/workflows/import";\n',
    ],
    [
      "a file of the app with an empty import of the entry",
      "src/app/x/page.ts",
      'import {} from "@/features/workflows/import";\n',
    ],
  ])("names %s", (_what, file, source) => {
    write(file, source);

    expect(forbiddenCallers(root, ENTRY)).toEqual([file]);
  });

  it.each([
    [
      "a file that passes on only a type by a type-only export",
      "src/features/invoices/services/history.ts",
      'export type { ImportedChange } from "@/features/workflows/import";\n',
    ],
    [
      "a file that imports it and exports it again by a type-only export",
      "src/features/invoices/services/history.ts",
      `${IMPORT}export type { importStatusHistory };\n`,
    ],
    [
      "a feature file without a directive that imports the entry for its side effects",
      "src/features/invoices/services/history.ts",
      'import "@/features/workflows/import";\n',
    ],
    [
      "a feature file without a directive that loads the entry later",
      "src/features/invoices/services/history.ts",
      'export const f = () => import("@/features/workflows/import");\n',
    ],
    [
      "a file of the app that passes the path to a function other than import",
      "src/app/x/page.ts",
      'const x = load("@/features/workflows/import");\n',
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

describe("the import of a history in this project", () => {
  it("has its own entry", () => {
    expect(fs.existsSync(path.join(repoRoot, ENTRY.entryFile))).toBe(true);
  });

  it("is used by no server action, route, page or client component, and is not passed on", () => {
    expect(forbiddenCallers(repoRoot, ENTRY)).toEqual([]);
  });
});
