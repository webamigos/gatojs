// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findImportStepViolations } from "../../../scripts/lib/architecture/import-steps";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const FILE = "src/features/requests/services/old-app-import.ts";

const DEFINE =
  'import { defineImportStep } from "@/shared/lib/import/define-import";';
const STEP =
  'export const step = defineImportStep({ name: "requests", row, write });';
const PRISMA = 'import { prisma } from "@/shared/lib/prisma";';

const lines = (...rows: string[]) => `${rows.join("\n")}\n`;

describe("findImportStepViolations", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "import-steps-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    ["the client", PRISMA],
    [
      "the client under another name",
      'import { prisma as db } from "@/shared/lib/prisma";',
    ],
    ["the whole module", 'import * as database from "@/shared/lib/prisma";'],
    [
      "the client of better-auth",
      'import { authPrisma } from "@/shared/lib/prisma";',
    ],
    [
      "the client by a relative path",
      'import { prisma } from "../../../shared/lib/prisma";',
    ],
    [
      "the client with a file extension",
      'import { prisma } from "@/shared/lib/prisma.ts";',
    ],
    [
      "the client in a dynamic import",
      'const load = () => import("@/shared/lib/prisma");',
    ],
  ])("names a step file that imports %s", (_name, statement) => {
    write(FILE, lines(DEFINE, statement, STEP));

    expect(findImportStepViolations(root)).toEqual([
      expect.stringContaining(FILE),
    ]);
  });

  it.each([
    [
      "under another name",
      'import { defineImportStep as step } from "@/shared/lib/import/define-import";',
      'export const requests = step({ name: "requests", row, write });',
    ],
    [
      "through the whole module",
      'import * as imports from "@/shared/lib/import/define-import";',
      'export const requests = imports.defineImportStep({ name: "requests", row, write });',
    ],
    [
      "by a relative path",
      'import { defineImportStep } from "../../../shared/lib/import/define-import";',
      STEP,
    ],
    [
      "inside a call of defineImport",
      'import { defineImport, defineImportStep } from "@/shared/lib/import/define-import";',
      'export const all = defineImport({ key: "old-app", steps: [defineImportStep({ name: "requests", row, write })] });',
    ],
  ])("finds a step that is defined %s", (_name, define, step) => {
    write(FILE, lines(define, PRISMA, step));

    expect(findImportStepViolations(root)).toEqual([
      expect.stringContaining(FILE),
    ]);
  });

  it.each([
    [
      "by its name",
      'import { defineImport } from "@/shared/lib/import/define-import";',
      "defineImport",
    ],
    [
      "under another name",
      'import { defineImport as imported } from "@/shared/lib/import/define-import";',
      "imported",
    ],
  ])(
    "finds a step written inside defineImport, imported %s, next to the client",
    (_name, define, call) => {
      write(
        FILE,
        lines(
          define,
          PRISMA,
          `export const all = ${call}({ key: "old-app", steps: [{ name: "requests", row, write }] });`,
        ),
      );

      expect(findImportStepViolations(root)).toEqual([
        expect.stringContaining(FILE),
      ]);
    },
  );

  it("looks in scripts too and names every file", () => {
    write("scripts/import-old-app.ts", lines(DEFINE, PRISMA, STEP));
    write(FILE, lines(DEFINE, PRISMA, STEP));

    expect(findImportStepViolations(root).toSorted()).toEqual([
      expect.stringContaining("scripts/import-old-app.ts"),
      expect.stringContaining(FILE),
    ]);
  });

  it.each([
    ["a step file that uses only its transaction", FILE, [DEFINE, STEP]],
    ["a file with the client and no step", FILE, [PRISMA]],
    [
      "an import with a step inside it and no client",
      FILE,
      [
        'import { defineImport } from "@/shared/lib/import/define-import";',
        'export const all = defineImport({ key: "old-app", steps: [{ name: "requests", row, write }] });',
      ],
    ],
    [
      "a file with the client and a function of the same name from another module",
      FILE,
      [
        'import { defineImportStep } from "@/features/requests/services/wizard";',
        PRISMA,
        STEP,
      ],
    ],
    [
      "a file with the client that takes something else from the module of the steps",
      FILE,
      [
        'import { rowResults } from "@/shared/lib/import/define-import";',
        PRISMA,
        "export const results = rowResults;",
      ],
    ],
    [
      "a file that only mentions a step in a text",
      FILE,
      [PRISMA, 'export const text = "defineImportStep(";'],
    ],
    [
      "a step file that imports a module with a similar name",
      FILE,
      [
        DEFINE,
        'import { prismaFingerprint } from "@/shared/lib/prisma-fingerprint";',
        STEP,
      ],
    ],
    [
      "a test, which may read the database",
      "src/features/requests/services/__tests__/old-app-import.integration.test.ts",
      [DEFINE, PRISMA, STEP],
    ],
    [
      "a fixture of a test",
      "src/features/requests/__tests__/import-fixture.ts",
      [DEFINE, PRISMA, STEP],
    ],
  ])("accepts %s", (_name, file, rows) => {
    write(file, lines(...rows));

    expect(findImportStepViolations(root)).toEqual([]);
  });
});

describe("the steps of this project", () => {
  it("write only through their transaction", () => {
    expect(findImportStepViolations(repoRoot)).toEqual([]);
  });
});
