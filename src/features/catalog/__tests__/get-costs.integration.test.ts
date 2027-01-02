import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./cost-roles-fixture")).COST_ROLES,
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

import { prisma } from "@/shared/lib/prisma";
import { readCosts } from "../services/costs";
import { getCostsQuery } from "../services/queries/get-costs-query";
import {
  createWorld,
  giveRole,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  SAVED_VERSION,
  seedProduct,
  seedSettings,
  signInAs,
  signOut,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";
import { COSTS_DENIED, seedCosts } from "./costs-fixture";
import { within } from "./within-organization-fixture";

let world: World;
let product: string;
let first: string;
let second: string;
let archived: string;
let foreign: string;
let foreignVariant: string;

const costsOf = (ids: string[]) =>
  within((db, context) => readCosts(db, context, ids));

beforeEach(async () => {
  world = await createWorld();
  const cable = await seedProduct(world.orgA, world.inA, "Cable", [
    { code: "A1", name: "10 m" },
    { code: "A3", name: "30 m", archivedAt: SAVED_AT },
    { code: "A2" },
  ]);
  product = cable.id;
  [first, archived, second] = cable.variantIds as [string, string, string];
  await seedCosts(world.orgA, product, {
    minimum: "20.5",
    costs: [
      [first, "7331.4242"],
      [archived, "80"],
    ],
  });
  const other = await seedProduct(world.orgB, world.inB, "Cable", [
    { code: "A1" },
  ]);
  foreign = other.id;
  foreignVariant = other.variantIds[0] ?? "";
  await seedCosts(world.orgB, foreign, { costs: [[foreignVariant, "60"]] });
  await signInAs(world.olga, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the costs for another module", () => {
  it("are a text for each variant that has one", async () => {
    const costs = await costsOf([
      first,
      second,
      archived,
      foreignVariant,
      UNKNOWN_ID,
      "A1",
      "",
    ]);

    expect(costs).toBeInstanceOf(Map);
    expect(Object.fromEntries(costs)).toStrictEqual({
      [first]: "7331.4242",
      [archived]: "80",
    });
  });

  it("have a cost of 0, and are empty when nothing is asked", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Gift",
      [{ code: "G1" }],
    );
    await seedCosts(world.orgA, id, { costs: [[variantIds[0] ?? "", "0"]] });

    expect([...(await costsOf(variantIds)).values()]).toEqual(["0"]);
    expect((await costsOf([])).size).toBe(0);
  });

  it.each(["member", "pricer"])(
    "are refused for the role %s, also when there is nothing to tell",
    async (role) => {
      await giveRole(world.marek, world.orgA, role);
      await signInAs(world.marek, world.orgA);

      for (const ids of [[first], [UNKNOWN_ID], ["A1"], []]) {
        await expect(costsOf(ids)).rejects.toMatchObject(COSTS_DENIED);
      }
    },
  );

  it("are for a member with the right to see costs", async () => {
    await giveRole(world.marek, world.orgA, "auditor");
    await signInAs(world.marek, world.orgA);

    expect([...(await costsOf([first])).values()]).toEqual(["7331.4242"]);
  });
});

describe("the query of costs", () => {
  it("has the active variants in their order, with the currency and the default", async () => {
    await seedSettings(world.orgA, {
      currency: "EUR",
      defaultMinMarginPercent: "12.50",
    });

    expect(await getCostsQuery(product)).toStrictEqual({
      productId: product,
      version: SAVED_VERSION,
      currency: "EUR",
      minMarginPercent: "20.5",
      defaultMinMarginPercent: "12.5",
      variants: [
        { variantId: first, code: "A1", name: "10 m", cost: "7331.4242" },
        { variantId: second, code: "A2", name: null, cost: null },
      ],
    });
  });

  it("has no version before the first save, and no currency without settings", async () => {
    await seedSettings(world.orgB, { defaultMinMarginPercent: "9" });
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Tube",
      [{ code: "T1" }],
    );

    expect(await getCostsQuery(id)).toStrictEqual({
      productId: id,
      version: null,
      currency: null,
      minMarginPercent: null,
      defaultMinMarginPercent: null,
      variants: [
        { variantId: variantIds[0], code: "T1", name: null, cost: null },
      ],
    });
  });

  it("has the variants by their position, also when they were made in another order", async () => {
    const { id } = await seedProduct(world.orgA, world.inA, "Hose", [
      { code: "H3", position: 2 },
      { code: "H1", position: 0 },
      { code: "H2", position: 1 },
    ]);

    expect((await getCostsQuery(id))?.variants.map(({ code }) => code)).toEqual(
      ["H1", "H2", "H3"],
    );
  });

  it("is there for an archived product, without its archived variant", async () => {
    const { id, variantIds } = await seedProduct(
      world.orgA,
      world.inA,
      "Old",
      [{ code: "O1" }, { code: "O2", archivedAt: SAVED_AT }],
      { archivedAt: SAVED_AT },
    );
    await seedCosts(world.orgA, id, { costs: [[variantIds[0] ?? "", "0"]] });

    expect(await getCostsQuery(id)).toMatchObject({
      version: SAVED_VERSION,
      variants: [{ code: "O1", cost: "0" }],
    });
  });

  it("finds no product that is foreign, unknown or not an id", async () => {
    for (const id of [foreign, UNKNOWN_ID, "A1", ""]) {
      expect(await getCostsQuery(id)).toBeNull();
    }
  });

  it.each(["member", "pricer"])(
    "is refused for the role %s before it says whether the product exists",
    async (role) => {
      await giveRole(world.marek, world.orgA, role);
      await signInAs(world.marek, world.orgA);

      for (const id of [product, foreign, UNKNOWN_ID, "A1"]) {
        await expect(getCostsQuery(id)).rejects.toMatchObject(COSTS_DENIED);
      }
    },
  );

  it("is for a member with the right to see costs", async () => {
    await giveRole(world.marek, world.orgA, "auditor");
    await signInAs(world.marek, world.orgA);

    expect(await getCostsQuery(product)).toMatchObject({
      minMarginPercent: "20.5",
    });
  });

  it("is not for a visitor without a session", async () => {
    signOut();

    await expect(getCostsQuery(product)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});
