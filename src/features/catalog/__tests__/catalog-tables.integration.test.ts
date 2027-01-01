import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { prisma } from "@/shared/lib/prisma";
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
    });
    expect(ofB.variants).toHaveLength(3);
    expect(ofB.priceLists).toHaveLength(2);
    expect(ofB.priceListGroups).toHaveLength(1);
    expect(ofB.prices).toHaveLength(1);
    expect(await storedCatalog(orgB)).toEqual(ofB);
  });
});
