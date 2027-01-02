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
import type { QuoteInput } from "../contracts/quote.schemas";
import { createQuoteCommand } from "../services/commands/create-quote-command";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import { previewTotalsQuery } from "../services/queries/preview-totals-query";
import {
  change,
  createApprovalWorld,
  storedVersion,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import { seedPrivate, seedPrivateSent, seedWholesale } from "./private-fixture";
import {
  NOW,
  quoteInput,
  SAVED_VERSION,
  seedQuote,
  signInAs,
  storedItems,
  storedVersions,
} from "./quotes-fixture";
import { madeVersion, makeVersion } from "./versions-fixture";

let world: ApprovalWorld;

const one = (variantId: string) => [
  { variantId, quantity: "1", discountPercent: "0" },
];

async function pricesOf(fields: Partial<QuoteInput>) {
  const result = await createQuoteCommand(
    quoteInput(world.own, { items: one(world.own.cable), ...fields }),
  );
  expect(result).toMatchObject({ success: true });
  const [version] = await storedVersions(result.data?.id ?? "");
  return storedItems(version?.id ?? "");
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

describe("a list for everybody with 100 and a list of the group with 80", () => {
  it("give 100 to a private person of a company in the group, and 80 to the company", async () => {
    await seedWholesale(world.orgA, world.own.northwind, world.own.cable);

    expect(
      await pricesOf({ companyId: null, personId: world.own.anna }),
    ).toMatchObject([
      { unitPrice: "100", listPrice: "100", priceListName: "Standard" },
    ]);
    expect(await pricesOf({ personId: world.own.anna })).toMatchObject([
      { unitPrice: "80", listPrice: "80", priceListName: "Wholesale" },
    ]);
  });

  it("give the same in the preview", async () => {
    await seedWholesale(world.orgA, world.own.northwind, world.own.cable);
    const preview = (companyId: string | null) =>
      previewTotalsQuery({
        companyId,
        currency: "PLN",
        items: one(world.own.cable),
      });

    expect(await preview(null)).toMatchObject({
      items: [{ unitPrice: "100", priceListName: "Standard" }],
      totals: { net: "100", tax: "23", gross: "123" },
    });
    expect(await preview(world.own.northwind)).toMatchObject({
      items: [{ unitPrice: "80", priceListName: "Wholesale" }],
      totals: { net: "80", tax: "18.4", gross: "98.4" },
    });
  });

  it("change the price when a draft moves from the company to the person", async () => {
    await seedWholesale(world.orgA, world.own.northwind, world.own.cable);
    const draft = await seedQuote(world.orgA, world.own, "Q/7/2027", {
      quote: { personId: world.own.anna },
      items: [{ variantId: world.own.cable, unitPrice: "80", net: "80" }],
    });

    expect(
      await updateDraftCommand({
        ...quoteInput(world.own, {
          companyId: null,
          personId: world.own.anna,
          items: one(world.own.cable),
        }),
        versionId: draft.versionId,
        version: SAVED_VERSION,
      }),
    ).toEqual({ success: true });
    expect(await storedItems(draft.versionId)).toMatchObject([
      { unitPrice: "100", priceListName: "Standard" },
    ]);
  });

  it("do not stop the confirmation of a draft with 100 for a private person", async () => {
    await seedWholesale(world.orgA, world.own.northwind, world.goods.x);
    const { version, items } = withinTheLimit(world);
    const quote = await seedPrivate(world.orgA, world.own, "Q/7/2027", {
      version: { ...version, createdById: world.marek.id },
      items,
    });

    expect(await change(quote, "confirm")).toMatchObject({ success: true });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "approved",
      net: "90",
    });
  });

  it("give 100 to the next version for a private person", async () => {
    await seedWholesale(world.orgA, world.own.northwind, world.goods.x);
    const quote = await seedPrivateSent(world);

    expect(await makeVersion(quote)).toEqual(madeVersion(2));

    const [, next] = await storedVersions(quote.id);
    expect(await storedItems(next?.id ?? "")).toMatchObject([
      { unitPrice: "100", priceListName: "Sales", net: "90" },
    ]);
  });
});
