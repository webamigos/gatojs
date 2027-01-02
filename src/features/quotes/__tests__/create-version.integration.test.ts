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

import { ERASED } from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { getQuoteQuery } from "../services/queries/get-quote-query";
import {
  changeQuoteSettings,
  createApprovalWorld,
  historyOf,
  savedItem,
  seedDraft,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import { dataBehind, linkFor } from "./customer-fixture";
import {
  archiveCompany,
  audits,
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  SAVED_AT,
  sentEvents,
  signInAs,
  storedItems,
  storedQuote,
  storedVersions,
} from "./quotes-fixture";
import {
  changePerson,
  changeQuote,
  NORTHWIND_BUYER,
  seedSent,
} from "./send-fixture";
import {
  madeVersion,
  makeVersion,
  setTimezone,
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

const at = (moment: string) => vi.setSystemTime(new Date(moment));

const column = (day: string) => new Date(`${day}T00:00:00.000Z`);

function seedLarge(status: string) {
  return seedDraft(
    world,
    {
      version: { net: "515", tax: "111.2", gross: "626.2" },
      items: [
        savedItem(world, world.goods.x, {
          quantity: "3",
          discountPercent: "10",
          net: "270",
        }),
        typedBefore(world, { code: "D1", description: "To the door" }),
        savedItem(world, world.goods.y, {
          quantity: "2",
          discountPercent: "2.5",
          net: "195",
        }),
      ],
    },
    {
      status,
      sentAt: SAVED_AT,
      submittedById: world.marek.id,
      submittedAt: SAVED_AT,
      buyer: NORTHWIND_BUYER,
      introduction: "Good morning",
      terms: "Paid in 14 days",
      internalNote: "Asks for more",
      validUntil: "2027-02-10",
    },
  );
}

async function latestOf(quoteId: string) {
  return (await storedVersions(quoteId)).at(-1);
}

describe("a new version", () => {
  it.each(["sent", "rejected", "expired"])(
    "of one that is %s is a draft with the same content, made by the person who asked",
    async (status) => {
      const quote = await seedLarge(status);
      await signInAs(world.teresa, world.orgA);

      expect(await makeVersion(quote)).toEqual(madeVersion(2));

      const versions = await storedVersions(quote.id);
      expect(versions).toHaveLength(2);
      const made = versions[1];
      expect(await storedVersion(made?.id ?? "")).toMatchObject({
        organizationId: world.orgA,
        quoteNumber: "Q/1/2027",
        versionNumber: 2,
        status: "draft",
        statusSince: NOW,
        validUntil: column("2027-03-31"),
        introduction: "Good morning",
        terms: "Paid in 14 days",
        internalNote: "Asks for more",
        net: "515",
        tax: "111.2",
        gross: "626.2",
        createdById: world.teresa.id,
        submittedById: null,
        submittedAt: null,
        sentAt: null,
        buyer: null,
        calculation: 1,
      });
      expect(made?.approvalReasons.toSorted()).toEqual([
        "margin",
        "margin-unknown",
      ]);
      expect(await storedItems(made?.id ?? "")).toMatchObject([
        {
          organizationId: world.orgA,
          position: 0,
          variantId: world.goods.x,
          quantity: "3",
          discountPercent: "10",
          unitPrice: "100",
          listPrice: "100",
          priceListName: "Sales",
          net: "270",
          taxRateName: "Standard",
        },
        {
          position: 1,
          variantId: null,
          code: "D1",
          name: "Delivery",
          description: "To the door",
          unitName: "pcs",
          quantity: "1",
          discountPercent: "0",
          unitPrice: "50",
          net: "50",
          taxRateName: "Reduced",
          taxPercent: "8.5",
        },
        {
          position: 2,
          variantId: world.goods.y,
          quantity: "2",
          discountPercent: "2.5",
          net: "195",
        },
      ]);
    },
  );

  it("is the current one of its quote, and the source and its items stay as they were", async () => {
    const quote = await seedLarge("rejected");
    const source = await storedVersion(quote.versionId);
    const items = await storedItems(quote.versionId);

    await makeVersion(quote);

    expect(await storedQuote(quote.id)).toMatchObject({
      number: "Q/1/2027",
      currentVersionId: (await latestOf(quote.id))?.id,
      ownerId: world.marek.id,
      companyId: world.own.northwind,
      currency: "PLN",
    });
    expect(await storedVersion(quote.versionId)).toEqual(source);
    expect(await storedItems(quote.versionId)).toEqual(items);
  });

  it("starts its history, is one event and one entry of the log", async () => {
    const quote = await seedSent(world);

    await makeVersion(quote);

    const made = await latestOf(quote.id);
    expect(await historyOf(made?.id ?? "")).toEqual([
      {
        workflow: "quotes.version",
        transition: null,
        fromStatus: null,
        toStatus: "draft",
        reason: null,
        actorUserId: world.marek.id,
      },
    ]);
    expect(await historyOf(quote.versionId)).toEqual([]);
    expect(sentEvents()).toEqual([
      {
        name: "quotes.version-created",
        payload: {
          quoteId: quote.id,
          number: "Q/1/2027",
          versionId: made?.id,
          versionNumber: 2,
        },
      },
    ]);
    expect(audits).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: world.marek.id,
        action: "quotes.version-created",
        entityType: "quotes.quote",
        entityId: quote.id,
        newData: { number: "Q/1/2027", versionNumber: 2 },
      }),
    ]);
    expect(JSON.stringify([sentEvents(), audits])).not.toMatch(
      /Anna|Nowak|Northwind/,
    );
  });

  it("does not stop the link of the sent one", async () => {
    const quote = await seedSent(world);
    const token = await linkFor(world.orgA, quote.versionId);

    await makeVersion(quote);

    expect(await dataBehind(token)).toMatchObject({
      status: "open",
      value: { state: "open", versionNumber: 1 },
    });
  });

  it("is made for an archived company", async () => {
    const quote = await seedSent(world);
    await archiveCompany(world.own.northwind);

    expect(await makeVersion(quote)).toEqual(madeVersion(2));
    expect(await latestOf(quote.id)).toMatchObject({ status: "draft" });
  });
});

describe("the last valid day of a new version", () => {
  it.each([
    ["2027-03-01T22:59:59.999Z", "Europe/Warsaw", 30, "2027-03-31"],
    ["2027-03-01T23:00:00.000Z", "Europe/Warsaw", 30, "2027-04-01"],
    ["2027-03-02T04:59:59.000Z", "America/New_York", 30, "2027-03-31"],
    ["2027-03-01T10:00:00.000Z", "Europe/Warsaw", 14, "2027-03-15"],
  ])(
    "at %s in %s for %i days is %s",
    async (moment, timezone, validForDays, day) => {
      await setTimezone(world.orgA, timezone);
      await changeQuoteSettings(world.orgA, { validForDays });
      const quote = await seedSent(world);
      at(moment);

      await makeVersion(quote);

      expect(await latestOf(quote.id)).toMatchObject({
        versionNumber: 2,
        validUntil: column(day),
      });
    },
  );

  it("is 30 days ahead before anyone saved the settings", async () => {
    await withoutTenantScope("test seed", () =>
      prisma.quoteSettings.deleteMany({
        where: { organizationId: world.orgA },
      }),
    );
    const quote = await seedSent(world);

    await makeVersion(quote);

    expect(await latestOf(quote.id)).toMatchObject({
      versionNumber: 2,
      validUntil: column("2027-03-31"),
    });
  });
});

describe("the recipient of a new version", () => {
  const unlink = () =>
    withoutTenantScope("test seed", () =>
      prisma.companyPerson.deleteMany({
        where: { personId: world.own.anna },
      }),
    );

  it.each<[string, () => Promise<unknown>]>([
    ["archived", () => changePerson(world.own.anna, { archivedAt: SAVED_AT })],
    ["erased", () => changePerson(world.own.anna, ERASED)],
    ["no longer a person of the company", unlink],
  ])(
    "is gone when the person was %s, and the sent one still shows the name",
    async (_name, leave) => {
      const quote = await seedSent(world);
      await leave();

      expect(await makeVersion(quote)).toEqual(madeVersion(2));

      expect(await storedQuote(quote.id)).toMatchObject({ personId: null });
      expect(await getQuoteQuery(quote.id)).toMatchObject({
        person: null,
        current: {
          versionNumber: 2,
          isSent: false,
          sentTo: null,
          hasLostPerson: true,
        },
      });
      expect(await getQuoteQuery(quote.id, 1)).toMatchObject({
        current: { versionNumber: 1, isSent: true, sentTo: "Anna Nowak" },
      });
      expect((await storedVersion(quote.versionId)).buyer).toEqual(
        NORTHWIND_BUYER,
      );
    },
  );

  it("stays when the person is still there", async () => {
    const quote = await seedSent(world);

    await makeVersion(quote);

    expect(await storedQuote(quote.id)).toMatchObject({
      personId: world.own.anna,
    });
    expect(await getQuoteQuery(quote.id)).toMatchObject({
      person: { name: "Anna Nowak" },
      current: { versionNumber: 2, hasLostPerson: false },
    });
  });

  it("is not lost when the quote never had one", async () => {
    const quote = await seedSent(world, {
      buyer: { ...NORTHWIND_BUYER, person: null },
    });
    await changeQuote(quote.id, { personId: null });

    await makeVersion(quote);

    expect(await getQuoteQuery(quote.id)).toMatchObject({
      person: null,
      current: { versionNumber: 2, hasLostPerson: false },
    });
  });
});
