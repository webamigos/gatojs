import { beforeEach, describe, expect, it, vi } from "vitest";
import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";
import { defineFlag } from "../define-flag";
import { aiSummary, pdfExport } from "./flags-fixture";

type Entries = { module: string; value: unknown[] }[];

beforeEach(() => {
  vi.resetModules();
});

async function registered(moduleFlags: Entries) {
  vi.doMock("@/server-registry.generated", () => ({
    gatoConfig: {},
    moduleFlags,
  }));
  const { registeredFlags } = await import("../registry");
  return registeredFlags();
}

function flag(key: string) {
  return defineFlag({
    key,
    label: { en: key },
    default: false,
    removeBy: "2027-06-30",
  });
}

describe("the flags in the code", () => {
  it("are empty when no feature has a flag", async () => {
    expect(await registered([])).toEqual([]);
  });

  it("are the flags of all features in the order of the registry", async () => {
    const flags = await registered([
      { module: "projects", value: [pdfExport, aiSummary] },
      { module: "invoices", value: [flag("invoices.new-list")] },
      { module: "sales-orders", value: [flag("sales-orders.new-list")] },
    ]);

    expect(flags.map(({ key }) => key)).toEqual([
      "projects.pdf-export",
      "projects.ai-summary",
      "invoices.new-list",
      "sales-orders.new-list",
    ]);
  });

  it("are refused when two flags have one key", async () => {
    await expect(
      registered([
        {
          module: "projects",
          value: [aiSummary, pdfExport, flag("projects.ai-summary")],
        },
      ]),
    ).rejects.toThrow("projects.ai-summary");
  });

  it("may have the same name in two features", async () => {
    const flags = await registered([
      { module: "invoices", value: [flag("invoices.new-list")] },
      { module: "projects", value: [flag("projects.new-list")] },
    ]);

    expect(flags).toHaveLength(2);
  });

  it("are refused when a key starts with the key of another feature", async () => {
    await expect(
      registered([
        { module: "projects", value: [aiSummary] },
        { module: "invoices", value: [flag("projects.new-list")] },
      ]),
    ).rejects.toThrow("projects.new-list");
  });

  it.each([
    ["projects", "projects-archive.new-list"],
    ["projects-archive", "projects.new-list"],
  ])("are refused when the feature %s has the key %s", async (module, key) => {
    await expect(registered([{ module, value: [flag(key)] }])).rejects.toThrow(
      key,
    );
  });

  it("do not have the flags of a disabled feature", () => {
    expect(
      enabledModuleEntries(
        [
          { module: "projects", value: [aiSummary] },
          { module: "invoices", value: [flag("invoices.new-list")] },
        ],
        { modules: { projects: { enabled: false } } },
      ).map(({ module }) => module),
    ).toEqual(["invoices"]);
  });
});
