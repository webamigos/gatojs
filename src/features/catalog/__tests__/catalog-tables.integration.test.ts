import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  createWorld,
  type Dictionaries,
  SAVED_AT,
  seedGroup,
  seedPriceList,
  seedProduct,
  seedSettings,
  storedCatalog,
} from "./catalog-fixture";
import { seedCosts, storedCosts, storedMinimum } from "./costs-fixture";

async function fill(
  organizationId: string,
  dictionaries: Dictionaries,
): Promise<void> {
  await seedSettings(organizationId, {
    defaultUnitId: dictionaries.pcs,
    defaultTaxRateId: dictionaries.standard,
  });
  const cable = await seedProduct(organizationId, dictionaries, "Cable", [
    { code: "A1", name: "10 m" },
    { code: "A2", name: "20 m", archivedAt: SAVED_AT },
  ]);
  await seedProduct(organizationId, dictionaries, "Old", [{ code: "O1" }], {
    archivedAt: SAVED_AT,
  });
  const wholesale = await seedGroup(organizationId, "Wholesale", "wholesale");
  await seedPriceList(organizationId, "Standard", {
    groupIds: [wholesale],
    prices: [[cable.variantIds[0] ?? "", "0", "20"]],
  });
  await seedPriceList(organizationId, "Former", { archivedAt: SAVED_AT });
  await seedCosts(organizationId, cable.id, {
    minimum: "20",
    costs: [
      [cable.variantIds[0] ?? "", "80"],
      [cable.variantIds[1] ?? "", "90"],
    ],
  });
}

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the tables of the catalog", () => {
  it("lose everything of a deleted organization and nothing of another one", async () => {
    const { orgA, orgB, inA, inB } = await createWorld();
    await fill(orgA, inA);
    await fill(orgB, inB);
    const ofB = await storedCatalog(orgB);

    await prisma.organization.delete({ where: { id: orgA } });

    expect(await storedCatalog(orgA)).toEqual({
      units: [],
      taxRates: [],
      settings: [],
      products: [],
      variants: [],
      priceLists: [],
      priceListGroups: [],
      prices: [],
      costs: [],
      margins: [],
    });
    expect(ofB.variants).toHaveLength(3);
    expect(ofB.priceLists).toHaveLength(2);
    expect(ofB.priceListGroups).toHaveLength(1);
    expect(ofB.prices).toHaveLength(1);
    expect(ofB.costs).toHaveLength(2);
    expect(ofB.margins).toHaveLength(1);
    expect(await storedCatalog(orgB)).toEqual(ofB);
  });

  it("lose the cost of a deleted variant, and the lowest margin with the product", async () => {
    const { orgA, inA } = await createWorld();
    const { id, variantIds } = await seedProduct(orgA, inA, "Cable", [
      { code: "A1", name: "10 m" },
      { code: "A2", name: "20 m" },
    ]);
    const [first = "", second = ""] = variantIds;
    await seedCosts(orgA, id, {
      minimum: "20",
      costs: [
        [first, "80"],
        [second, "90"],
      ],
    });

    await withoutTenantScope("test", () =>
      prisma.productVariant.deleteMany({
        where: { id: first, archivedAt: anyArchiveState },
      }),
    );

    expect(await storedCosts(orgA)).toEqual({ [second]: "90" });
    expect(await storedMinimum(id)).toBe("20");

    await withoutTenantScope("test", () =>
      prisma.product.deleteMany({
        where: { id, archivedAt: anyArchiveState },
      }),
    );

    expect(await storedCatalog(orgA)).toMatchObject({ costs: [], margins: [] });
  });
});
