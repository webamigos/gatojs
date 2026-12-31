import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectWithAuthFiles,
  readServerRegistry,
  SERVER_REGISTRY,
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

const EMPTY_LIST = "export const moduleFlags: never[] = [];";
const PROJECTS_IMPORT =
  'import { flags as projectsFlags } from "@/features/projects/flags";';
const PROJECTS_LIST =
  'export const moduleFlags = enabledModuleEntries([{ module: "projects", value: projectsFlags }], gatoConfig);';
const HELPER_IMPORT =
  'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";';
const FLAGS_FILE = "src/features/projects/flags.ts";
const FLAGS_SOURCE = "export const flags = [];\n";
const NOT_REGISTERED =
  "src/features/projects/flags.ts is not registered: it does not export flags.";
const AUTH_SOURCE = "export const authPlugin = {};\n";

function moduleWith(
  name: string,
  flags: Partial<RegistryModule>,
): RegistryModule {
  return { name, ...base, ...flags };
}

const flagsModule = moduleWith("feature-flags", {});

function linesOf(modules: RegistryModule[]): string[] {
  return renderRegistry(modules, ["en"], {
    hasGatoConfig: true,
  }).serverRegistry.split("\n");
}

function projectWithFlagsModule(): Promise<string> {
  return projectWithAuthFiles({
    "feature-flags": AUTH_SOURCE,
    projects: AUTH_SOURCE,
  });
}

async function registryLines(dir: string): Promise<string[]> {
  return (await readServerRegistry(dir)).split("\n");
}

afterEach(async () => {
  await removeTempDirs();
});

describe("renderRegistry: moduleFlags", () => {
  it("lists the flags of a feature behind the filter of disabled modules", () => {
    const lines = linesOf([
      flagsModule,
      moduleWith("projects", { hasFlags: true }),
    ]);

    expect(lines).toContain(PROJECTS_IMPORT);
    expect(lines).toContain(PROJECTS_LIST);
  });

  it("imports the filter when flags are its only user", () => {
    expect(
      linesOf([flagsModule, moduleWith("projects", { hasFlags: true })]),
    ).toContain(HELPER_IMPORT);
  });

  it("writes an empty list and no import when no feature has flags", () => {
    const lines = linesOf([
      flagsModule,
      moduleWith("projects", { hasFlags: false }),
      moduleWith("invoices", {}),
    ]);

    expect(lines).toContain(EMPTY_LIST);
    expect(lines.join("\n")).not.toContain("/flags");
    expect(lines).not.toContain(HELPER_IMPORT);
  });

  it("keeps the order of the features and the name of a hyphenated one", () => {
    const lines = linesOf([
      moduleWith("sales-orders", { hasFlags: true }),
      flagsModule,
      moduleWith("notes", { hasModuleTs: true }),
      moduleWith("projects", { hasFlags: true }),
    ]);

    expect(lines).toContain(
      'import { flags as salesOrdersFlags } from "@/features/sales-orders/flags";',
    );
    expect(lines).toContain(
      'export const moduleFlags = enabledModuleEntries([{ module: "sales-orders", value: salesOrdersFlags }, { module: "projects", value: projectsFlags }], gatoConfig);',
    );
    expect(lines.join("\n")).not.toContain("@/features/notes/flags");
  });

  it("writes no list and no import without the module feature-flags", () => {
    const lines = linesOf([moduleWith("projects", { hasFlags: true })]);

    expect(lines.join("\n")).not.toContain("moduleFlags");
    expect(lines.join("\n")).not.toContain("/flags");
    expect(lines).not.toContain(HELPER_IMPORT);
  });

  it("keeps the flags out of every other registry, so they never reach the browser", () => {
    const { serverRegistry, ...others } = renderRegistry(
      [
        flagsModule,
        moduleWith("projects", { hasModuleTs: true, hasFlags: true }),
      ],
      ["en"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry).toContain("moduleFlags");
    expect(Object.values(others).join("\n")).not.toMatch(/flags/i);
  });
});

describe("generate: detecting flags.ts", () => {
  it.each([
    ["a const", FLAGS_SOURCE],
    ["a typed const", "export const flags: readonly Flag[] = [];\n"],
    ["a list", "const flags = [];\nexport { flags };\n"],
  ])("registers %s without a note", async (_form, source) => {
    const dir = await projectWithFlagsModule();
    await writeProjectFile(dir, FLAGS_FILE, source);
    const { notes } = await generate(dir);
    const lines = await registryLines(dir);

    expect(lines).toContain(PROJECTS_IMPORT);
    expect(lines).toContain(PROJECTS_LIST);
    expect(notes).toEqual([]);
  });

  it("writes an empty list when no feature has the file", async () => {
    const dir = await projectWithFlagsModule();
    const { notes } = await generate(dir);

    expect(await registryLines(dir)).toContain(EMPTY_LIST);
    expect(notes).toEqual([]);
  });

  it.each([
    "src/features/projects/flag.ts",
    "src/features/projects/services/flags.ts",
    "src/features/projects/flags/index.ts",
  ])("does not take %s for the registration", async (file) => {
    const dir = await projectWithFlagsModule();
    await writeProjectFile(dir, file, FLAGS_SOURCE);
    await generate(dir);

    expect(await registryLines(dir)).toContain(EMPTY_LIST);
  });

  it("changes only the server registry when the file is added, and brings the empty list back when it is removed", async () => {
    const dir = await projectWithFlagsModule();
    await generate(dir);
    await writeProjectFile(dir, FLAGS_FILE, FLAGS_SOURCE);
    expect((await generate(dir)).changed).toEqual([SERVER_REGISTRY]);
    expect((await generate(dir)).changed).toEqual([]);

    await rm(join(dir, FLAGS_FILE));
    await generate(dir);
    expect(await registryLines(dir)).toContain(EMPTY_LIST);
  });

  it.each([
    ["another export", "export const projectFlags = [];\n"],
    ["a longer name", "export const flagsTable = [];\n"],
    ["a private const", "const flags = [];\nexport default flags;\n"],
    ["an exported type", "export type flags = string[];\n"],
    ["a comment", "// export const flags = [];\nexport const a = 1;\n"],
    ["an empty file", ""],
  ])("leaves out %s and says why", async (_form, source) => {
    const dir = await projectWithFlagsModule();
    await writeProjectFile(dir, FLAGS_FILE, source);
    const { notes } = await generate(dir);
    const registry = await readServerRegistry(dir);

    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain(NOT_REGISTERED);
    expect(registry.split("\n")).toContain(EMPTY_LIST);
    expect(registry).not.toContain("@/features/projects/flags");
  });

  it("writes no list and no import in a project without the module feature-flags", async () => {
    const dir = await projectWithAuthFiles({ projects: AUTH_SOURCE });
    await writeProjectFile(dir, FLAGS_FILE, FLAGS_SOURCE);
    await generate(dir);
    const registry = await readServerRegistry(dir);

    expect(registry).not.toContain("moduleFlags");
    expect(registry).not.toContain("@/features/projects/flags");
  });
});
