import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { productFactsFor, requireTaxRate } from "../api";
import type { CatalogClient, CatalogContext } from "../services/catalog-client";
import {
  createWorld,
  SAVED_AT,
  seedProduct,
  seedTaxRate,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

let world: World;

async function within<T>(
  work: (db: CatalogClient, context: CatalogContext) => Promise<T>,
): Promise<T> {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => work(tx, context)),
  );
}

async function facts(ids: string[]) {
  const found = await within((db, context) =>
    productFactsFor(db, context, ids),
  );
  return Object.fromEntries(found);
}

function rate(id: string) {
  return within((db, context) => requireTaxRate(db, context, id));
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the facts about variants for another module", () => {
  it("have everything that a document copies", async () => {
    const { variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Cable",
      [{ code: "A1", name: "10 m" }],
      { description: "Copper" },
    );
    const work = await seedProduct(
      world.orgA,
      world.inA,
      "Work",
      [{ code: "W1" }],
      { unitId: world.inA.hour, taxRateId: world.inA.reduced },
    );

    expect(
      await facts([variantIds[0] ?? "", work.variantIds[0] ?? ""]),
    ).toStrictEqual({
      [variantIds[0] ?? ""]: {
        code: "A1",
        name: "Cable, 10 m",
        description: "Copper",
        unitName: "pcs",
        quantityDigits: 1,
        taxRateId: world.inA.standard,
        taxRateName: "Standard",
        taxPercent: "23",
      },
      [work.variantIds[0] ?? ""]: {
        code: "W1",
        name: "Work",
        description: "",
        unitName: "h",
        quantityDigits: 2,
        taxRateId: world.inA.reduced,
        taxRateName: "Reduced",
        taxPercent: "8.5",
      },
    });
  });

  it("leave out what is archived, foreign, unknown or not an id", async () => {
    const own = await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m", archivedAt: SAVED_AT },
      { code: "A3", name: "30 m" },
    ]);
    const old = await seedProduct(
      world.orgA,
      world.inA,
      "Old",
      [{ code: "O1" }],
      { archivedAt: SAVED_AT },
    );
    const foreign = await seedProduct(world.orgB, world.inB, "Foreign", [
      { code: "F1" },
    ]);

    const found = await facts([
      ...own.variantIds.slice(0, 2),
      ...old.variantIds,
      ...foreign.variantIds,
      UNKNOWN_ID,
      "A1",
      "",
    ]);

    expect(Object.keys(found)).toEqual([own.variantIds[0]]);
    expect(await facts([])).toEqual({});
  });

  it("are there for a product whose rate was archived later", async () => {
    const taxRateId = await seedTaxRate(world.orgA, "Former", "22", {
      archivedAt: SAVED_AT,
    });
    const { variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Tube",
      [{ code: "T1" }],
      { taxRateId },
    );

    expect(Object.values(await facts(variantIds))).toMatchObject([
      { taxRateName: "Former", taxPercent: "22" },
    ]);
  });
});

describe("a tax rate for another module", () => {
  it("has its name and its percent", async () => {
    expect(await rate(world.inA.standard)).toStrictEqual({
      id: world.inA.standard,
      name: "Standard",
      percent: "23",
    });
    expect(await rate(world.inA.reduced)).toMatchObject({ percent: "8.5" });
  });

  it.each([
    [
      "an archived one",
      () => seedTaxRate(world.orgA, "Old", "22", { archivedAt: SAVED_AT }),
    ],
    ["one of B", () => world.inB.standard],
    ["an unknown one", () => UNKNOWN_ID],
    ["a text that is not an id", () => "23%"],
  ])("is not %s", async (_name, id) => {
    await expect(rate(await id())).rejects.toMatchObject({
      name: "DomainError",
      code: "catalog.tax-rate-not-found",
    });
  });
});
