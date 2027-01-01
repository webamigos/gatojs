import { readFile, rm } from "node:fs/promises";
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

const EMPTY_LIST = "export const moduleShareTargets: never[] = [];";
const PROJECTS_LIST =
  'export const moduleShareTargets = enabledModuleEntries([{ module: "projects", value: { load: () => import("@/features/projects/share-targets") } }], gatoConfig);';
const TWO_LISTS =
  'export const moduleShareTargets = enabledModuleEntries([{ module: "sales-orders", value: { load: () => import("@/features/sales-orders/share-targets") } }, { module: "projects", value: { load: () => import("@/features/projects/share-targets") } }], gatoConfig);';
const HELPER_IMPORT =
  'import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";';
const TARGETS_FILE = "src/features/projects/share-targets.ts";
const TARGETS_SOURCE = "export const shareTargets = [];\n";
const NOT_REGISTERED =
  "src/features/projects/share-targets.ts is not registered: it does not export shareTargets. Write: export const shareTargets = [...] with the targets from defineShareTarget, or rename the file if it defines no targets.";
const AUTH_SOURCE = "export const authPlugin = {};\n";

function moduleWith(
  name: string,
  flags: Partial<RegistryModule>,
): RegistryModule {
  return { name, ...base, ...flags };
}

const shareLinksModule = moduleWith("share-links", {});
const projects = moduleWith("projects", { hasShareTargets: true });

function linesOf(modules: RegistryModule[]): string[] {
  return renderRegistry(modules, ["en"], {
    hasGatoConfig: true,
  }).serverRegistry.split("\n");
}

function projectWithShareLinks(): Promise<string> {
  return projectWithAuthFiles({
    "share-links": AUTH_SOURCE,
    projects: AUTH_SOURCE,
  });
}

async function registryLines(dir: string): Promise<string[]> {
  return (await readServerRegistry(dir)).split("\n");
}

afterEach(async () => {
  await removeTempDirs();
});

describe("renderRegistry: moduleShareTargets", () => {
  it("lists a lazy loader of a feature behind the filter of disabled modules", () => {
    expect(linesOf([shareLinksModule, projects])).toContain(PROJECTS_LIST);
  });

  it("imports the filter once when share targets are its only user", () => {
    const lines = linesOf([shareLinksModule, projects]);

    expect(lines.filter((line) => line === HELPER_IMPORT)).toHaveLength(1);
  });

  it("loads the file of a feature only on demand, never with a static import", () => {
    const text = linesOf([shareLinksModule, projects]).join("\n");

    expect(text.split("@/features/projects/share-targets")).toHaveLength(2);
    expect(text).toContain('import("@/features/projects/share-targets")');
  });

  it("writes an empty list and no filter when no feature has targets", () => {
    const lines = linesOf([
      shareLinksModule,
      moduleWith("projects", { hasShareTargets: false }),
      moduleWith("invoices", {}),
    ]);

    expect(lines).toContain(EMPTY_LIST);
    expect(lines).not.toContain(HELPER_IMPORT);
  });

  it("keeps the order of the modules and leaves out one without targets", () => {
    expect(
      linesOf([
        moduleWith("sales-orders", { hasShareTargets: true }),
        shareLinksModule,
        moduleWith("notes", { hasModuleTs: true }),
        projects,
      ]),
    ).toContain(TWO_LISTS);
  });

  it("writes no list and no filter without the module share-links", () => {
    const lines = linesOf([projects]);

    expect(lines.join("\n")).not.toContain("moduleShareTargets");
    expect(lines.join("\n")).not.toContain("share-targets");
    expect(lines).not.toContain(HELPER_IMPORT);
  });

  it("keeps the targets out of every other registry", () => {
    const { serverRegistry, ...others } = renderRegistry(
      [shareLinksModule, projects],
      ["en"],
      { hasGatoConfig: true },
    );

    expect(serverRegistry).toContain("moduleShareTargets");
    expect(Object.values(others).join("\n")).not.toMatch(
      /share-targets|shareTargets/i,
    );
  });
});

describe("generate: detecting share-targets.ts", () => {
  it.each([
    ["a const", TARGETS_SOURCE],
    ["a typed const", "export const shareTargets: readonly unknown[] = [];\n"],
    ["a list", "const shareTargets = [];\nexport { shareTargets };\n"],
  ])("registers %s without a note", async (_form, source) => {
    const dir = await projectWithShareLinks();
    await writeProjectFile(dir, TARGETS_FILE, source);
    const { notes } = await generate(dir);

    expect(await registryLines(dir)).toContain(PROJECTS_LIST);
    expect(
      await readFile(join(dir, "src/modules.generated.ts"), "utf8"),
    ).not.toContain("hareTargets");
    expect(notes).toEqual([]);
  });

  it("writes an empty list and no note when no feature has the file", async () => {
    const dir = await projectWithShareLinks();
    const { notes } = await generate(dir);

    expect(await registryLines(dir)).toContain(EMPTY_LIST);
    expect(notes).toEqual([]);
  });

  it.each([
    "src/features/projects/share-target.ts",
    "src/features/projects/services/share-targets.ts",
    "src/features/projects/share-targets/index.ts",
  ])("does not take %s for the registration", async (file) => {
    const dir = await projectWithShareLinks();
    await writeProjectFile(dir, file, TARGETS_SOURCE);
    const { notes } = await generate(dir);

    expect(await registryLines(dir)).toContain(EMPTY_LIST);
    expect(notes).toEqual([]);
  });

  it("changes only the server registry when the file is added, and brings the empty list back when it is removed", async () => {
    const dir = await projectWithShareLinks();
    await generate(dir);
    await writeProjectFile(dir, TARGETS_FILE, TARGETS_SOURCE);

    expect((await generate(dir)).changed).toEqual([SERVER_REGISTRY]);
    expect((await generate(dir)).changed).toEqual([]);

    await rm(join(dir, TARGETS_FILE));
    await generate(dir);
    expect(await registryLines(dir)).toContain(EMPTY_LIST);
  });

  it.each([
    ["another export", "export const projectTargets = [];\n"],
    ["a longer name", "export const shareTargetsTable = [];\n"],
    [
      "a private const",
      "const shareTargets = [];\nexport default shareTargets;\n",
    ],
    ["an exported type", "export type shareTargets = string[];\n"],
    [
      "a type in an export list",
      "type shareTargets = string[];\nexport type { shareTargets };\n",
    ],
    ["a comment", "// export const shareTargets = [];\nexport const a = 1;\n"],
    ["an empty file", ""],
  ])("leaves out %s and says why", async (_form, source) => {
    const dir = await projectWithShareLinks();
    await writeProjectFile(dir, TARGETS_FILE, source);
    const { notes } = await generate(dir);
    const registry = await readServerRegistry(dir);

    expect(notes).toEqual([NOT_REGISTERED]);
    expect(registry.split("\n")).toContain(EMPTY_LIST);
    expect(registry).not.toContain("@/features/projects/share-targets");
  });

  it.each([
    ["with targets", TARGETS_SOURCE],
    ["without them", "export const other = [];\n"],
  ])(
    "writes no list and no note for a file %s in a project without the module share-links",
    async (_form, source) => {
      const dir = await projectWithAuthFiles({ projects: AUTH_SOURCE });
      await writeProjectFile(dir, TARGETS_FILE, source);
      const { notes } = await generate(dir);
      const registry = await readServerRegistry(dir);

      expect(registry).not.toContain("moduleShareTargets");
      expect(registry).not.toContain("share-targets");
      expect(notes).toEqual([]);
    },
  );
});
