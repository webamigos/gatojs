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
import type { MarginRequest } from "../contracts/cost.types";
import { marginFacts } from "../services/margin-facts";
import {
  createWorld,
  giveRole,
  seedProduct,
  seedSettings,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";
import { COSTS_DENIED, seedCosts } from "./costs-fixture";
import { within } from "./within-organization-fixture";

let world: World;

const facts = (lines: MarginRequest["lines"], currency = "PLN") =>
  within((db, context) => marginFacts(db, context, { currency, lines }));

const line = (variantId: string | null, net: string, quantity = "1") => ({
  variantId,
  net,
  quantity,
});

async function seedVariant(
  code: string,
  cost: string | null,
  minimum: string | null = null,
): Promise<string> {
  const { id, variantIds } = await seedProduct(world.orgA, world.inA, code, [
    { code },
  ]);
  const [variantId = ""] = variantIds;
  await seedCosts(world.orgA, id, {
    minimum,
    costs: cost === null ? [] : [[variantId, cost]],
  });
  return variantId;
}

beforeEach(async () => {
  world = await createWorld();
  await giveRole(world.marek, world.orgA, "auditor");
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the facts about margins for a person who may see costs", () => {
  it("are the cost, the margin and the lowest margin of each line, in their order", async () => {
    await seedSettings(world.orgA, { defaultMinMarginPercent: "20" });
    const cable = await seedVariant("A1", "79");
    const tube = await seedVariant("T1", "12.3456", "37.5");

    expect(
      await facts([
        line(tube, "30.864", "2"),
        line(cable, "98"),
        line(null, "98"),
        line(cable, "300", "3"),
        line(UNKNOWN_ID, "98"),
      ]),
    ).toStrictEqual([
      { cost: "12.3456", marginPercent: "20", minMarginPercent: "37.5" },
      { cost: "79", marginPercent: "19.39", minMarginPercent: "20" },
      null,
      { cost: "79", marginPercent: "21", minMarginPercent: "20" },
      null,
    ]);
    expect(await facts([])).toStrictEqual([]);
  });

  it("have a margin below zero for a price below the cost", async () => {
    await seedSettings(world.orgA);
    const cable = await seedVariant("A1", "79");

    expect(await facts([line(cable, "50"), line(cable, "79")])).toEqual([
      { cost: "79", marginPercent: "-58", minMarginPercent: "0" },
      { cost: "79", marginPercent: "0", minMarginPercent: "0" },
    ]);
  });

  it("have no margin for an item that is given away", async () => {
    await seedSettings(world.orgA);
    const cable = await seedVariant("A1", "79");
    const gift = await seedVariant("G1", "0");

    expect(await facts([line(cable, "0"), line(gift, "0.00")])).toEqual([
      { cost: "79", marginPercent: null, minMarginPercent: "0" },
      { cost: "0", marginPercent: null, minMarginPercent: "0" },
    ]);
  });

  it("are unknown without a cost, without settings and in another currency", async () => {
    const cable = await seedVariant("A1", "79");
    const free = await seedVariant("F1", null);
    expect(await facts([line(cable, "98")])).toEqual([null]);

    await seedSettings(world.orgA);

    expect(await facts([line(free, "98")])).toEqual([null]);
    expect(await facts([line(cable, "98")], "EUR")).toEqual([null]);
  });

  it("are unknown for a variant of another organization", async () => {
    await seedSettings(world.orgA);
    const { id, variantIds } = await seedProduct(
      world.orgB,
      world.inB,
      "Cable",
      [{ code: "A1" }],
    );
    const [foreign = ""] = variantIds;
    await seedCosts(world.orgB, id, { costs: [[foreign, "79"]] });

    expect(await facts([line(foreign, "98")])).toEqual([null]);
  });
});

describe("the facts about margins", () => {
  it.each(["member", "pricer"])(
    "are refused for a %s, who may not see costs, also without a line",
    async (role) => {
      await seedSettings(world.orgA);
      const cable = await seedVariant("A1", "79");
      await giveRole(world.marek, world.orgA, role);
      await signInAs(world.marek, world.orgA);

      await expect(facts([line(cable, "98")])).rejects.toMatchObject(
        COSTS_DENIED,
      );
      await expect(facts([])).rejects.toMatchObject(COSTS_DENIED);
    },
  );
});
