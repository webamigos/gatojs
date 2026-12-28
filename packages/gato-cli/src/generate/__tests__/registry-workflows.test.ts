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
import {
  moduleSource,
  NOT_CHECKED_NOTE,
} from "../../__tests__/nav-icons-kit.js";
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
const STATIC_IMPORT = /^import .*\/workflows";$/m;
const INVOICES_LIST =
  'export const moduleWorkflows = enabledModuleEntries([{ module: "invoices", value: { load: () => import("@/features/invoices/workflows") } }], gatoConfig);';
const HELPER_IMPORT =
  'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";';
const INVOICES_FILE = "src/features/invoices/workflows.ts";
const WORKFLOWS_SOURCE = "export const workflows = [];\n";
const NOT_REGISTERED =
  "src/features/invoices/workflows.ts is not registered: it does not export workflows. Write: export const workflows = defineWorkflows([...]), or rename the file if it registers no workflows.";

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
  it("lists a loader of the workflows of a feature behind the filter of disabled modules", () => {
    expect(linesOf([moduleWith("invoices", { hasWorkflows: true })])).toContain(
      INVOICES_LIST,
    );
  });

  it("imports no workflows.ts when the registry loads, so a definition can import the registry", () => {
    const text = linesOf([
      moduleWith("invoices", { hasWorkflows: true }),
      moduleWith("requests", { hasWorkflows: true }),
    ]).join("\n");

    expect(text).toContain('import("@/features/invoices/workflows")');
    expect(text).not.toMatch(STATIC_IMPORT);
    expect(text).not.toContain("invoicesWorkflows");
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

  it("keeps the name of a hyphenated feature in the path", () => {
    const lines = linesOf([moduleWith("sales-orders", { hasWorkflows: true })]);

    expect(lines).toContain(
      'export const moduleWorkflows = enabledModuleEntries([{ module: "sales-orders", value: { load: () => import("@/features/sales-orders/workflows") } }], gatoConfig);',
    );
  });

  it("keeps the order of the features and leaves out one without the file", () => {
    const lines = linesOf([
      moduleWith("requests", { hasWorkflows: true }),
      moduleWith("notes", { hasModuleTs: true }),
      moduleWith("invoices", { hasWorkflows: true }),
    ]);

    expect(lines).toContain(
      'export const moduleWorkflows = enabledModuleEntries([{ module: "requests", value: { load: () => import("@/features/requests/workflows") } }, { module: "invoices", value: { load: () => import("@/features/invoices/workflows") } }], gatoConfig);',
    );
    expect(lines.join("\n")).not.toContain("@/features/notes/workflows");
  });

  it("places the list right after signupHandlers", () => {
    const lines = linesOf([
      moduleWith("invoices", { hasSignupServer: true, hasWorkflows: true }),
    ]);

    expect(lines).toContain(INVOICES_LIST);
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

    expect((await readServerRegistry(dir)).split("\n")).toContain(
      INVOICES_LIST,
    );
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
      '{ module: "demo", value: { load: () => import("@/features/demo/workflows") } }',
    );
    expect((await generate(dir)).changed).toEqual([]);
    expect(await snapshotDir(dir, [])).toEqual(snapshot);
  });
});

describe("generate: a workflows.ts that exports workflows", () => {
  it.each([
    ["a const", "export const workflows = defineWorkflows([]);\n"],
    [
      "a typed const",
      "export const workflows: readonly RegisteredWorkflow[] = [];\n",
    ],
    ["a list", "const workflows = [];\nexport { workflows };\n"],
    ["a renamed export", "const list = [];\nexport { list as workflows };\n"],
    ["a re-export", 'export { workflows } from "./registrations";\n'],
  ])("registers %s without a note", async (_form, source) => {
    const dir = await invoicesProject();
    await writeProjectFile(dir, INVOICES_FILE, source);
    const { notes } = await generate(dir);

    expect((await readServerRegistry(dir)).split("\n")).toContain(
      INVOICES_LIST,
    );
    expect(notes).toEqual([]);
  });
});

describe("generate: a workflows.ts that does not export workflows", () => {
  it.each([
    ["another export", "export const invoiceWorkflows = [];\n"],
    ["a longer name", "export const workflowsTable = [];\n"],
    ["a private const", "const workflows = [];\nexport default workflows;\n"],
    [
      "workflows exported under another name",
      "const workflows = [];\nexport { workflows as list };\n",
    ],
    ["an exported type", "export type workflows = string[];\n"],
    ["a type-only export list", 'export type { workflows } from "./types";\n'],
    ["an export star", 'export * from "./registrations";\n'],
    ["a comment", "// export const workflows = [];\nexport const a = 1;\n"],
    ["an empty file", ""],
  ])("leaves out %s and says why", async (_form, source) => {
    const dir = await invoicesProject();
    await writeProjectFile(dir, INVOICES_FILE, source);
    const { notes } = await generate(dir);
    const registry = await readServerRegistry(dir);

    expect(notes).toEqual([NOT_REGISTERED]);
    expect(registry.split("\n")).toContain(EMPTY_LIST);
    expect(registry).not.toContain("@/features/invoices/workflows");
  });

  it("repeats the note on a second run that changes nothing", async () => {
    const dir = await invoicesProject();
    await writeProjectFile(dir, INVOICES_FILE, "export const list = [];\n");
    await generate(dir);
    const second = await generate(dir);

    expect(second.changed).toEqual([]);
    expect(second.notes).toEqual([NOT_REGISTERED]);
  });

  it("still registers the other features and names only the wrong file", async () => {
    const dir = await projectWithAuthFiles({
      requests: "export const authPlugin = {};\n",
      invoices: "export const authPlugin = {};\n",
    });
    await writeProjectFile(
      dir,
      "src/features/requests/workflows.ts",
      "export const list = [];\n",
    );
    await writeProjectFile(dir, INVOICES_FILE, WORKFLOWS_SOURCE);
    const { notes } = await generate(dir);

    expect((await readServerRegistry(dir)).split("\n")).toContain(
      INVOICES_LIST,
    );
    expect(notes).toEqual([
      "src/features/requests/workflows.ts is not registered: it does not export workflows. Write: export const workflows = defineWorkflows([...]), or rename the file if it registers no workflows.",
    ]);
  });

  it("gives the note next to a note about icons", async () => {
    const dir = await invoicesProject();
    await writeProjectFile(
      dir,
      "src/features/invoices/module.ts",
      moduleSource("receipt"),
    );
    await writeProjectFile(dir, INVOICES_FILE, "export const list = [];\n");
    const { notes } = await generate(dir);

    expect(notes).toHaveLength(2);
    expect(notes).toContain(NOT_CHECKED_NOTE);
    expect(notes).toContain(NOT_REGISTERED);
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
