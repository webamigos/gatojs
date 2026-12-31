import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectWithAuthFiles,
  readServerRegistry,
  writeProjectFile,
} from "../../__tests__/auth-plugins-kit.js";
import { removeTempDirs } from "../../__tests__/helpers.js";
import { generate } from "../index.js";
import { renderRegistry, type RegistryModule } from "../registry.js";

const base = {
  hasModuleTs: false,
  hasEnv: false,
  hasAuth: false,
  hasAuthClient: false,
  hasAuditSink: false,
  hasLogSink: false,
  hasEvents: false,
  hasSubscribers: false,
  hasCommandHooks: false,
  hasSlots: false,
  hasClientSlots: false,
  hasSetup: false,
  hasJobs: false,
  hasJobRuntime: false,
  hasDevtoolsTabs: false,
  hasMailAttachments: false,
  hasMailTransport: false,
  hasComponents: false,
  version: "1.0.0",
  locales: [],
};

const MODULES_FILE = "src/modules.generated.ts";
const EMPTY_LIST = "export const moduleListExports: never[] = [];";
const CUSTOMERS_LIST =
  'export const moduleListExports = enabledModuleEntries([{ module: "customers", value: { load: () => import("@/features/customers/list-exports") } }], gatoConfig);';
const TWO_LISTS =
  'export const moduleListExports = enabledModuleEntries([{ module: "sales-orders", value: { load: () => import("@/features/sales-orders/list-exports") } }, { module: "customers", value: { load: () => import("@/features/customers/list-exports") } }], gatoConfig);';
const HELPER_IMPORT =
  'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";';
const EXPORTS_FILE = "src/features/customers/list-exports.ts";
const EXPORTS_SOURCE = "export const listExports = [];\n";
const NOT_REGISTERED =
  "src/features/customers/list-exports.ts is not registered: it does not export listExports.";
const AUTH_SOURCE = "export const authPlugin = {};\n";

function moduleWith(
  name: string,
  flags: Partial<RegistryModule>,
): RegistryModule {
  return { name, ...base, ...flags };
}

const listExportModule = moduleWith("list-export", {});
const customers = moduleWith("customers", { hasListExports: true });

function linesOf(modules: RegistryModule[]): string[] {
  return renderRegistry(modules, ["en"], { hasGatoConfig: true }).server.split(
    "\n",
  );
}

function projectWithListExport(): Promise<string> {
  return projectWithAuthFiles({
    "list-export": AUTH_SOURCE,
    customers: AUTH_SOURCE,
  });
}

function readModules(dir: string): Promise<string> {
  return readFile(join(dir, MODULES_FILE), "utf8");
}

async function modulesLines(dir: string): Promise<string[]> {
  return (await readModules(dir)).split("\n");
}

afterEach(async () => {
  await removeTempDirs();
});

describe("renderRegistry: moduleListExports", () => {
  it("lists a lazy loader of a feature behind the filter of disabled modules", () => {
    const lines = linesOf([listExportModule, customers]);

    expect(lines).toContain(CUSTOMERS_LIST);
    expect(lines.filter((line) => line === HELPER_IMPORT)).toHaveLength(1);
  });

  it("never imports the file of a feature at the top, so a page does not load every list", () => {
    const imports = linesOf([listExportModule, customers]).filter((line) =>
      line.startsWith("import "),
    );

    expect(imports.join("\n")).not.toContain("list-exports");
  });

  it("writes an empty list and no filter when no feature has exports", () => {
    const lines = linesOf([
      listExportModule,
      moduleWith("customers", { hasListExports: false }),
      moduleWith("invoices", {}),
    ]);

    expect(lines).toContain(EMPTY_LIST);
    expect(lines).not.toContain(HELPER_IMPORT);
  });

  it("keeps the order of two features and leaves out one without exports", () => {
    expect(
      linesOf([
        moduleWith("sales-orders", { hasListExports: true }),
        listExportModule,
        moduleWith("notes", { hasModuleTs: true }),
        customers,
      ]),
    ).toContain(TWO_LISTS);
  });

  it("writes no list without the module list-export", () => {
    const text = linesOf([customers]).join("\n");

    expect(text).not.toContain("moduleListExports");
    expect(text).not.toContain("list-exports");
  });

  it("keeps the exports out of every other registry, so neither the worker nor the browser loads them", () => {
    const { server, ...others } = renderRegistry(
      [listExportModule, customers],
      ["en"],
      { hasGatoConfig: true },
    );

    expect(server).toContain("moduleListExports");
    expect(Object.values(others).join("\n")).not.toMatch(
      /list-exports|listExports/i,
    );
  });
});

describe("generate: detecting list-exports.ts", () => {
  it.each([
    ["a const", EXPORTS_SOURCE],
    ["a typed const", "export const listExports: readonly unknown[] = [];\n"],
    ["a list", "const listExports = [];\nexport { listExports };\n"],
  ])("registers %s without a note", async (_form, source) => {
    const dir = await projectWithListExport();
    await writeProjectFile(dir, EXPORTS_FILE, source);
    const { notes } = await generate(dir);

    expect(await modulesLines(dir)).toContain(CUSTOMERS_LIST);
    expect(await readServerRegistry(dir)).not.toContain("istExports");
    expect(notes).toEqual([]);
  });

  it("writes an empty list when no feature has the file", async () => {
    const dir = await projectWithListExport();
    const { notes } = await generate(dir);

    expect(await modulesLines(dir)).toContain(EMPTY_LIST);
    expect(notes).toEqual([]);
  });

  it.each([
    "src/features/customers/list-export.ts",
    "src/features/customers/services/list-exports.ts",
    "src/features/customers/list-exports/index.ts",
  ])("does not take %s for the registration", async (file) => {
    const dir = await projectWithListExport();
    await writeProjectFile(dir, file, EXPORTS_SOURCE);
    await generate(dir);

    expect(await modulesLines(dir)).toContain(EMPTY_LIST);
  });

  it("changes one file when the exports are added, and brings the empty list back when they are removed", async () => {
    const dir = await projectWithListExport();
    await generate(dir);
    await writeProjectFile(dir, EXPORTS_FILE, EXPORTS_SOURCE);

    expect((await generate(dir)).changed).toEqual(["src/modules.generated.ts"]);
    expect((await generate(dir)).changed).toEqual([]);

    await rm(join(dir, EXPORTS_FILE));
    await generate(dir);
    expect(await modulesLines(dir)).toContain(EMPTY_LIST);
  });

  it.each([
    ["another export", "export const customerExports = [];\n"],
    ["a longer name", "export const listExportsTable = [];\n"],
    [
      "a private const",
      "const listExports = [];\nexport default listExports;\n",
    ],
    ["an exported type", "export type listExports = string[];\n"],
    ["a comment", "// export const listExports = [];\nexport const a = 1;\n"],
    ["an empty file", ""],
  ])("leaves out %s and says why", async (_form, source) => {
    const dir = await projectWithListExport();
    await writeProjectFile(dir, EXPORTS_FILE, source);
    const { notes } = await generate(dir);

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain(NOT_REGISTERED);
    expect(await modulesLines(dir)).toContain(EMPTY_LIST);
  });

  it.each([
    ["with exports", EXPORTS_SOURCE],
    ["without them", "export const other = [];\n"],
  ])(
    "writes no list and no note for a file %s in a project without the module list-export",
    async (_form, source) => {
      const dir = await projectWithAuthFiles({ customers: AUTH_SOURCE });
      await writeProjectFile(dir, EXPORTS_FILE, source);
      const { notes } = await generate(dir);
      const registry = await readModules(dir);

      expect(registry).not.toContain("moduleListExports");
      expect(registry).not.toContain("list-exports");
      expect(notes).toEqual([]);
    },
  );
});
