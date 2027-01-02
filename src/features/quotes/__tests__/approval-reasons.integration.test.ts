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

import { seedCosts } from "@/features/catalog/__tests__/costs-fixture";
import { prisma } from "@/shared/lib/prisma";
import type { QuoteInput } from "../contracts/quote.schemas";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import {
  aboveTheLimit,
  changeQuoteSettings,
  createApprovalWorld,
  seedDraft,
  seedQuoteSettings,
  storedVersion,
  versionOnPage,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  NOW,
  quoteInput,
  seedPriceList,
  signInAs,
  storedVersions,
  typedItem,
} from "./quotes-fixture";

let world: ApprovalWorld;

const product = (variantId: string, discountPercent = "0", fields = {}) => ({
  variantId,
  quantity: "1",
  discountPercent,
  ...fields,
});

async function reasonsOf(
  items: QuoteInput["items"],
  fields: Partial<QuoteInput> = {},
): Promise<string[]> {
  const saved = await createQuoteCommand(
    quoteInput(world.own, { items, ...fields }),
  );
  expect(saved).toMatchObject({ success: true });
  const [version] = await storedVersions(saved.data?.id ?? "");
  return version?.approvalReasons ?? ["no version"];
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the reasons saved with a new draft of a salesperson", () => {
  it("are none up to the limit of the discount, and the discount above it", async () => {
    expect(await reasonsOf([product(world.goods.x, "10")])).toEqual([]);
    expect(await reasonsOf([product(world.goods.x, "10.01")])).toEqual([
      "discount",
    ]);
  });

  it("are the margin when the discount makes it too low", async () => {
    expect(await reasonsOf([product(world.goods.y)])).toEqual([]);
    expect(await reasonsOf([product(world.goods.y, "2")])).toEqual(["margin"]);
  });

  it("are none for a margin equal to the lowest one", async () => {
    expect(await reasonsOf([product(world.goods.y, "1.25")])).toEqual([]);
    expect(await reasonsOf([product(world.goods.y, "1.26")])).toEqual([
      "margin",
    ]);
  });

  it("count the margin of the whole quantity", async () => {
    expect(
      await reasonsOf([product(world.goods.y, "1.25", { quantity: "3" })]),
    ).toEqual([]);
    expect(
      await reasonsOf([product(world.goods.y, "2", { quantity: "3" })]),
    ).toEqual(["margin"]);
  });

  it("are an unknown margin without a cost and for an item typed by hand", async () => {
    expect(await reasonsOf([product(world.goods.z)])).toEqual([
      "margin-unknown",
    ]);
    expect(await reasonsOf([typedItem(world.inA.standard)])).toEqual([
      "margin-unknown",
    ]);
  });

  it("are a missing list price when a person typed the price of a product", async () => {
    expect(
      await reasonsOf([
        product(world.goods.unlisted, "0", { unitPrice: "100" }),
      ]),
    ).toEqual(["no-list-price"]);
  });

  it("are an unknown margin in a currency other than the one of the catalog", async () => {
    await seedPriceList(world.orgA, "Euro", {
      currency: "EUR",
      prices: [[world.goods.x, "0", "100"]],
    });

    expect(
      await reasonsOf([product(world.goods.x)], { currency: "EUR" }),
    ).toEqual(["margin-unknown"]);
  });

  it("are all of them in one order, each once", async () => {
    expect(
      await reasonsOf([
        product(world.goods.unlisted, "0", { unitPrice: "100" }),
        product(world.goods.z),
        product(world.goods.z),
        product(world.goods.y, "2"),
        product(world.goods.x, "50"),
      ]),
    ).toEqual(["discount", "margin", "margin-unknown", "no-list-price"]);
  });

  it("are none when approvals are turned off", async () => {
    await changeQuoteSettings(world.orgA, { approvalsOn: false });

    expect(
      await reasonsOf([
        product(world.goods.z, "50"),
        product(world.goods.y, "99"),
        product(world.goods.unlisted, "0", { unitPrice: "1" }),
        typedItem(world.inA.standard),
      ]),
    ).toEqual([]);
  });
});

describe("the limit of the discount", () => {
  it("is 0 before anybody sets it, whatever another organization allows", async () => {
    await prisma.quoteSettings.deleteMany({
      where: { organizationId: world.orgA },
    });
    await seedQuoteSettings(world.orgB, {
      approvalsOn: false,
      maxDiscountPercent: "100",
    });

    expect(await reasonsOf([product(world.goods.x)])).toEqual([]);
    expect(await reasonsOf([product(world.goods.x, "0.01")])).toEqual([
      "discount",
    ]);
  });
});

describe("the reasons of a draft that is saved again", () => {
  const save = async (versionId: string, items: QuoteInput["items"]) =>
    updateDraftCommand({
      ...quoteInput(world.own, { items }),
      versionId,
      version: await versionOnPage(versionId),
    });

  it("are counted again and shown on the page of the quote", async () => {
    const { id, versionId } = await seedDraft(world, aboveTheLimit(world));

    expect(await save(versionId, [product(world.goods.x, "10")])).toEqual({
      success: true,
    });
    expect((await storedVersion(versionId)).approvalReasons).toEqual([]);

    expect(await save(versionId, [product(world.goods.y, "11")])).toEqual({
      success: true,
    });
    expect(await getQuoteQuery(id)).toMatchObject({
      current: { approvalReasons: ["discount", "margin"] },
    });
  });

  it("use the lowest margin of the product before the one of the settings", async () => {
    const { productId } = await prisma.productVariant.findFirstOrThrow({
      where: { id: world.own.cable, organizationId: world.orgA },
    });
    await seedCosts(world.orgA, productId, {
      minimum: "60",
      costs: [[world.own.cable, "50"]],
    });

    expect(await reasonsOf([product(world.own.cable)])).toEqual(["margin"]);
  });
});
