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
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  aboveTheLimit,
  APPROVAL_NEEDED,
  APPROVAL_NOT_NEEDED,
  change,
  changeQuoteSettings,
  createApprovalWorld,
  expectNothingMoves,
  historyOf,
  PRICES_CHANGED,
  roundOnPage,
  savedItem,
  seedDraft,
  seedPending,
  setListPrice,
  storedVersion,
  versionOnPage,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  allowQuoteWrites,
  archiveCompany,
  audits,
  forgetQuoteTraces,
  NOW,
  RECORD_CHANGED,
  recordQuoteTraces,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedGroup,
  seedPriceList,
  sentEvents,
  signInAs,
  storedItems,
  VARIANT_NOT_FOUND,
} from "./quotes-fixture";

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

describe("a draft whose price changed on the list", () => {
  it("is saved with the new price and not confirmed, and the second click confirms it", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    const firstPage = await versionOnPage(quote.versionId);
    await setListPrice(world.goods.x, "110");

    expect(await change(quote, "confirm")).toEqual(PRICES_CHANGED);

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      net: "99",
      tax: "22.77",
      gross: "121.77",
      approvalReasons: [],
      updatedAt: NOW,
    });
    expect(await storedItems(quote.versionId)).toMatchObject([
      {
        position: 0,
        variantId: world.goods.x,
        unitPrice: "110",
        listPrice: "110",
        discountPercent: "10",
        net: "99",
      },
    ]);
    expect(await historyOf(quote.versionId)).toEqual([]);
    expect(sentEvents().map(({ name }) => name)).not.toContain(
      "quotes.status-changed",
    );

    forgetQuoteTraces();
    await expectNothingMoves(
      () => change(quote, "confirm", { version: firstPage }),
      RECORD_CHANGED,
    );
    expect(await change(quote, "confirm")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      gross: "121.77",
    });
  });

  it("is not submitted either, until the second click", async () => {
    const quote = await seedDraft(world, aboveTheLimit(world));
    await setListPrice(world.goods.x, "110");

    expect(await change(quote, "submit")).toEqual(PRICES_CHANGED);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      submittedById: null,
      submittedAt: null,
      net: "98.99",
      tax: "22.77",
      gross: "121.76",
      approvalReasons: ["discount"],
    });

    expect(await change(quote, "submit")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "pending_approval",
      gross: "121.76",
    });
  });

  it("needs an approval when the lower price makes the margin too low", async () => {
    const quote = await seedDraft(world, {
      version: { net: "100", tax: "23", gross: "123" },
      items: [savedItem(world, world.goods.y)],
    });
    await setListPrice(world.goods.y, "95");

    expect(await change(quote, "confirm")).toEqual(PRICES_CHANGED);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      net: "95",
      approvalReasons: ["margin"],
    });
    expect(await change(quote, "confirm")).toEqual(APPROVAL_NEEDED);
    expect(await change(quote, "submit")).toMatchObject({ success: true });
  });

  it("is stopped also when two changes give the same sums", async () => {
    const quote = await seedDraft(world, {
      version: { net: "200", tax: "46", gross: "246" },
      items: [savedItem(world, world.goods.x), savedItem(world, world.goods.y)],
    });
    await setListPrice(world.goods.x, "90");
    await setListPrice(world.goods.y, "110");

    expect(await change(quote, "confirm")).toEqual(PRICES_CHANGED);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { variantId: world.goods.x, net: "90" },
      { variantId: world.goods.y, net: "110" },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      gross: "246",
    });
  });

  it("is stopped when only the tax changed", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await withoutTenantScope("test seed", () =>
      prisma.taxRate.updateMany({
        where: { id: world.inA.standard },
        data: { percent: "8" },
      }),
    );

    expect(await change(quote, "confirm")).toEqual(PRICES_CHANGED);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      net: "90",
      tax: "7.2",
      gross: "97.2",
    });
  });

  it("gets the price of the new group of its company", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    const groupId = await seedGroup(world.orgA, "Wholesale", "wholesale");
    await seedPriceList(world.orgA, "Wholesale", {
      forEveryone: false,
      groupIds: [groupId],
      prices: [[world.goods.x, "0", "80"]],
    });
    await withoutTenantScope("test seed", () =>
      prisma.company.updateMany({
        where: { id: world.own.northwind },
        data: { groupId },
      }),
    );

    expect(await change(quote, "confirm")).toEqual(PRICES_CHANGED);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      net: "72",
      tax: "16.56",
      gross: "88.56",
    });
  });

  it("is not counted again for a page that is out of date", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await setListPrice(world.goods.x, "110");

    await expectNothingMoves(
      () => change(quote, "confirm", { version: "2027-03-01T08:00:00.000Z" }),
      RECORD_CHANGED,
    );
  });

  it("keeps its old items when the database refuses the new ones", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await setListPrice(world.goods.x, "110");
    await refuseQuoteWrites(["quote_items"]);
    try {
      await expectNothingMoves(() => change(quote, "confirm"), SAVE_FAILED);
    } finally {
      await allowQuoteWrites();
    }
  });
});

describe("a draft with prices typed by a person", () => {
  const typed = () => ({
    version: { net: "150", tax: "34.5", gross: "184.5" },
    items: [
      savedItem(world, null, {
        name: "Delivery",
        listPrice: null,
        priceListName: null,
        unitPrice: "50",
        net: "50",
      }),
      savedItem(world, world.goods.unlisted, {
        listPrice: null,
        priceListName: null,
      }),
    ],
  });

  it("is submitted with them, and with both reasons", async () => {
    const quote = await seedDraft(world, typed());

    expect(await change(quote, "submit")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "pending_approval",
      gross: "184.5",
      approvalReasons: ["margin-unknown", "no-list-price"],
    });
  });

  it("gets the price of a list on which the product appeared later", async () => {
    const quote = await seedDraft(world, typed());
    await seedPriceList(world.orgA, "Later", {
      prices: [[world.goods.unlisted, "0", "110"]],
    });

    expect(await change(quote, "submit")).toEqual(PRICES_CHANGED);
    expect(await storedItems(quote.versionId)).toMatchObject([
      { name: "Delivery", unitPrice: "50", listPrice: null },
      { unitPrice: "110", listPrice: "110", priceListName: "Later" },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
      net: "160",
      approvalReasons: ["margin-unknown"],
    });
  });
});

describe("a draft whose product is no longer sold", () => {
  it.each(["confirm", "submit"] as const)(
    "is not moved by %s when the product was archived",
    async (transition) => {
      const quote = await seedDraft(
        world,
        transition === "confirm" ? withinTheLimit(world) : aboveTheLimit(world),
      );
      await withoutTenantScope("test seed", () =>
        prisma.productVariant.updateMany({
          where: { id: world.goods.x },
          data: { archivedAt: SAVED_AT },
        }),
      );

      await expectNothingMoves(
        () => change(quote, transition),
        VARIANT_NOT_FOUND,
      );
    },
  );

  it("is not confirmed when the price disappeared from every list", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await withoutTenantScope("test seed", () =>
      prisma.priceListItem.deleteMany({ where: { variantId: world.goods.x } }),
    );

    expect(await change(quote, "confirm")).toMatchObject({ success: false });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
    });
    expect(await historyOf(quote.versionId)).toEqual([]);
  });

  it("is still confirmed when its company was archived", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await archiveCompany(world.own.northwind);

    expect(await change(quote, "confirm")).toMatchObject({ success: true });
  });
});

describe("a rule that changed after the draft was saved", () => {
  it("stops a discount above the new limit, which can then be submitted", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await changeQuoteSettings(world.orgA, { maxDiscountPercent: "9.99" });

    expect(await change(quote, "confirm")).toEqual(APPROVAL_NEEDED);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "draft",
    });
    expect(await change(quote, "submit")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "pending_approval",
      approvalReasons: ["discount"],
    });
  });

  it("lets a discount within the new limit be confirmed and not submitted", async () => {
    const quote = await seedDraft(world, aboveTheLimit(world));
    await changeQuoteSettings(world.orgA, { maxDiscountPercent: "10.01" });

    expect(await change(quote, "submit")).toEqual(APPROVAL_NOT_NEEDED);
    expect(await change(quote, "confirm")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      approvalReasons: [],
    });
  });

  it("stops a draft whose cost grew", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    await withoutTenantScope("test seed", () =>
      prisma.variantCost.updateMany({
        where: { variantId: world.goods.x },
        data: { cost: "85" },
      }),
    );

    expect(await change(quote, "confirm")).toEqual(APPROVAL_NEEDED);
    expect(await change(quote, "submit")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      approvalReasons: ["margin"],
    });
  });

  it("lets half the price and no cost be confirmed without approvals", async () => {
    const quote = await seedDraft(world, {
      version: {
        net: "50",
        tax: "11.5",
        gross: "61.5",
        approvalReasons: ["discount", "margin-unknown"],
      },
      items: [
        savedItem(world, world.goods.z, { discountPercent: "50", net: "50" }),
      ],
    });
    await changeQuoteSettings(world.orgA, { approvalsOn: false });

    expect(await change(quote, "submit")).toEqual(APPROVAL_NOT_NEEDED);
    expect(await change(quote, "confirm")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      approvalReasons: [],
    });
  });

  it("does not change what already waits for an approval", async () => {
    const quote = await seedPending(world);
    await changeQuoteSettings(world.orgA, { maxDiscountPercent: "100" });
    await signInAs(world.hanna, world.orgA);

    expect(
      await change(quote, "approve", { round: await roundOnPage(quote) }),
    ).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      approvalReasons: ["discount"],
    });
  });
});

describe("the log of a draft counted again", () => {
  it.each([
    ["confirm", "110.7", "121.77"],
    ["submit", "110.69", "121.76"],
  ] as const)(
    "has one entry with both amounts when %s finds new prices",
    async (transition, before, after) => {
      const quote = await seedDraft(
        world,
        transition === "confirm" ? withinTheLimit(world) : aboveTheLimit(world),
      );
      await setListPrice(world.goods.x, "110");

      expect(await change(quote, transition)).toEqual(PRICES_CHANGED);

      expect(audits).toEqual([
        expect.objectContaining({
          organizationId: world.orgA,
          actorUserId: world.marek.id,
          action: "quotes.draft-updated",
          entityType: "quotes.quote",
          entityId: quote.id,
          oldData: { gross: before },
          newData: { gross: after },
        }),
      ]);
    },
  );

  it("has no such entry when the amounts are the same", async () => {
    const clean = await seedDraft(world, withinTheLimit(world));
    const large = await seedDraft(world, aboveTheLimit(world), {}, "Q/2/2027");

    expect(await change(large, "confirm")).toEqual(APPROVAL_NEEDED);
    expect(audits).toEqual([]);

    expect(await change(clean, "confirm")).toMatchObject({ success: true });
    expect(audits.map(({ action }) => action)).toEqual([
      "workflow.status_changed",
    ]);
  });
});
