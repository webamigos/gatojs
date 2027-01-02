import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    security: { requestTenantGuard: "error" },
    modules: {
      catalog: { permissions: { "catalog.view": ["owner", "admin"] } },
    },
    organizationRoles: {
      viewer: {
        base: "member",
        label: { en: "Viewer", pl: "Widz" },
        permissions: ["catalog.view"],
      },
    },
  },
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

import { ModuleAccessDeniedError } from "@/shared/lib/auth/module-access-denied-error";
import { callAs } from "@/shared/lib/mcp-tools/__tests__/tool-caller-fixture";
import { prisma } from "@/shared/lib/prisma";
import { findPriceQuery } from "../services/queries/find-price-query";
import { findProductsQuery } from "../services/queries/find-products-query";
import {
  createWorld,
  giveRole,
  PAGE_NOT_FOUND,
  seedPriceList,
  seedProduct,
  seedSettings,
  signInAs,
  type World,
} from "./catalog-fixture";

let world: World;
let variantId: string;

beforeEach(async () => {
  world = await createWorld();
  const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1" },
  ]);
  variantId = variantIds[0] ?? "";
  await seedSettings(world.orgA);
  await seedPriceList(world.orgA, "Standard", {
    prices: [[variantId, "0", "20"]],
  });
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const search = () => findProductsQuery({ limit: 50, offset: 0 });
const price = (id = variantId) =>
  findPriceQuery({ variantId: id, quantity: "1" });

describe("a member without catalog.view", () => {
  it("is refused by the queries themselves, and is never told null", async () => {
    await expect(search()).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(price()).rejects.toMatchObject(PAGE_NOT_FOUND);
    await expect(price("not an id")).rejects.toMatchObject(PAGE_NOT_FOUND);
  });

  it("is refused in an AI app", async () => {
    const marek = { userId: world.marek.id, organizationId: world.orgA };

    await expect(
      callAs(marek, "catalog.search-products"),
    ).rejects.toBeInstanceOf(ModuleAccessDeniedError);
    await expect(
      callAs(marek, "catalog.get-price", { variantId }),
    ).rejects.toBeInstanceOf(ModuleAccessDeniedError);
  });
});

describe("a role that has only catalog.view", () => {
  it("gets products and prices", async () => {
    await giveRole(world.marek, world.orgA, "viewer");

    expect(await search()).toMatchObject({ items: [{ code: "A1" }] });
    expect(await price()).toMatchObject({ price: { unitPrice: "20" } });
  });
});
