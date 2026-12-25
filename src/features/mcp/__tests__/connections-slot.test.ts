import { afterEach, describe, expect, it, vi } from "vitest";

const { config } = vi.hoisted(() => ({
  config: { modules: {} as Record<string, { enabled: boolean }> },
}));

vi.mock("@/gato.config", () => ({ default: config }));

async function sectionsOfTheModule() {
  vi.resetModules();
  const { moduleSlots } = await import("@/modules.generated");
  return moduleSlots.filter(({ module }) => module === "mcp");
}

afterEach(() => {
  config.modules = {};
});

describe("the mcp module on the account page", () => {
  it("adds one section, open to every role, because a role may lose the right to connect", async () => {
    const sections = await sectionsOfTheModule();

    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ slot: "account.sections" });
    expect(sections[0]?.roles).toBeUndefined();
  });

  it("adds nothing when it is off", async () => {
    config.modules = { mcp: { enabled: false } };

    expect(await sectionsOfTheModule()).toEqual([]);
  });
});
