import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShareTarget } from "../define-share-target";
import { formTarget, quoteTarget, targetsOf } from "./share-links-fixture";

type Entry = {
  module: string;
  value: { load: () => Promise<{ shareTargets: readonly ShareTarget[] }> };
};

beforeEach(() => {
  vi.resetModules();
});

async function registryOf(...moduleShareTargets: Entry[]) {
  vi.doMock("@/server-registry.generated", () => ({
    gatoConfig: {},
    moduleShareTargets,
  }));
  return import("../registry");
}

function target(key: string): ShareTarget {
  return { ...quoteTarget, key };
}

function refusalNaming(key: string) {
  return { name: "ShareLinkError", message: expect.stringContaining(key) };
}

describe("the targets in the code", () => {
  it("are empty when no feature has one", async () => {
    const { registeredShareTargets } = await registryOf();

    expect(await registeredShareTargets()).toEqual([]);
  });

  it("are the targets of all features in the order of the registry", async () => {
    const { registeredShareTargets } = await registryOf(
      targetsOf("quotes", quoteTarget, formTarget),
      targetsOf("documents", target("documents.file")),
      targetsOf("sales-orders", target("sales-orders.version")),
    );

    expect((await registeredShareTargets()).map(({ key }) => key)).toEqual([
      "quotes.version",
      "quotes.form",
      "documents.file",
      "sales-orders.version",
    ]);
  });

  it("are loaded only when somebody asks for them", async () => {
    const { registeredShareTargets } = await registryOf({
      module: "quotes",
      value: {
        load: async () => {
          throw new Error("broken file of quotes");
        },
      },
    });

    await expect(registeredShareTargets()).rejects.toThrow(
      "broken file of quotes",
    );
  });

  it("are refused when one feature has two with one key", async () => {
    const { registeredShareTargets } = await registryOf(
      targetsOf("quotes", quoteTarget, formTarget, target("quotes.version")),
    );

    await expect(registeredShareTargets()).rejects.toMatchObject(
      refusalNaming("quotes.version"),
    );
  });

  it.each([
    ["quotes", "documents.file"],
    ["quotes", "quotes-archive.file"],
    ["quotes-archive", "quotes.file"],
    ["quotes", "my-quotes.file"],
  ])(
    "are refused when the feature %s has the key %s",
    async (module, foreignKey) => {
      const { registeredShareTargets } = await registryOf(
        targetsOf(module, target(foreignKey)),
      );

      await expect(registeredShareTargets()).rejects.toMatchObject(
        refusalNaming(foreignKey),
      );
    },
  );
});

describe("one target", () => {
  it("is found by its key", async () => {
    const { findShareTarget } = await registryOf(
      targetsOf("quotes", quoteTarget, formTarget),
    );
    const found = await findShareTarget("quotes.form");

    expect(found.key).toBe("quotes.form");
    expect(found.path("abc")).toBe("/shared/forms/abc");
  });

  it.each(["quotes.versions", "quotes", "", "toString", "documents.file"])(
    "is refused with the unknown key %j",
    async (key) => {
      const { findShareTarget } = await registryOf(
        targetsOf("quotes", quoteTarget),
      );

      await expect(findShareTarget(key)).rejects.toMatchObject(
        refusalNaming(key),
      );
    },
  );
});
