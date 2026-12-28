import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectWithAuthFiles,
  readServerRegistry,
  SERVER_REGISTRY,
  writeProjectFile,
} from "../../__tests__/auth-plugins-kit.js";
import {
  makeTempDir,
  removeTempDirs,
  snapshotDir,
} from "../../__tests__/helpers.js";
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

const EMPTY_LIST = "export const moduleWorkflows: never[] = [];";
const INVOICES_IMPORT =
  'import { workflows as invoicesWorkflows } from "@/features/invoices/workflows";';
const INVOICES_LIST =
  'export const moduleWorkflows = enabledModuleEntries([{ module: "invoices", value: invoicesWorkflows }], gatoConfig);';
const HELPER_IMPORT =
  'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";';
const INVOICES_FILE = "src/features/invoices/workflows.ts";
const WORKFLOWS_SOURCE = "export const workflows = [];\n";

const minimalFixture = join(
  dirname(fileURLToPath(import.meta.url)),
  "fixtures/minimal",
);

function moduleWith(
  name: string,
  flags: Partial<RegistryModule>,
): RegistryModule {
  return { name, ...base, ...flags };
}

function linesOf(modules: RegistryModule[]): string[] {
  return renderRegistry(modules, ["en"], {
    hasGatoConfig: true,
  }).serverRegistry.split("\n");
}

async function invoicesProject(): Promise<string> {
  return projectWithAuthFiles({
    invoices: "export const authPlugin = {};\n",
  });
}

afterEach(async () => {
  await removeTempDirs();
});

describe("renderRegistry: moduleWorkflows", () => {
  it("imports the workflows of a feature and lists them behind the filter of disabled modules", () => {
    const lines = linesOf([moduleWith("invoices", { hasWorkflows: true })]);

    expect(lines).toContain(INVOICES_IMPORT);
    expect(lines).toContain(INVOICES_LIST);
  });

  it("imports the filter when workflows are its only user", () => {
    expect(linesOf([moduleWith("invoices", { hasWorkflows: true })])).toContain(
      HELPER_IMPORT,
    );
  });

  it("does not import the filter when no feature needs it", () => {
    expect(
      linesOf([moduleWith("invoices", { hasWorkflows: false })]),
    ).not.toContain(HELPER_IMPORT);
  });

  it("writes an empty list and no import when no feature has workflows", () => {
    const lines = linesOf([moduleWith("invoices", { hasWorkflows: false })]);

    expect(lines).toContain(EMPTY_LIST);
    expect(lines.join("\n")).not.toContain("/workflows");
  });

  it("names the import after a hyphenated feature in camel case", () => {
    const lines = linesOf([moduleWith("sales-orders", { hasWorkflows: true })]);

    expect(lines).toContain(
      'import { workflows as salesOrdersWorkflows } from "@/features/sales-orders/workflows";',
    );
    expect(lines).toContain(
      'export const moduleWorkflows = enabledModuleEntries([{ module: "sales-orders", value: salesOrdersWorkflows }], gatoConfig);',
    );
  });

  it("keeps the order of the features and leaves out one without the file", () => {
    const lines = linesOf([
      moduleWith("requests", { hasWorkflows: true }),
      moduleWith("notes", { hasModuleTs: true }),
      moduleWith("invoices", { hasWorkflows: true }),
    ]);

    expect(lines).toContain(
      'export const moduleWorkflows = enabledModuleEntries([{ module: "requests", value: requestsWorkflows }, { module: "invoices", value: invoicesWorkflows }], gatoConfig);',
    );
    expect(lines.join("\n")).not.toContain("@/features/notes/workflows");
  });

  it("places the import after the sign-up handlers and the list right after signupHandlers", () => {
    const lines = linesOf([
      moduleWith("invoices", { hasSignupServer: true, hasWorkflows: true }),
    ]);

    expect(lines[lines.indexOf(INVOICES_IMPORT) - 1]).toBe(
      'import { signupHandler as invoicesSignupHandler } from "@/features/invoices/signup.server";',
    );
    expect(lines[lines.indexOf(INVOICES_LIST) - 1]).toBe(
      'export const signupHandlers = enabledModuleEntries([{ module: "invoices", value: invoicesSignupHandler }], gatoConfig);',
    );
  });

  it("keeps the workflows out of every other registry, so they never reach the browser", () => {
    const { serverRegistry, ...others } = renderRegistry(
      [moduleWith("invoices", { hasModuleTs: true, hasWorkflows: true })],
      ["en"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry).toContain("moduleWorkflows");
    expect(Object.values(others).join("\n")).not.toMatch(/workflows/i);
  });
});

describe("generate: detecting workflows.ts", () => {
  it("lists the workflows of a feature that has the file", async () => {
    const dir = await invoicesProject();
    await writeProjectFile(dir, INVOICES_FILE, WORKFLOWS_SOURCE);
    await generate(dir);
    const lines = (await readServerRegistry(dir)).split("\n");

    expect(lines).toContain(INVOICES_IMPORT);
    expect(lines).toContain(INVOICES_LIST);
  });

  it("writes an empty list when no feature has the file", async () => {
    const dir = await invoicesProject();
    await generate(dir);

    expect((await readServerRegistry(dir)).split("\n")).toContain(EMPTY_LIST);
  });

  it.each([
    "src/features/invoices/workflow.ts",
    "src/features/invoices/invoice-workflow.ts",
    "src/features/invoices/services/workflows.ts",
    "src/features/invoices/workflows/index.ts",
  ])("does not take %s for the registration", async (file) => {
    const dir = await invoicesProject();
    await writeProjectFile(dir, file, WORKFLOWS_SOURCE);
    await generate(dir);

    expect((await readServerRegistry(dir)).split("\n")).toContain(EMPTY_LIST);
  });

  it("changes only the server registry when the file is added", async () => {
    const dir = await invoicesProject();
    await generate(dir);
    await writeProjectFile(dir, INVOICES_FILE, WORKFLOWS_SOURCE);

    expect((await generate(dir)).changed).toEqual([SERVER_REGISTRY]);
  });

  it("brings the empty list back when the file is removed", async () => {
    const dir = await invoicesProject();
    await writeProjectFile(dir, INVOICES_FILE, WORKFLOWS_SOURCE);
    await generate(dir);
    expect(await readServerRegistry(dir)).toContain(INVOICES_LIST);
    await rm(join(dir, INVOICES_FILE));
    await generate(dir);

    expect((await readServerRegistry(dir)).split("\n")).toContain(EMPTY_LIST);
  });

  it("changes nothing on a second run", async () => {
    const dir = join(await makeTempDir("gato-generate-workflows-"), "minimal");
    await cp(minimalFixture, dir, { recursive: true });
    await writeFile(
      join(dir, "src/features/demo/workflows.ts"),
      WORKFLOWS_SOURCE,
    );
    await generate(dir);
    const snapshot = await snapshotDir(dir, []);

    expect(await readFile(join(dir, SERVER_REGISTRY), "utf8")).toContain(
      '{ module: "demo", value: demoWorkflows }',
    );
    expect((await generate(dir)).changed).toEqual([]);
    expect(await snapshotDir(dir, [])).toEqual(snapshot);
  });
});

const generatedRegistry = join(
  resolve(import.meta.dirname, "../../../../.."),
  SERVER_REGISTRY,
);

describe.skipIf(!existsSync(generatedRegistry))(SERVER_REGISTRY, () => {
  it("declares moduleWorkflows right after signupHandlers", () => {
    const lines = readFileSync(generatedRegistry, "utf8").split("\n");
    const handlersAt = lines.findIndex((line) =>
      line.startsWith("export const signupHandlers"),
    );

    expect(lines[handlersAt + 1]).toMatch(/^export const moduleWorkflows\b/);
  });
});
