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

// WHY: a project that shows a person only own companies changes this definition.
vi.mock("@/features/contacts/services/company-scope", async () => {
  const { defineDataScope } = await import("@/shared/lib/auth/data-scope");
  return {
    companyScope: defineDataScope({
      model: "Company",
      everyRecord: "contacts.archive",
      own: ({ userId }) => ({ ownerId: userId }),
    }),
  };
});

import { prisma } from "@/shared/lib/prisma";
import {
  createWorld,
  seedCustomer,
  seedPriceList,
  seedProduct,
  seedSettings,
  signInAs,
  type World,
} from "./catalog-fixture";
import { readPrice } from "./catalog-tools-fixture";

const STANDARD = {
  price: { unitPrice: "20", currency: "PLN", priceListName: "Standard" },
};

let world: World;
let variantId: string;
let hidden: string;

beforeEach(async () => {
  world = await createWorld();
  const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1" },
  ]);
  variantId = variantIds[0] ?? "";
  hidden = await seedCustomer(world.orgA, "Of nobody");
  await seedSettings(world.orgA);
  await seedPriceList(world.orgA, "Standard", {
    prices: [[variantId, "0", "20"]],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a price for a company that a member may not see", () => {
  it("is null for the member, as for a company that does not exist", async () => {
    await signInAs(world.marek, world.orgA);

    expect(await readPrice({ variantId, companyId: hidden })).toStrictEqual({
      price: null,
    });
    expect(await readPrice({ variantId })).toStrictEqual(STANDARD);
  });

  it("is there for an owner", async () => {
    await signInAs(world.olga, world.orgA);

    expect(await readPrice({ variantId, companyId: hidden })).toStrictEqual(
      STANDARD,
    );
  });
});
