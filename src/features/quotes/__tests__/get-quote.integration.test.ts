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
import { getQuoteQuery } from "../services/queries/get-quote-query";
import {
  archiveCompany,
  createQuotesWorld,
  SAVED_AT,
  SAVED_VERSION,
  seedPerson,
  seedQuote,
  seedVersion,
  signInAs,
  UNKNOWN_ID,
  type QuotesWorld,
} from "./quotes-fixture";

let world: QuotesWorld;

beforeEach(async () => {
  world = await createQuotesWorld();
  await signInAs(world.marek, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a quote", () => {
  it("is shown with its saved items and the tax of each rate", async () => {
    const quote = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { personId: world.own.anna, ownerId: world.olga.id },
      version: {
        net: "84.42",
        tax: "14.85",
        gross: "99.27",
        introduction: "Hello",
        internalNote: "Note",
        approvalReasons: ["margin", "no-list-price"],
      },
      items: [
        {
          variantId: world.own.cable,
          code: "OLD",
          name: "Old cable",
          description: "Old text",
          quantity: "3",
          listPrice: "19.99",
          priceListName: "Old list",
          unitPrice: "19.99",
          discountPercent: "10",
          net: "53.97",
          taxRateId: world.inA.standard,
          taxRateName: "Old 23%",
          taxPercent: "23",
        },
        {
          quantityDigits: 3,
          quantity: "7",
          unitPrice: "4.35",
          net: "30.45",
          taxRateId: world.inA.reduced,
          taxRateName: "Old 8%",
          taxPercent: "8",
        },
      ],
    });

    expect(await getQuoteQuery(quote.id)).toEqual({
      id: quote.id,
      number: "Q/1/2027",
      company: {
        id: world.own.northwind,
        name: "Northwind",
        isArchived: false,
      },
      person: { id: world.own.anna, name: "Anna Nowak" },
      owner: { id: world.olga.id, name: "olga" },
      currency: "PLN",
      archivedAt: null,
      wasSent: false,
      canHaveNewVersion: false,
      currentVersionNumber: 1,
      versions: [
        {
          versionNumber: 1,
          status: "draft",
          gross: "99.27",
          validUntil: "2027-03-20",
        },
      ],
      current: {
        id: quote.versionId,
        versionNumber: 1,
        version: SAVED_VERSION,
        status: "draft",
        validUntil: "2027-03-20",
        introduction: "Hello",
        terms: null,
        internalNote: "Note",
        approvalReasons: ["margin", "no-list-price"],
        net: "84.42",
        tax: "14.85",
        gross: "99.27",
        isSent: false,
        sentTo: null,
        hasLostPerson: false,
        items: [
          {
            id: expect.any(String),
            variantId: world.own.cable,
            code: "OLD",
            name: "Old cable",
            description: "Old text",
            unitName: "pcs",
            quantityDigits: 1,
            quantity: "3",
            listPrice: "19.99",
            priceListName: "Old list",
            unitPrice: "19.99",
            discountPercent: "10",
            net: "53.97",
            taxRateId: world.inA.standard,
            taxRateName: "Old 23%",
            isAvailable: true,
            before: null,
          },
          {
            id: expect.any(String),
            variantId: null,
            code: null,
            name: "Saved item",
            description: null,
            unitName: "pcs",
            quantityDigits: 3,
            quantity: "7",
            listPrice: null,
            priceListName: null,
            unitPrice: "4.35",
            discountPercent: "0",
            net: "30.45",
            taxRateId: world.inA.reduced,
            taxRateName: "Old 8%",
            isAvailable: true,
            before: null,
          },
        ],
        rates: [
          {
            taxRateId: world.inA.standard,
            taxRateName: "Old 23%",
            net: "53.97",
            tax: "12.41",
          },
          {
            taxRateId: world.inA.reduced,
            taxRateName: "Old 8%",
            net: "30.45",
            tax: "2.44",
          },
        ],
      },
    });
  });

  it("is shown also from the archive, without a person and a salesperson", async () => {
    const { id } = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { archivedAt: SAVED_AT },
    });
    await archiveCompany(world.own.northwind);

    expect(await getQuoteQuery(id)).toMatchObject({
      company: { name: "Northwind", isArchived: true },
      person: null,
      owner: null,
      archivedAt: SAVED_AT,
    });
  });

  it.each([
    [{ firstName: "Anna" }, "Anna"],
    [{ lastName: "Nowak" }, "Nowak"],
  ])("shows a person with only %j as %j", async (fields, name) => {
    const personId = await seedPerson(world.orgA, fields);
    const { id } = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      quote: { personId },
    });

    expect(await getQuoteQuery(id)).toMatchObject({
      person: { id: personId, name },
    });
  });

  it("knows that an earlier version was sent, and shows the current one", async () => {
    const { id } = await seedQuote(world.orgA, world.own, "Q/1/2027", {
      version: { status: "rejected", sentAt: SAVED_AT },
      items: [{ name: "Of version 1" }],
    });
    const second = await seedVersion(
      world.orgA,
      id,
      world.own.exempt,
      { versionNumber: 2 },
      [{ name: "Of version 2" }],
    );

    expect(await getQuoteQuery(id)).toMatchObject({
      wasSent: true,
      current: {
        id: second,
        versionNumber: 2,
        status: "draft",
        items: [{ name: "Of version 2" }],
      },
    });
  });

  it("of A is not there for B", async () => {
    const own = await seedQuote(world.orgA, world.own, "Q/1/2027");
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027");

    expect(await getQuoteQuery(foreign.id)).toBeNull();

    await signInAs(world.celina, world.orgB);

    expect(await getQuoteQuery(own.id)).toBeNull();
    expect(await getQuoteQuery(foreign.id)).toMatchObject({ id: foreign.id });
  });

  it.each([UNKNOWN_ID, "new", "", "Q/1/2027"])(
    "is not there for the id %j",
    async (id) => {
      await seedQuote(world.orgA, world.own, "Q/1/2027");

      expect(await getQuoteQuery(id)).toBeNull();
    },
  );
});
