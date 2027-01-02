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
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { erasePersonCommand } from "@/features/contacts/services/commands/erase-person-command";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { customerQuote } from "../services/customer-quote";
import {
  changeQuoteSettings,
  createApprovalWorld,
  setListPrice,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  dataBehind,
  htmlOf,
  linkFor,
  pageBehind,
  seedForCustomer,
  textOf,
} from "./customer-fixture";
import {
  archiveCompany,
  NOW,
  PAGE_NOT_FOUND,
  SAVED_AT,
  seedQuote,
  signInAs,
  UNKNOWN_ID,
} from "./quotes-fixture";
import {
  changeCompany,
  changePerson,
  changeQuote,
  linksTo,
  NORTHWIND_BUYER,
  seedApproved,
  send,
  tokenOf,
} from "./send-fixture";

const ANSWERED_AT = new Date("2027-03-04T23:30:00.000Z");

const SHOWN = {
  state: "open",
  organizationName: "Org A",
  number: "Q/1/2027",
  versionNumber: 7,
  sentOn: "2027-03-01",
  validUntil: "2027-03-20",
  answeredOn: null,
  buyer: NORTHWIND_BUYER,
  introduction: "Good morning",
  terms: "Paid in 14 days",
  currency: "PLN",
  net: "275",
  tax: "56",
  gross: "331",
  items: [
    {
      code: "GOODS-X",
      name: "Cable",
      description: "Copper",
      quantity: "2.5",
      unitName: "pcs",
      unitPrice: "100",
      discountPercent: "10",
      net: "225",
      gross: null,
      taxRateName: "Standard",
    },
    {
      code: null,
      name: "Delivery",
      description: null,
      quantity: "1",
      unitName: "pcs",
      unitPrice: "50",
      discountPercent: "0",
      net: "50",
      gross: null,
      taxRateName: "Reduced",
    },
  ],
  rates: [
    { taxRateName: "Standard", net: "225", tax: "51.75" },
    { taxRateName: "Reduced", net: "50", tax: "4.25" },
  ],
};

let world: ApprovalWorld;

const at = (moment: string) => vi.setSystemTime(new Date(moment));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function read(versionId: string, organizationId = world.orgA) {
  return runInRequestOrganization({ organizationId }, () =>
    customerQuote({ organizationId, versionId }),
  );
}

async function saveAnswer(
  { id, versionId }: { id: string; versionId: string },
  answer: "accepted" | "rejected",
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.quoteAnswer.create({
      data: {
        organizationId: world.orgA,
        quoteId: id,
        versionId,
        acceptedQuoteId: answer === "accepted" ? id : null,
        answer,
        answeredAt: ANSWERED_AT,
        channel: "link",
      },
    }),
  );
}

describe("what the customer gets", () => {
  it("is exactly this list of fields, with the items in their order", async () => {
    const { versionId } = await seedForCustomer(world, {
      sentAt: new Date("2027-02-28T23:30:00.000Z"),
    });

    expect(await read(versionId)).toStrictEqual(SHOWN);
  });

  it("has nothing in place of what was not written", async () => {
    const { versionId } = await seedForCustomer(world, {
      introduction: null,
      terms: null,
      buyer: {
        name: "Contoso",
        identifierValue: null,
        street: null,
        postalCode: null,
        city: null,
        country: null,
        person: null,
      },
    });

    expect(await read(versionId)).toMatchObject({
      introduction: null,
      terms: null,
      buyer: { name: "Contoso", street: null, person: null },
    });
  });

  it("is the version of the link and not the newest one", async () => {
    const quote = await seedForCustomer(world);
    await withoutTenantScope("test seed", () =>
      prisma.quoteVersion.create({
        data: {
          organizationId: world.orgA,
          quoteId: quote.id,
          quoteNumber: "Q/1/2027",
          versionNumber: 8,
          validUntil: new Date("2027-04-30T00:00:00.000Z"),
          net: "1",
          tax: "0",
          gross: "1",
        },
      }),
    );

    expect(await read(quote.versionId)).toStrictEqual(SHOWN);
  });
});

describe("the state of the quote for the customer", () => {
  it("is open on the last valid day, and expired from midnight in the timezone of the organization", async () => {
    const { versionId } = await seedForCustomer(world, {
      validUntil: "2027-03-01",
    });

    at("2027-03-01T22:59:59.999Z");
    expect(await read(versionId)).toMatchObject({ state: "open" });
    at("2027-03-01T23:00:00.000Z");
    expect(await read(versionId)).toStrictEqual({
      ...SHOWN,
      state: "expired",
      validUntil: "2027-03-01",
    });
  });

  it("is counted in UTC for an organization without a timezone", async () => {
    await prisma.organization.update({
      where: { id: world.orgA },
      data: { timezone: null },
    });
    const { versionId } = await seedForCustomer(world, {
      validUntil: "2027-03-01",
      sentAt: new Date("2027-02-28T23:30:00.000Z"),
    });

    at("2027-03-01T23:59:59.999Z");
    expect(await read(versionId)).toMatchObject({
      state: "open",
      sentOn: "2027-02-28",
    });
    at("2027-03-02T00:00:00.000Z");
    expect(await read(versionId)).toMatchObject({ state: "expired" });
  });

  it.each(["accepted", "rejected"] as const)(
    "is %s with the day of the answer, also after the last valid day",
    async (status) => {
      const quote = await seedForCustomer(world, { status });
      await saveAnswer(quote, status);
      at("2027-04-01T10:00:00.000Z");

      expect(await read(quote.versionId)).toStrictEqual({
        ...SHOWN,
        state: status,
        answeredOn: "2027-03-05",
      });
    },
  );

  it("is expired for an expired version, also when the clock says otherwise", async () => {
    const { versionId } = await seedForCustomer(world, { status: "expired" });

    expect(await read(versionId)).toStrictEqual({
      ...SHOWN,
      state: "expired",
    });
  });

  it("is only outdated for a version with a newer one", async () => {
    const { versionId } = await seedForCustomer(world, {
      status: "superseded",
    });

    expect(await read(versionId)).toStrictEqual({ state: "outdated" });
  });

  it.each(["draft", "pending_approval", "approved"])(
    "is nothing for a version that is %s",
    async (status) => {
      const { versionId } = await seedForCustomer(world, {
        status,
        sentAt: null,
      });

      expect(await read(versionId)).toBeNull();
      await expect(
        pageBehind(await linkFor(world.orgA, versionId)),
      ).rejects.toMatchObject(PAGE_NOT_FOUND);
    },
  );

  it("stays for an accepted quote that the company archived", async () => {
    const quote = await seedForCustomer(
      world,
      { status: "accepted" },
      { archivedAt: SAVED_AT },
    );
    await saveAnswer(quote, "accepted");

    expect(await read(quote.versionId)).toMatchObject({
      state: "accepted",
      gross: "331",
    });
  });
});

describe("a quote of another organization", () => {
  it("is not read by its id, nor an unknown one", async () => {
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027", {
      version: { status: "sent", sentAt: SAVED_AT, buyer: NORTHWIND_BUYER },
    });
    const own = await seedForCustomer(world);

    expect(await read(foreign.versionId)).toBeNull();
    expect(await read(own.versionId, world.orgB)).toBeNull();
    expect(await read(UNKNOWN_ID)).toBeNull();
    expect(await read(own.id)).toBeNull();
    expect(await read(foreign.versionId, world.orgB)).toMatchObject({
      state: "open",
      organizationName: "Org B",
    });
  });

  it("is not found through a link of this one", async () => {
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027", {
      version: { status: "sent", sentAt: SAVED_AT, buyer: NORTHWIND_BUYER },
    });

    await expect(
      pageBehind(await linkFor(world.orgA, foreign.versionId)),
    ).rejects.toMatchObject(PAGE_NOT_FOUND);
  });
});

describe("the page behind the link", () => {
  it("has the quote in English, and a choice without a field to fill or a button", async () => {
    const { versionId } = await seedForCustomer(world);

    const html = htmlOf(await pageBehind(await linkFor(world.orgA, versionId)));

    const text = textOf(html);
    for (const part of [
      "Q/1/2027",
      "Org A",
      "Northwind",
      "PL5260001246",
      "Anna Nowak",
      "Good morning",
      "Paid in 14 days",
      "Cable",
      "GOODS-X",
      "Copper",
      "Delivery",
      "PLN 225.00",
      "PLN 275.00",
      "PLN 51.75",
      "PLN 4.25",
      "PLN 331.00",
      "This quote is valid until Mar 20, 2027.",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).toContain("Anyone who has this link can accept the quote.");
    expect(html.match(/role="radio"/g)).toHaveLength(2);
    expect(html).not.toMatch(
      /<(?:button|textarea)\b|role="checkbox"|aria-checked="true"/,
    );
  });

  it("has the amounts and days of the Polish page in Polish", async () => {
    const { versionId } = await seedForCustomer(world);
    const token = await linkFor(world.orgA, versionId);

    const text = textOf(htmlOf(await pageBehind(token, "pl"), "pl"));

    expect(text).toContain("331,00 zł");
    expect(text).toContain("51,75 zł");
    expect(text).toContain("Oferta jest ważna do 20 mar 2027.");
    expect(text).not.toMatch(/PLN|Mar 20|valid/);
  });

  it("has for an outdated quote only the sentence about it", async () => {
    const { versionId } = await seedForCustomer(world, {
      status: "superseded",
    });

    const page = await pageBehind(await linkFor(world.orgA, versionId));

    expect(textOf(htmlOf(page)).trim()).toBe(
      "This quote is outdated. Ask for the new version.",
    );
  });

  it.each([
    ["closed", { revokedAt: SAVED_AT }],
    ["ended", { expiresAt: NOW }],
    ["made for another kind of record", { target: "share-links.other" }],
  ])("is not found through a link that was %s", async (_name, fields) => {
    const { versionId } = await seedForCustomer(world);
    const token = await linkFor(world.orgA, versionId, fields);

    await expect(pageBehind(token)).rejects.toMatchObject(PAGE_NOT_FOUND);
  });

  it.each(["", "token", "A".repeat(65)])(
    "is not found with the token %j",
    async (token) => {
      await seedForCustomer(world);

      await expect(pageBehind(token)).rejects.toMatchObject(PAGE_NOT_FOUND);
    },
  );
});

describe("the page after the sending", () => {
  it("stays the same when the catalog, the company and the person change", async () => {
    await signInAs(world.marek, world.orgA);
    const quote = await seedApproved(world);
    const token = tokenOf(await send(quote));
    const before = await dataBehind(token);
    const html = htmlOf(await pageBehind(token));
    expect(before).toMatchObject({
      status: "open",
      value: {
        state: "open",
        buyer: NORTHWIND_BUYER,
        items: [{ unitPrice: "100", net: "90", taxRateName: "Standard" }],
        gross: "110.7",
      },
    });

    await setListPrice(world.goods.x, "110");
    await changeQuoteSettings(world.orgA, { linkDaysAfterEnd: 0 });
    await changeCompany(world.own.northwind, {
      name: "Renamed",
      identifierValue: "PL0000000000",
      street: "Other 2",
      postalCode: "99-999",
      city: "Other",
      country: "DE",
    });
    await changePerson(world.own.anna, {
      firstName: "Joanna",
      lastName: "Other",
      email: "other@example.com",
    });
    await changeQuote(quote.id, { companyId: world.own.contoso });
    await withoutTenantScope("test seed", async () => {
      await prisma.product.updateMany({
        where: { organizationId: world.orgA },
        data: { name: "Renamed product", description: "Other" },
      });
      await prisma.productVariant.updateMany({
        where: { organizationId: world.orgA },
        data: { name: "Renamed variant", archivedAt: SAVED_AT },
      });
      await prisma.taxRate.updateMany({
        where: { organizationId: world.orgA },
        data: { name: "Renamed rate", percent: "8" },
      });
      await prisma.catalogUnit.updateMany({
        where: { organizationId: world.orgA },
        data: { name: "box" },
      });
    });
    await archiveCompany(world.own.northwind);

    expect(await dataBehind(token)).toEqual(before);
    expect(htmlOf(await pageBehind(token))).toBe(html);
    expect(await linksTo(quote.versionId)).toMatchObject([
      { expiresAt: new Date("2027-06-18T22:00:00.000Z") },
    ]);
  });

  it("still has the name of a person whose data was removed", async () => {
    await signInAs(world.marek, world.orgA);
    const token = tokenOf(await send(await seedApproved(world)));
    const before = await dataBehind(token);

    await signInAs(world.olga, world.orgA);
    expect(
      await erasePersonCommand({ id: world.own.anna, typedName: "Nowak" }),
    ).toEqual({ success: true });

    expect(await dataBehind(token)).toEqual(before);
    expect(textOf(htmlOf(await pageBehind(token)))).toContain("Anna Nowak");
  });
});
