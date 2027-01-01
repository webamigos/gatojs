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
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { listProductsQuery } from "../services/queries/list-products-query";
import {
  createWorld,
  SAVED_AT,
  seedProduct,
  seedTaxRate,
  signInAs,
  type World,
} from "./catalog-fixture";

let world: World;
let cable: string;

async function shownNames(input: unknown): Promise<string[]> {
  return (await listProductsQuery(input)).items.map(({ name }) => name);
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.marek, world.orgA);
  cable = (
    await seedProduct(
      world.orgA,
      world.inA,
      "Cable",
      [
        { code: "Z-1", name: "10 m" },
        { code: "GONE-1", name: "15 m", archivedAt: SAVED_AT },
        { code: "K-1", name: "20 m" },
      ],
      { description: "Copper" },
    )
  ).id;
  await seedProduct(world.orgA, world.inA, "Alpine 100% Wool", [
    { code: "W_1" },
  ]);
  await seedProduct(world.orgA, world.inA, "Pipe 1000", [{ code: "WX1" }]);
  await seedProduct(world.orgA, world.inA, "Old", [{ code: "O-1" }], {
    archivedAt: SAVED_AT,
  });
  await seedProduct(world.orgB, world.inB, "Foreign cable", [{ code: "Z-1" }]);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the list of products", () => {
  it("shows the active ones of the organization by name, with codes in their order", async () => {
    const page = await listProductsQuery({});

    expect(page).toMatchObject({ totalItems: 3, currentPage: 1, pageSize: 50 });
    expect(page.items.map(({ name }) => name)).toEqual([
      "Alpine 100% Wool",
      "Cable",
      "Pipe 1000",
    ]);
    expect(page.items[1]).toStrictEqual({
      id: cable,
      name: "Cable",
      codes: ["Z-1", "K-1"],
      unitName: "pcs",
      taxRateName: "Standard",
    });
  });

  it("keeps the order of codes that was saved, not the order of adding", async () => {
    await withoutTenantScope("test: the second code goes first", () =>
      prisma.productVariant.updateMany({
        where: { codeKey: "K-1" },
        data: { position: -1 },
      }),
    );

    expect((await listProductsQuery({ search: "cable" })).items).toMatchObject([
      { codes: ["K-1", "Z-1"] },
    ]);
  });

  it("can start from the last name", async () => {
    expect(await shownNames({ sortBy: "name", sortDir: "desc" })).toEqual([
      "Pipe 1000",
      "Cable",
      "Alpine 100% Wool",
    ]);
  });

  it.each([
    ["the name", "CABLE", ["Cable"]],
    ["the code", "k-1", ["Cable"]],
    ["the code of an archived variant", "GONE", []],
    ["the description, which is not searched", "Copper", []],
    ["a percent sign as text", "100%", ["Alpine 100% Wool"]],
    ["an underscore as text", "w_1", ["Alpine 100% Wool"]],
    ["an archived product", "O-1", []],
  ])("searches %s", async (_name, search, names) => {
    const page = await listProductsQuery({ search });

    expect(page.items.map(({ name }) => name)).toEqual(names);
    expect(page.totalItems).toBe(names.length);
  });

  it("shows only the archive of the organization", async () => {
    expect(await listProductsQuery({ archived: "true" })).toMatchObject({
      totalItems: 1,
      items: [{ name: "Old", codes: ["O-1"] }],
    });
  });

  it("shows a product whose tax rate is archived", async () => {
    const taxRateId = await seedTaxRate(world.orgA, "Former", "22", {
      archivedAt: SAVED_AT,
    });
    await seedProduct(world.orgA, world.inA, "Tube", [{ code: "T1" }], {
      taxRateId,
    });

    expect(await listProductsQuery({ search: "Tube" })).toMatchObject({
      items: [{ taxRateName: "Former" }],
    });
  });

  it("keeps products of one name on one page each", async () => {
    await signInAs(world.celina, world.orgB);
    const ids: string[] = [];
    for (let made = 0; made < 30; made += 1) {
      const code = `T-${made}`;
      ids.push(
        (await seedProduct(world.orgB, world.inB, "Twin", [{ code }])).id,
      );
    }
    const input = { search: "twin", pageSize: "25" };

    const first = await listProductsQuery(input);
    const second = await listProductsQuery({ ...input, page: "2" });

    expect(first).toMatchObject({ totalItems: 30, totalPages: 2 });
    expect(second.items).toHaveLength(5);
    expect(
      [...first.items, ...second.items].map(({ id }) => id).toSorted(),
    ).toEqual(ids.toSorted());
  });
});
