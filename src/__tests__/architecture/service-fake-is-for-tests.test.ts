// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findServiceFakeViolations } from "../../../scripts/lib/architecture/service-fake-imports";

const PRODUCTION = "src/features/reports/services/x.ts";

describe("findServiceFakeViolations", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "service-fake-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it.each([
    [
      "an alias import",
      'import { fakeExternalService } from "@/shared/lib/external-services/testing";\nexport const x = fakeExternalService;\n',
    ],
    [
      "a relative import",
      'import { fakeExternalService } from "../../../shared/lib/external-services/testing";\nexport const x = fakeExternalService;\n',
    ],
    [
      "a named re-export",
      'export { fakeExternalService } from "@/shared/lib/external-services/testing";\n',
    ],
    [
      "a star re-export",
      'export * from "../../../shared/lib/external-services/testing";\n',
    ],
    [
      "a dynamic import",
      'export const load = () => import("@/shared/lib/external-services/testing");\n',
    ],
    [
      "a template-literal dynamic import",
      "export const load = () => import(`@/shared/lib/external-services/testing`);\n",
    ],
    [
      "an import with a .js extension",
      'import { fakeExternalService } from "@/shared/lib/external-services/testing.js";\nexport const x = fakeExternalService;\n',
    ],
    [
      "an import with a .ts extension",
      'import { fakeExternalService } from "../../../shared/lib/external-services/testing.ts";\nexport const x = fakeExternalService;\n',
    ],
    [
      "an alias import through another directory",
      'import { fakeExternalService } from "@/shared/lib/mail/../external-services/testing";\nexport const x = fakeExternalService;\n',
    ],
  ])("flags %s in production code", (_form, source) => {
    write(PRODUCTION, source);

    expect(findServiceFakeViolations(root)).toEqual([
      "src/features/reports/services/x.ts imports the fake of external services; only tests may use it",
    ]);
  });

  it("flags a .tsx file", () => {
    write(
      "src/features/reports/components/panel.tsx",
      'import { fakeExternalService } from "@/shared/lib/external-services/testing";\nexport const Panel = () => <p>{String(fakeExternalService)}</p>;\n',
    );

    expect(findServiceFakeViolations(root)).toEqual([
      "src/features/reports/components/panel.tsx imports the fake of external services; only tests may use it",
    ]);
  });

  it("flags the client itself when its index re-exports the fake", () => {
    write(
      "src/shared/lib/external-services/index.ts",
      'export { fakeExternalService } from "./testing";\n',
    );

    expect(findServiceFakeViolations(root)).toEqual([
      "src/shared/lib/external-services/index.ts imports the fake of external services; only tests may use it",
    ]);
  });

  it("flags every offending file", () => {
    write(
      PRODUCTION,
      'import "@/shared/lib/external-services/testing";\nexport {};\n',
    );
    write(
      "src/features/billing/services/y.ts",
      'import "@/shared/lib/external-services/testing";\nexport {};\n',
    );

    expect(findServiceFakeViolations(root).sort()).toEqual([
      "src/features/billing/services/y.ts imports the fake of external services; only tests may use it",
      "src/features/reports/services/x.ts imports the fake of external services; only tests may use it",
    ]);
  });

  it.each([
    "src/features/reports/services/__tests__/x.test.ts",
    "src/features/reports/services/__tests__/reports-world.ts",
    "src/features/reports/services/x.test.ts",
    "src/features/reports/components/panel.test.tsx",
  ])("allows the test file %s", (file) => {
    write(
      file,
      'import { fakeExternalService } from "@/shared/lib/external-services/testing";\nexport const x = fakeExternalService;\n',
    );

    expect(findServiceFakeViolations(root)).toEqual([]);
  });

  it.each([
    [
      "an alias import",
      'import { setOverride } from "@/shared/lib/external-services/transport-override";\nexport const x = setOverride;\n',
    ],
    [
      "a relative import",
      'import { setOverride } from "../../../shared/lib/external-services/transport-override";\nexport const x = setOverride;\n',
    ],
    [
      "a re-export",
      'export * from "@/shared/lib/external-services/transport-override";\n',
    ],
    [
      "a dynamic import",
      'export const load = () => import("@/shared/lib/external-services/transport-override");\n',
    ],
  ])("flags %s of the transport override", (_form, source) => {
    write(PRODUCTION, source);

    expect(findServiceFakeViolations(root)).toEqual([
      "src/features/reports/services/x.ts imports the fake of external services; only tests may use it",
    ]);
  });

  it("flags the transport override in a directory whose name only starts with external-services", () => {
    write(
      "src/shared/lib/external-services-extra/x.ts",
      'import "../external-services/transport-override";\nexport {};\n',
    );

    expect(findServiceFakeViolations(root)).toEqual([
      "src/shared/lib/external-services-extra/x.ts imports the fake of external services; only tests may use it",
    ]);
  });

  it.each([
    "src/shared/lib/external-services/service-call.ts",
    "src/shared/lib/external-services/testing.ts",
    "src/shared/lib/external-services/__tests__/x.test.ts",
    "src/features/reports/services/__tests__/x.test.ts",
  ])("allows the transport override in %s", (file) => {
    write(
      file,
      'import { setOverride } from "@/shared/lib/external-services/transport-override";\nexport const x = setOverride;\n',
    );

    expect(findServiceFakeViolations(root)).toEqual([]);
  });

  it("passes the public index, other testing files and longer names", () => {
    write(
      PRODUCTION,
      'import { defineExternalService } from "@/shared/lib/external-services";\nimport { a } from "@/shared/lib/external-services/testing-extra";\nimport { b } from "@/shared/lib/external-services-extra/testing";\nimport { c } from "./testing";\nexport const x = [defineExternalService, a, b, c];\n',
    );

    expect(findServiceFakeViolations(root)).toEqual([]);
  });
});

describe("the repository", () => {
  it("imports the fake of external services only in tests", () => {
    const repoRoot = path.resolve(import.meta.dirname, "../../..");

    expect(findServiceFakeViolations(repoRoot)).toEqual([]);
  });
});
