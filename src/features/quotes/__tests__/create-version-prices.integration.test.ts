import {
  afterAll,
  afterEach,
  beforeAll,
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
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { prisma } from "@/shared/lib/prisma";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import {
  change,
  createApprovalWorld,
  savedItem,
  seedDraft,
  setListPrice,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  SAVED_AT,
  seedPriceList,
  signInAs,
  storedItems,
  storedVersions,
  VARIANT_NOT_FOUND,
} from "./quotes-fixture";
import { NORTHWIND_BUYER } from "./send-fixture";
import {
  archiveProductOf,
  archiveVariant,
  changeTaxRate,
  madeVersion,
  makeVersion,
  renameProductOf,
  seedNext,
  takeOffLists,
  typedBefore,
} from "./versions-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

type Items = Parameters<typeof seedDraft>[1]["items"];

function seedSentWith(items: Items) {
  return seedDraft(
    world,
    { version: { net: "90", tax: "20.7", gross: "110.7" }, items },
    { status: "sent", sentAt: SAVED_AT, buyer: NORTHWIND_BUYER },
  );
}

const cableAtDiscount = (fields: Items[number] = {}) =>
  savedItem(world, world.goods.x, {
    name: "GOODS-X",
    discountPercent: "10",
    net: "90",
    ...fields,
  });

async function newVersionOf(quote: { id: string; versionId: string }) {
  const answer = await makeVersion(quote);
  expect(answer).toMatchObject({ success: true });
  const versionId = (await storedVersions(quote.id)).at(-1)?.id ?? "";
  return {
    quote: { id: quote.id, versionId },
    version: await storedVersion(versionId),
    items: await storedItems(versionId),
  };
}

describe("a product in a new version", () => {
  it("has the price of today with the same discount, and the page shows the one before", async () => {
    const quote = await seedSentWith([cableAtDiscount()]);
    await setListPrice(world.goods.x, "110");
    const source = await storedVersion(quote.versionId);
    const sourceItems = await storedItems(quote.versionId);

    const { version, items } = await newVersionOf(quote);

    expect(items).toMatchObject([
      {
        unitPrice: "110",
        listPrice: "110",
        priceListName: "Sales",
        discountPercent: "10",
        net: "99",
      },
    ]);
    expect(version).toMatchObject({
      net: "99",
      tax: "22.77",
      gross: "121.77",
      approvalReasons: [],
    });
    expect(await getQuoteQuery(quote.id)).toMatchObject({
      current: {
        versionNumber: 2,
        gross: "121.77",
        items: [
          {
            unitPrice: "110",
            isAvailable: true,
            before: {
              versionNumber: 1,
              name: null,
              unitPrice: "100",
              taxRateName: null,
            },
          },
        ],
      },
    });
    expect(await storedVersion(quote.versionId)).toEqual(source);
    expect(await storedItems(quote.versionId)).toEqual(sourceItems);
  });

  it("has the name and the tax of today, and the page shows those before", async () => {
    const quote = await seedSentWith([cableAtDiscount()]);
    await renameProductOf(world.goods.x, "Cable 2027");
    await changeTaxRate(world.inA.standard, {
      name: "Standard 2027",
      percent: "8",
    });

    const { version, items } = await newVersionOf(quote);

    expect(items).toMatchObject([
      { name: "Cable 2027", taxRateName: "Standard 2027", taxPercent: "8" },
    ]);
    expect(version).toMatchObject({ net: "90", tax: "7.2", gross: "97.2" });
    expect((await getQuoteQuery(quote.id))?.current.items).toMatchObject([
      {
        name: "Cable 2027",
        before: {
          versionNumber: 1,
          name: "GOODS-X",
          unitPrice: null,
          taxRateName: "Standard",
        },
      },
    ]);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { name: "GOODS-X", taxRateName: "Standard", taxPercent: "23" },
    ]);
  });

  it("is compared with the version just before, not with the first one", async () => {
    const quote = await seedSentWith([
      cableAtDiscount({ unitPrice: "80", listPrice: "80", net: "72" }),
    ]);
    const second = await seedNext(world, quote, 2, "sent", {}, [
      cableAtDiscount(),
    ]);
    await setListPrice(world.goods.x, "110");

    expect(await makeVersion(second)).toEqual(madeVersion(3));

    expect((await getQuoteQuery(quote.id))?.current).toMatchObject({
      versionNumber: 3,
      items: [
        { unitPrice: "110", before: { versionNumber: 2, unitPrice: "100" } },
      ],
    });
  });

  it("needs an approval when the price of today makes the margin too low", async () => {
    const quote = await seedSentWith([cableAtDiscount({ net: "90" })]);
    await setListPrice(world.goods.x, "60");

    const { version } = await newVersionOf(quote);

    expect(version).toMatchObject({ net: "54", approvalReasons: ["margin"] });
  });

  it.each([
    ["variant", archiveVariant],
    ["product", archiveProductOf],
  ])(
    "stays without a price when its %s was archived, and stops the confirmation",
    async (_name, archive) => {
      const quote = await seedSentWith([
        cableAtDiscount(),
        savedItem(world, world.goods.y, {
          code: "OLD",
          name: "Old lamp",
          quantity: "2",
          discountPercent: "5",
          net: "190",
        }),
        typedBefore(world),
      ]);
      await archive(world.goods.y);

      const made = await newVersionOf(quote);

      expect(made.items).toMatchObject([
        { variantId: world.goods.x, unitPrice: "100", net: "90" },
        {
          position: 1,
          variantId: world.goods.y,
          code: "OLD",
          name: "Old lamp",
          quantity: "2",
          discountPercent: "5",
          unitPrice: "0",
          listPrice: null,
          net: "0",
          taxRateName: "Standard",
        },
        { name: "Delivery", unitPrice: "50", net: "50" },
      ]);
      expect(made.version).toMatchObject({
        net: "140",
        tax: "24.95",
        gross: "164.95",
      });
      const shown = await getQuoteQuery(quote.id);
      expect(
        shown?.current.items.map(({ isAvailable }) => isAvailable),
      ).toEqual([true, false, true]);
      const earlier = await getQuoteQuery(quote.id, 1);
      expect(
        earlier?.current.items.map(({ isAvailable }) => isAvailable),
      ).toEqual([true, true, true]);
      for (const transition of ["confirm", "submit"] as const) {
        expect(await change(made.quote, transition)).toMatchObject({
          success: false,
          code: VARIANT_NOT_FOUND.code,
        });
      }
      expect(await storedVersion(made.quote.versionId)).toMatchObject({
        status: "draft",
      });
    },
  );

  it("keeps the old price when no list has one any more, and needs an approval", async () => {
    const quote = await seedSentWith([cableAtDiscount()]);
    await takeOffLists(world.goods.x);

    const { version, items } = await newVersionOf(quote);

    expect(items).toMatchObject([
      {
        unitPrice: "100",
        listPrice: null,
        priceListName: null,
        discountPercent: "10",
        net: "90",
      },
    ]);
    expect(version.approvalReasons).toEqual(["no-list-price"]);
    expect((await getQuoteQuery(quote.id))?.current.items).toMatchObject([
      { isAvailable: true },
    ]);
  });

  it("with a typed price has the price of a list that has one today", async () => {
    const quote = await seedSentWith([
      savedItem(world, world.goods.unlisted, {
        unitPrice: "80",
        listPrice: null,
        priceListName: null,
        net: "80",
      }),
    ]);
    await seedPriceList(world.orgA, "Spring", {
      prices: [[world.goods.unlisted, "0", "95"]],
    });

    const { version, items } = await newVersionOf(quote);

    expect(items).toMatchObject([
      {
        unitPrice: "95",
        listPrice: "95",
        priceListName: "Spring",
        net: "95",
      },
    ]);
    expect(version.approvalReasons).toEqual([]);
  });
});

describe("an item typed by hand in a new version", () => {
  it("keeps its price and name, and is not compared", async () => {
    const quote = await seedSentWith([typedBefore(world)]);

    const { version, items } = await newVersionOf(quote);

    expect(items).toMatchObject([
      { name: "Delivery", unitPrice: "50", net: "50", taxPercent: "8.5" },
    ]);
    expect(version).toMatchObject({ net: "50", tax: "4.25", gross: "54.25" });
    expect((await getQuoteQuery(quote.id))?.current.items).toMatchObject([
      { isAvailable: true, before: null },
    ]);
  });

  it("keeps its old tax rate when the rate was archived", async () => {
    const quote = await seedSentWith([typedBefore(world), cableAtDiscount()]);
    await changeTaxRate(world.inA.reduced, {
      name: "Withdrawn",
      percent: "99",
      archivedAt: SAVED_AT,
    });

    const { version, items } = await newVersionOf(quote);

    expect(items).toMatchObject([
      {
        name: "Delivery",
        unitPrice: "50",
        taxRateId: world.inA.reduced,
        taxRateName: "Reduced",
        taxPercent: "8.5",
      },
      { variantId: world.goods.x, net: "90" },
    ]);
    expect(version).toMatchObject({
      net: "140",
      tax: "24.95",
      gross: "164.95",
    });
  });

  it("has the tax of today, next to one whose rate was archived", async () => {
    const { exempt } = world.own;
    const quote = await seedSentWith([
      typedBefore(world),
      typedBefore(world, {
        name: "Assembly",
        taxRateId: exempt,
        taxRateName: "Exempt",
        taxPercent: "0",
      }),
    ]);
    await changeTaxRate(world.inA.reduced, { name: "Lower", percent: "5" });
    await changeTaxRate(exempt, { percent: "99", archivedAt: SAVED_AT });

    const { version, items } = await newVersionOf(quote);

    expect(items).toMatchObject([
      { name: "Delivery", taxRateName: "Lower", taxPercent: "5" },
      { name: "Assembly", taxRateName: "Exempt", taxPercent: "0" },
    ]);
    expect(version).toMatchObject({ net: "100", tax: "2.5", gross: "102.5" });
  });
});
