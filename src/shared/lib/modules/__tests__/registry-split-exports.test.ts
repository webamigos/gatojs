import { describe, expect, it } from "vitest";

const LISTS_OF_OPTIONAL_MODULES = [
  "moduleFlags",
  "moduleListExports",
  "moduleShareTargets",
];

function exportsOf(registry: object): string[] {
  return Object.keys(registry)
    .filter((name) => !LISTS_OF_OPTIONAL_MODULES.includes(name))
    .sort();
}

describe("the split generated registries", () => {
  it("@/modules.generated exports the server registry lists plus moduleSlots", async () => {
    const registry = await import("@/modules.generated");
    expect(exportsOf(registry)).toEqual([
      "auditSinks",
      "authPlugins",
      "coreMessages",
      "env",
      "gatoConfig",
      "jobRuntimes",
      "logSinks",
      "mailTransportDescriptors",
      "messageNamespaces",
      "moduleCommandHooks",
      "moduleEnvSchemas",
      "moduleEvents",
      "moduleJobs",
      "moduleMailAttachmentSources",
      "moduleMailTransports",
      "moduleMessages",
      "moduleSchedules",
      "moduleSetups",
      "moduleSlots",
      "moduleSubscribers",
      "moduleWorkflows",
      "modules",
      "projectMessageOverrides",
      "signupFieldDefinitions",
      "signupHandlers",
    ]);
  });

  it("@/server-registry.generated exports the server lists, env and the message loaders, without slots", async () => {
    const registry = await import("@/server-registry.generated");
    expect(exportsOf(registry)).toEqual([
      "auditSinks",
      "authPlugins",
      "coreMessages",
      "env",
      "gatoConfig",
      "jobRuntimes",
      "logSinks",
      "mailTransportDescriptors",
      "messageNamespaces",
      "moduleCommandHooks",
      "moduleEnvSchemas",
      "moduleEvents",
      "moduleJobs",
      "moduleMailAttachmentSources",
      "moduleMailTransports",
      "moduleMessages",
      "moduleSchedules",
      "moduleSetups",
      "moduleSubscribers",
      "moduleWorkflows",
      "modules",
      "projectMessageOverrides",
      "signupFieldDefinitions",
      "signupHandlers",
    ]);
  });

  it("@/modules.data.generated exports only modules", async () => {
    const data = await import("@/modules.data.generated");
    expect(Object.keys(data)).toEqual(["modules"]);
  });

  it("@/modules.client.generated keeps its exports", async () => {
    const client = await import("@/modules.client.generated");
    expect(Object.keys(client).sort()).toEqual([
      "authClientPlugins",
      "clientComponentOverrides",
      "clientModuleSlots",
      "clientModules",
      "gatoBranding",
      "signupFields",
    ]);
  });

  it("every registry shares the one modules list of the data file", async () => {
    const { modules } = await import("@/modules.data.generated");
    const serverRegistry = await import("@/server-registry.generated");
    const registry = await import("@/modules.generated");
    const client = await import("@/modules.client.generated");
    expect(serverRegistry.modules).toBe(modules);
    expect(registry.modules).toBe(modules);
    expect(client.clientModules).toBe(modules);
  });

  it("modules.generated re-exports the server registry lists by reference", async () => {
    const serverRegistry = await import("@/server-registry.generated");
    const registry = await import("@/modules.generated");
    expect(registry.moduleEvents).toBe(serverRegistry.moduleEvents);
    expect(registry.moduleSubscribers).toBe(serverRegistry.moduleSubscribers);
    expect(registry.moduleJobs).toBe(serverRegistry.moduleJobs);
    expect(registry.jobRuntimes).toBe(serverRegistry.jobRuntimes);
    expect(registry.env).toBe(serverRegistry.env);
    expect(registry.gatoConfig).toBe(serverRegistry.gatoConfig);
  });
});
