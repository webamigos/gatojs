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
import type { MarginRequest } from "../contracts/cost.types";
import { marginVerdicts } from "../services/margin-verdicts";
import {
  createWorld,
  seedProduct,
  seedSettings,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./catalog-fixture";
import { seedCosts } from "./costs-fixture";
import { within } from "./within-organization-fixture";

let world: World;

const verdicts = (lines: MarginRequest["lines"], currency = "PLN") =>
  within((db, context) => marginVerdicts(db, context, { currency, lines }));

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
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the verdicts about margins, asked by a member who may not see costs", () => {
  it("are one word for each line, in the order of the lines", async () => {
    await seedSettings(world.orgA, { defaultMinMarginPercent: "20" });
    const cable = await seedVariant("A1", "80");
    const tube = await seedVariant("T1", "10");
    const free = await seedVariant("F1", null);

    expect(
      await verdicts([
        line(tube, "12.5"),
        line(cable, "99.99"),
        line(free, "1000"),
        line(cable, "100"),
        line(tube, "12.49"),
        line(cable, "100", "2"),
        line(cable, "200", "2"),
        line(null, "1000"),
      ]),
    ).toStrictEqual([
      "ok",
      "below-minimum",
      "unknown",
      "ok",
      "below-minimum",
      "below-minimum",
      "ok",
      "unknown",
    ]);
    expect(await verdicts([])).toStrictEqual([]);
  });

  it("use the lowest margin of the product before the one of the settings", async () => {
    await seedSettings(world.orgA, { defaultMinMarginPercent: "20" });
    const higher = await seedVariant("A1", "50", "50");
    const lower = await seedVariant("A2", "90", "10");
    const zero = await seedVariant("A3", "80", "0");

    expect(
      await verdicts([
        line(higher, "100"),
        line(higher, "99.99"),
        line(lower, "100"),
        line(lower, "99.99"),
        line(zero, "80"),
        line(zero, "79.99"),
      ]),
    ).toEqual([
      "ok",
      "below-minimum",
      "ok",
      "below-minimum",
      "ok",
      "below-minimum",
    ]);
  });

  it("are never below the cost when no lowest margin is set", async () => {
    await seedSettings(world.orgA);
    const cable = await seedVariant("A1", "80");

    expect(await verdicts([line(cable, "80"), line(cable, "79.99")])).toEqual([
      "ok",
      "below-minimum",
    ]);
  });

  it("know a cost of 0, which is not a missing one", async () => {
    await seedSettings(world.orgA);
    const gift = await seedVariant("G1", "0");

    expect(await verdicts([line(gift, "0"), line(gift, "5")])).toEqual([
      "ok",
      "ok",
    ]);
  });

  it("are unknown for an id that is unknown or not one, next to a right line", async () => {
    await seedSettings(world.orgA);
    const cable = await seedVariant("A1", "80");

    expect(
      await verdicts([
        line(UNKNOWN_ID, "100"),
        line("A1", "100"),
        line("", "100"),
        line(cable, "100"),
      ]),
    ).toEqual(["unknown", "unknown", "unknown", "ok"]);
  });

  it("are unknown in a currency other than the one of the catalog", async () => {
    await seedSettings(world.orgA, { currency: "PLN" });
    const cable = await seedVariant("A1", "80");

    expect(
      await verdicts([line(cable, "100"), line(cable, "1")], "EUR"),
    ).toEqual(["unknown", "unknown"]);
  });

  it("are unknown without settings, whatever another organization has", async () => {
    await seedSettings(world.orgB);
    const cable = await seedVariant("A1", "80");

    expect(await verdicts([line(cable, "100")])).toEqual(["unknown"]);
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
    await seedCosts(world.orgB, id, { costs: [[foreign, "80"]] });

    expect(await verdicts([line(foreign, "1")])).toEqual(["unknown"]);
  });
});
