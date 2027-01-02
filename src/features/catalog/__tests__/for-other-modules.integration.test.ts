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

import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import type { DataScopeClient } from "@/shared/lib/auth/data-scope";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { catalogDefaults, listTaxRates, priceFor } from "../api";
import {
  createWorld,
  SAVED_AT,
  seedCustomer,
  seedGroup,
  seedPriceList,
  seedProduct,
  seedSettings,
  seedTaxRate,
  signInAs,
  type World,
} from "./catalog-fixture";

let world: World;

async function asked<T>(
  ask: (tx: DataScopeClient, context: OrgContext) => Promise<T>,
): Promise<T> {
  const context = await getOrgContext();
  return runInRequestOrganization(context, () =>
    prisma.$transaction((tx) => ask(tx, context)),
  );
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the price for an archived company", () => {
  it("is the one of its group when the record may keep the company", async () => {
    const groupId = await seedGroup(world.orgA, "Wholesale", "wholesale");
    const companyId = await seedCustomer(world.orgA, "Old", {
      groupId,
      archivedAt: SAVED_AT,
    });
    const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1" },
    ]);
    const variantId = variantIds[0] ?? "";
    await seedPriceList(world.orgA, "Wholesale", {
      forEveryone: false,
      groupIds: [groupId],
      prices: [[variantId, "0", "15"]],
    });
    const request = {
      companyId,
      currency: "PLN",
      day: "2027-03-15",
      lines: [{ variantId, quantity: "1" }],
    };

    expect(
      await asked((tx, context) =>
        priceFor(tx, context, { ...request, mayCompanyBeArchived: true }),
      ),
    ).toMatchObject([{ status: "priced", unitPrice: "15" }]);
    await expect(
      asked((tx, context) => priceFor(tx, context, request)),
    ).rejects.toMatchObject({ code: "contacts.company-not-found" });
  });

  it("is refused for an archived company of B", async () => {
    const companyId = await seedCustomer(world.orgB, "Foreign", {
      archivedAt: SAVED_AT,
    });

    await expect(
      asked((tx, context) =>
        priceFor(tx, context, {
          companyId,
          mayCompanyBeArchived: true,
          currency: "PLN",
          day: "2027-03-15",
          lines: [],
        }),
      ),
    ).rejects.toMatchObject({ code: "contacts.company-not-found" });
  });
});

describe("the tax rates for another module", () => {
  it("are the active ones of the organization, the highest first", async () => {
    await seedTaxRate(world.orgA, "Old", "22", { archivedAt: SAVED_AT });

    expect(await asked(listTaxRates)).toEqual([
      { id: world.inA.standard, name: "Standard", percent: "23" },
      { id: world.inA.reduced, name: "Reduced", percent: "8.5" },
    ]);
  });
});

describe("the defaults for another module", () => {
  it("are empty before the settings are saved", async () => {
    await seedSettings(world.orgB, { currency: "USD" });

    expect(await asked(catalogDefaults)).toEqual({
      currency: null,
      taxRateId: null,
    });
  });

  it("are the currency and the rate, and never the lowest margin", async () => {
    await seedSettings(world.orgA, {
      currency: "EUR",
      defaultTaxRateId: world.inA.reduced,
      defaultUnitId: world.inA.pcs,
      defaultMinMarginPercent: "12.5",
    });

    expect(await asked(catalogDefaults)).toStrictEqual({
      currency: "EUR",
      taxRateId: world.inA.reduced,
    });
  });
});
