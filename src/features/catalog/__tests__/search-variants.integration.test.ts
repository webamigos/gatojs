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
import { searchVariantsQuery } from "../services/queries/search-variants-query";
import {
  createWorld,
  HIGH_ID,
  LOW_ID,
  MIDDLE_ID,
  SAVED_AT,
  seedProduct,
  signInAs,
  type World,
} from "./catalog-fixture";

let world: World;

async function labels(search: string | undefined): Promise<string[]> {
  const { options } = await searchVariantsQuery(search);
  return options.map(({ label }) => label).toSorted();
}

async function seedMany(count: number): Promise<void> {
  const variants = Array.from({ length: count }, (_, index) => ({
    code: `MANY-${index}`,
    name: `${index} m`,
  }));
  await seedProduct(world.orgA, world.inA, "Rope", variants);
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the search for a variant", () => {
  it("finds an active variant by its code, its name or the name of the product", async () => {
    const { variantIds } = await seedProduct(world.orgA, world.inA, "Cable", [
      { code: "A1", name: "10 m" },
      { code: "B2", name: "20 m" },
      { code: "A3", name: "30 m", archivedAt: SAVED_AT },
    ]);
    await seedProduct(world.orgA, world.inA, "Pipe", [{ code: "P1" }]);
    await seedProduct(world.orgA, world.inA, "Cable old", [{ code: "A4" }], {
      archivedAt: SAVED_AT,
    });
    await seedProduct(world.orgB, world.inB, "Cable B", [{ code: "A1" }]);

    expect(await searchVariantsQuery("a1")).toStrictEqual({
      options: [{ value: variantIds[0], label: "A1 · Cable, 10 m" }],
      hasMore: false,
    });
    expect(await labels("20 M")).toEqual(["B2 · Cable, 20 m"]);
    expect(await labels("30 m")).toEqual([]);
    expect(await labels("CABLE")).toEqual([
      "A1 · Cable, 10 m",
      "B2 · Cable, 20 m",
    ]);
    expect(await labels(undefined)).toEqual([
      "A1 · Cable, 10 m",
      "B2 · Cable, 20 m",
      "P1 · Pipe",
    ]);
  });

  it("lists products by name, and the variants of one by their place and id", async () => {
    await seedProduct(world.orgA, world.inA, "Pipe", [
      { code: "P1", position: 0 },
    ]);
    await seedProduct(world.orgA, world.inA, "Cable", [
      { id: LOW_ID, code: "LAST", name: "30 m", position: 2 },
      { id: HIGH_ID, code: "SECOND", name: "20 m", position: 1 },
      { id: MIDDLE_ID, code: "FIRST", name: "10 m", position: 1 },
    ]);

    const { options } = await searchVariantsQuery(undefined);

    expect(options.map(({ label }) => label)).toEqual([
      "FIRST · Cable, 10 m",
      "SECOND · Cable, 20 m",
      "LAST · Cable, 30 m",
      "P1 · Pipe",
    ]);
  });

  it("reads a percent sign as text", async () => {
    await seedProduct(world.orgA, world.inA, "Wool 100%", [{ code: "A1" }]);
    await seedProduct(world.orgA, world.inA, "Wool 1000", [{ code: "A2" }]);

    expect(await labels("100%")).toEqual(["A1 · Wool 100%"]);
  });

  it.each([
    [20, false],
    [21, true],
  ])("of %i gives 20 and says %s about more", async (count, hasMore) => {
    await seedMany(count);

    const page = await searchVariantsQuery("many");

    expect(page.options).toHaveLength(20);
    expect(page.hasMore).toBe(hasMore);
  });
});
