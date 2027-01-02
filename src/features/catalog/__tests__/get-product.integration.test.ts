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
import { getProductQuery } from "../services/queries/get-product-query";
import {
  createWorld,
  HIGH_ID,
  LOW_ID,
  MIDDLE_ID,
  SAVED_AT,
  seedProduct,
  seedTaxRate,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";

let world: World;

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("one product", () => {
  it("has its data, its version and its variants with the archived one marked", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Cable",
      [
        { code: "Z1", name: "10 m" },
        { code: "K1", name: "20 m" },
        { code: "A1", archivedAt: SAVED_AT },
      ],
      { description: "Copper" },
    );

    expect(await getProductQuery(id)).toStrictEqual({
      id,
      version: "2027-03-01T09:00:00.000Z",
      name: "Cable",
      description: "Copper",
      unit: { id: world.inA.pcs, name: "pcs" },
      taxRate: { id: world.inA.standard, name: "Standard" },
      variants: [
        { id: variantIds[0], code: "Z1", name: "10 m", isArchived: false },
        { id: variantIds[1], code: "K1", name: "20 m", isArchived: false },
        { id: variantIds[2], code: "A1", name: null, isArchived: true },
      ],
      archivedAt: null,
    });
  });

  it("is shown from the archive, also with an archived rate", async () => {
    const taxRateId = await seedTaxRate(world.orgA, "Former", "22", {
      archivedAt: SAVED_AT,
    });
    const { id } = await seedProduct(
      world.orgA,
      world.inA,
      "Old",
      [{ code: "O1" }],
      { archivedAt: SAVED_AT, taxRateId },
    );

    expect(await getProductQuery(id)).toMatchObject({
      name: "Old",
      description: null,
      taxRate: { id: taxRateId, name: "Former" },
      variants: [{ code: "O1", isArchived: false }],
      archivedAt: new Date("2027-03-01T09:00:00.000Z"),
    });
  });

  it("has its variants by their place, and two in one place by their id", async () => {
    const { id } = await seedProduct(world.orgA, world.inA, "Cable", [
      { id: LOW_ID, code: "LAST", name: "30 m", position: 1 },
      { id: HIGH_ID, code: "SECOND", name: "20 m", position: 0 },
      {
        id: MIDDLE_ID,
        code: "FIRST",
        name: "10 m",
        position: 0,
        archivedAt: SAVED_AT,
      },
    ]);

    expect(
      (await getProductQuery(id))?.variants.map(({ code }) => code),
    ).toEqual(["FIRST", "SECOND", "LAST"]);
  });

  it("of another organization is not there", async () => {
    const { id } = await seedProduct(world.orgB, world.inB, "Foreign", [
      { code: "F1" },
    ]);

    expect(await getProductQuery(id)).toBeNull();
  });

  it.each([UNKNOWN_ID, "new", "", undefined as unknown as string])(
    "is not there with the id %j",
    async (id) => {
      await seedProduct(world.orgA, world.inA, "Cable", [{ code: "A1" }]);

      expect(await getProductQuery(id)).toBeNull();
    },
  );
});
