import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleKey } from "@/extension-points.generated";
import {
  defineListExport,
  defineListSource,
  type ListExport,
} from "@/shared/lib/list/list-export";
import { enabledModuleEntries } from "@/shared/lib/modules/gato-config";

interface Entry {
  module: string;
  value: { load: () => Promise<{ listExports: ListExport<never>[] }> };
}

const registry = vi.hoisted(() => ({ entries: [] as unknown[] }));

vi.mock("@/modules.generated", () => ({
  moduleListExports: registry.entries,
}));

import listExportModule from "../module";
import { findListExport } from "../registry";
import { MESSAGES } from "./export-intl-fixture";

function listExport(module: string, key: string): ListExport<never> {
  return defineListExport<never>({
    key,
    source: defineListSource<never>({
      module: module as ModuleKey,
      groups: () => [
        { count: () => Promise.resolve(0), find: () => Promise.resolve([]) },
      ],
    }),
    permission: "organizations.view-members",
    columns: [{ key: "name", type: "text", value: () => null }],
  });
}

const customerList = listExport("customers", "customers.list");
const customerDebts = listExport("customers", "customers.debts");
const archivedCustomers = listExport(
  "customers-archive",
  "customers-archive.list",
);

function entry(module: string, listExports: ListExport<never>[]): Entry {
  return { module, value: { load: async () => ({ listExports }) } };
}

function brokenEntry(module: string): Entry {
  return {
    module,
    value: { load: () => Promise.reject(new Error(`${module} was loaded`)) },
  };
}

function register(...entries: Entry[]) {
  registry.entries.splice(0, registry.entries.length, ...entries);
}

beforeEach(() => register());

describe("the exports in the code", () => {
  it("are found by the whole key", async () => {
    register(
      entry("customers-archive", [archivedCustomers]),
      entry("customers", [customerDebts, customerList]),
    );

    expect((await findListExport("customers.list"))?.key).toBe(
      "customers.list",
    );
    expect((await findListExport("customers.debts"))?.key).toBe(
      "customers.debts",
    );
    expect((await findListExport("customers-archive.list"))?.key).toBe(
      "customers-archive.list",
    );
  });

  it.each([
    "customers.other",
    "customers.list.more",
    "customers.",
    "customers",
    ".list",
    "",
    "invoices.list",
    "Customers.list",
    "constructor.list",
    "customers.LIST",
  ])("do not have the key %j", async (key) => {
    register(entry("customers", [customerList]));

    expect(await findListExport(key)).toBeNull();
  });

  it("are empty when no feature has the file", async () => {
    expect(await findListExport("customers.list")).toBeNull();
  });

  it("are loaded only from the feature named in the key", async () => {
    register(
      brokenEntry("invoices"),
      entry("customers", [customerList]),
      brokenEntry("customers-archive"),
    );

    expect((await findListExport("customers.list"))?.key).toBe(
      "customers.list",
    );
    expect(await findListExport("projects.list")).toBeNull();
  });

  it("do not hide a file that cannot be loaded behind an unknown key", async () => {
    register(brokenEntry("customers"));

    await expect(findListExport("customers.list")).rejects.toThrow(
      "customers was loaded",
    );
  });

  it.each(["customers.list", "customers.debts"])(
    "are refused for %s when two exports of the feature have one key",
    async (asked) => {
      register(entry("customers", [customerList, customerDebts, customerList]));

      await expect(findListExport(asked)).rejects.toMatchObject({
        name: "ListExportError",
        message: expect.stringContaining("customers.list"),
      });
    },
  );

  it("are refused when a feature registers the export of another module", async () => {
    register(entry("customers", [customerList, archivedCustomers]));

    await expect(findListExport("customers.list")).rejects.toMatchObject({
      name: "ListExportError",
      message: expect.stringContaining("customers-archive.list"),
    });
  });

  it("do not have the exports of a disabled feature", async () => {
    register(
      ...enabledModuleEntries([entry("customers", [customerList])], {
        modules: { customers: { enabled: false } },
      }),
    );

    expect(await findListExport("customers.list")).toBeNull();
  });
});

describe("the action in the change log", () => {
  it("is declared with a label in both languages", () => {
    const actions = listExportModule.auditActions ?? [];

    expect(actions.map(({ action }) => action)).toEqual([
      "list-export.downloaded",
    ]);
    const labelKey = actions[0]!.labelKey;
    expect(MESSAGES.en["list-export"]).toHaveProperty(
      [labelKey],
      expect.stringMatching(/\S/),
    );
    expect(MESSAGES.pl["list-export"]).toHaveProperty(
      [labelKey],
      expect.stringMatching(/\S/),
    );
  });
});
