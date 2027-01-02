import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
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
import { getMarginsQuery } from "../services/queries/get-margins-query";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import {
  createApprovalWorld,
  savedItem,
  seedDraft,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  NOW,
  PAGE_NOT_FOUND,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedQuote,
  seedVersion,
  signInAs,
  signOut,
  UNKNOWN_ID,
} from "./quotes-fixture";

let world: ApprovalWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.hanna, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const SUMS = { net: "100", tax: "23", gross: "123" };

async function marginsInOrder(quoteId: string) {
  const margins = await getMarginsQuery(quoteId);
  const quote = await getQuoteQuery(quoteId);
  expect([...margins.keys()].toSorted()).toEqual(
    quote?.current.items.map(({ id }) => id).toSorted(),
  );
  return quote?.current.items.map(({ id }) => margins.get(id));
}

describe("the costs and margins of a quote for a head of sales", () => {
  it("are given for each item, rounded to two places", async () => {
    const { id } = await seedDraft(world, {
      version: SUMS,
      items: [
        savedItem(world, world.goods.y, { discountPercent: "2", net: "98" }),
        savedItem(world, world.goods.x, {
          quantity: "3",
          discountPercent: "10",
          net: "270",
        }),
        savedItem(world, world.goods.z),
        savedItem(world, null, { listPrice: null }),
        savedItem(world, world.goods.costly, {
          unitPrice: "9000",
          net: "9000",
        }),
      ],
    });

    expect(await marginsInOrder(id)).toEqual([
      { cost: "79", marginPercent: "19.39", minMarginPercent: "20" },
      { cost: "50", marginPercent: "44.44", minMarginPercent: "20" },
      null,
      null,
      { cost: "7331.4242", marginPercent: "18.54", minMarginPercent: "37.91" },
    ]);
  });

  it("are unknown in a currency other than the one of the catalog", async () => {
    const { id } = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { currency: "EUR" },
      version: SUMS,
      items: [savedItem(world, world.goods.x)],
    });

    expect(await marginsInOrder(id)).toEqual([null]);
  });

  it("are those of the current version, also in the archive", async () => {
    const { id } = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { archivedAt: SAVED_AT },
      version: { ...SUMS, status: "rejected", sentAt: SAVED_AT },
      items: [savedItem(world, world.goods.y)],
    });
    await seedVersion(
      world.orgA,
      id,
      world.inA.standard,
      { ...SUMS, versionNumber: 2 },
      [savedItem(world, world.goods.x)],
    );

    expect(await marginsInOrder(id)).toEqual([
      { cost: "50", marginPercent: "50", minMarginPercent: "20" },
    ]);
  });

  it("are empty for a quote of another organization or an id that is not one", async () => {
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027");

    for (const id of [foreign.id, UNKNOWN_ID, "new", ""]) {
      expect((await getMarginsQuery(id)).size).toBe(0);
    }
  });
});

describe("the costs and margins of a quote", () => {
  it("are not there for people who may not see costs, also when they may approve", async () => {
    const { id } = await seedDraft(world, {
      version: SUMS,
      items: [savedItem(world, world.goods.x)],
    });

    for (const person of [world.marek, world.arek]) {
      await signInAs(person, world.orgA);
      await expect(getMarginsQuery(id)).rejects.toMatchObject(PAGE_NOT_FOUND);
    }
    signOut();
    await expect(getMarginsQuery(id)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});
