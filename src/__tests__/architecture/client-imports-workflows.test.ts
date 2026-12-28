// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkClientBundles,
  findServerImportsInClient,
} from "../../../scripts/lib/architecture/client-imports";

const client = (body: string) => `"use client";\n${body}\n`;

describe("a client file and the registration of workflows", () => {
  it.each([
    "@/features/invoices/workflows",
    "@/features/workflows/register",
    "@/features/workflows/services/registry",
  ])("cannot import %s", (specifier) => {
    expect(
      findServerImportsInClient(
        client(`import * as imported from "${specifier}";`),
      ),
    ).toEqual([specifier]);
  });

  it.each([
    "@/features/invoices/workflows",
    "@/features/workflows/register",
    "@/features/workflows/services/registry",
  ])("cannot load %s with a dynamic import", (specifier) => {
    expect(
      findServerImportsInClient(
        client(`export const load = () => import("${specifier}");`),
      ),
    ).toEqual([specifier]);
  });

  it("can import their types", () => {
    expect(
      findServerImportsInClient(
        client(
          'import type { workflows } from "@/features/invoices/workflows";\nimport type { RegisteredWorkflow } from "@/features/workflows/register";\nimport type { registeredWorkflows } from "@/features/workflows/services/registry";',
        ),
      ),
    ).toEqual([]);
  });

  it("can import files whose names only look alike", () => {
    expect(
      findServerImportsInClient(
        client(
          'import { a } from "@/features/invoices/workflows-table";\nimport { b } from "@/features/invoices/components/workflows";\nimport { c } from "@/features/workflows/register-hint";\nimport { d } from "@/features/auth/register";\nimport { e } from "@/features/workflows/components/status-badge";',
        ),
      ),
    ).toEqual([]);
  });
});

describe("the check of the client files in a project", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "client-workflows-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("names a component that imports the workflows of its feature by a relative path", () => {
    write(
      "src/features/invoices/components/waiting.tsx",
      client('import { workflows } from "../workflows";'),
    );

    expect(checkClientBundles(root)).toEqual([
      "src/features/invoices/components/waiting.tsx: ../workflows",
    ]);
  });

  it("names a component of the workflows module that imports the registration", () => {
    write(
      "src/features/workflows/components/waiting-list.tsx",
      client(
        'import { registered } from "../register";\nimport { registeredWorkflows } from "../services/registry";',
      ),
    );

    expect(checkClientBundles(root)).toEqual([
      "src/features/workflows/components/waiting-list.tsx: ../register",
      "src/features/workflows/components/waiting-list.tsx: ../services/registry",
    ]);
  });

  it("names a component that loads the workflows of its feature with a relative dynamic import", () => {
    write(
      "src/features/invoices/components/waiting.tsx",
      client('export const load = () => import("../workflows");'),
    );

    expect(checkClientBundles(root)).toEqual([
      "src/features/invoices/components/waiting.tsx: ../workflows",
    ]);
  });

  it("allows a server file to import them", () => {
    write(
      "src/features/invoices/services/list.ts",
      'import { workflows } from "../workflows";\nexport const list = workflows;\n',
    );

    expect(checkClientBundles(root)).toEqual([]);
  });
});
