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

import { wholeText } from "@/features/catalog/__tests__/costs-fixture";
import { erasePersonCommand } from "@/features/contacts/services/commands/erase-person-command";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { customerQuote } from "../services/customer-quote";
import { createApprovalWorld, type ApprovalWorld } from "./approval-fixture";
import {
  dataBehind,
  htmlOf,
  pageBehind,
  seedForCustomer,
  textOf,
} from "./customer-fixture";
import {
  forgetQuoteTraces,
  NOW,
  recordQuoteTraces,
  signInAs,
} from "./quotes-fixture";
import {
  CONTACT_DATA,
  HOME_BUYER,
  NAME_ONLY_BUYER,
  ROUNDING_NOTE,
  seedPrivateApproved,
  seedPrivateSent,
} from "./private-sending-fixture";
import { changePerson, NORTHWIND_BUYER, send, tokenOf } from "./send-fixture";
import { changeTaxRate } from "./versions-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.restoreAllMocks();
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

async function textBehind(token: string, locale: "en" | "pl" = "en") {
  return textOf(htmlOf(await pageBehind(token, locale), locale));
}

const { kind: _kind, ...COPY_WITHOUT_KIND } = NORTHWIND_BUYER;

const SMALL_ITEM = {
  code: null,
  name: "Saved item",
  description: null,
  quantity: "1",
  unitName: "pcs",
  unitPrice: "0.33",
  discountPercent: "0",
  net: "0.33",
  gross: "0.41",
  taxRateName: "Standard",
};

describe("the data for a private person", () => {
  it("has each item with its tax, and the totals counted from the sum", async () => {
    const { versionId } = await seedPrivateSent(world);

    expect(await read(versionId)).toStrictEqual({
      state: "open",
      organizationName: "Org A",
      number: "Q/1/2027",
      versionNumber: 1,
      sentOn: "2027-03-01",
      validUntil: "2027-03-20",
      answeredOn: null,
      buyer: {
        kind: "person",
        name: "Anna Nowak",
        identifierValue: null,
        street: "Lipowa 5",
        postalCode: "00-001",
        city: "Warszawa",
        country: "PL",
        person: null,
      },
      introduction: null,
      terms: null,
      currency: "PLN",
      net: "0.66",
      tax: "0.15",
      gross: "0.81",
      items: [SMALL_ITEM, SMALL_ITEM],
      rates: [{ taxRateName: "Standard", net: "0.66", tax: "0.15" }],
    });
  });

  it.each([
    ["a rate of zero", "PLN", "200", "0", "200"],
    ["a currency without decimals", "JPY", "105", "10", "116"],
    ["a currency with three decimals", "KWD", "1.001", "23", "1.231"],
    ["a half of the smallest coin", "EUR", "1", "0.5", "1.01"],
    ["less than a half of it", "EUR", "1", "0.49", "1"],
    ["a very large amount", "PLN", "900000000000.01", "8", "972000000000.01"],
  ])(
    "has the amount with tax for %s: %s %s at a rate of %s is %s",
    async (_name, currency, net, taxPercent, gross) => {
      const { versionId } = await seedPrivateSent(world, {
        currency,
        items: [{ net, taxPercent }],
      });

      expect(await read(versionId)).toMatchObject({
        net: "0.66",
        tax: "0.15",
        gross: "0.81",
        items: [{ net, gross }],
      });
    },
  );

  it("counts the tax of each item with its own rate, after the discount", async () => {
    const { versionId } = await seedForCustomer(
      world,
      { buyer: HOME_BUYER },
      { companyId: null },
    );

    expect(await read(versionId)).toMatchObject({
      items: [
        { name: "Cable", net: "225", gross: "276.75" },
        { name: "Delivery", net: "50", gross: "54.25" },
      ],
      net: "275",
      tax: "56",
      gross: "331",
    });
  });

  it("is not read from another organization", async () => {
    const { versionId } = await seedPrivateSent(world);

    expect(await read(versionId, world.orgB)).toBeNull();
  });

  it("is only the state for an outdated version", async () => {
    const { versionId, token } = await seedPrivateSent(world, {
      status: "superseded",
    });

    expect(await read(versionId)).toStrictEqual({ state: "outdated" });
    expect((await textBehind(token)).trim()).toBe(
      "This quote is outdated. Ask for the new version.",
    );
  });
});

describe("the same quote for a company", () => {
  it.each([
    ["a new copy", NORTHWIND_BUYER],
    ["a copy saved before there were private persons", COPY_WITHOUT_KIND],
  ])(
    "has no amount of an item with tax and no note: %s",
    async (_name, buyer) => {
      const { versionId, token } = await seedPrivateSent(world, { buyer });

      expect(await read(versionId)).toMatchObject({
        buyer: NORTHWIND_BUYER,
        net: "0.66",
        tax: "0.15",
        gross: "0.81",
        items: [
          { net: "0.33", gross: null },
          { net: "0.33", gross: null },
        ],
      });
      const text = await textBehind(token);
      expect(text).toContain("PLN 0.81");
      expect(text).toContain("Amounts of items are without tax.");
      expect(text).not.toContain("with tax");
      expect(text).not.toContain(ROUNDING_NOTE);
    },
  );
});

describe("the page for a private person", () => {
  it("has the amounts with tax, the totals and the note in English", async () => {
    const { token } = await seedPrivateSent(world);

    const text = await textBehind(token);

    expect(text.match(/PLN 0\.41 with tax/g)).toHaveLength(2);
    for (const part of [
      "PLN 0.33",
      "PLN 0.66",
      "PLN 0.15",
      "PLN 0.81",
      "Amounts of items are without tax.",
      "Tax is counted from the sum, so the items may differ from the total by a rounding.",
      "00-001 Warszawa",
      "Poland",
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain("0.82");
  });

  it("has them in Polish on the Polish page", async () => {
    const { token } = await seedPrivateSent(world);

    const text = await textBehind(token, "pl");

    expect(text.match(/0,41 zł z podatkiem/g)).toHaveLength(2);
    for (const part of [
      "0,81 zł",
      "Kwoty pozycji są bez podatku.",
      "Podatek liczymy od sumy, więc suma pozycji może różnić się od kwoty do zapłaty przez zaokrąglenie.",
      "Polska",
    ]) {
      expect(text).toContain(part);
    }
  });

  it("has only the name of a person without an address", async () => {
    const { token } = await seedPrivateSent(world, { buyer: NAME_ONLY_BUYER });

    const text = await textBehind(token);

    expect(text).toContain("Anna Nowak");
    expect(text).not.toMatch(/Lipowa|Warszawa|Poland|null|undefined/);
  });
});

describe("the page after the sending to a private person", () => {
  it("has no email and no phone in its data, its properties and its HTML", async () => {
    const quote = await seedPrivateApproved(world);
    const token = tokenOf(await send(quote));

    const data = await dataBehind(token);
    const page = await pageBehind(token);

    for (const text of [wholeText(data), wholeText(page), htmlOf(page)]) {
      expect(text).toContain("Anna Nowak");
      expect(text).not.toMatch(CONTACT_DATA);
    }
  });

  it("stays the same when the person moves and the tax rate changes", async () => {
    const quote = await seedPrivateApproved(world);
    const token = tokenOf(await send(quote));
    const before = await dataBehind(token);
    const html = htmlOf(await pageBehind(token));
    expect(before).toMatchObject({
      status: "open",
      value: { buyer: HOME_BUYER, items: [{ net: "90", gross: "110.7" }] },
    });

    await changePerson(quote.personId, {
      firstName: "Joanna",
      street: "Nowa 7",
      postalCode: "99-999",
      city: "Gdynia",
      country: "DE",
    });
    await changeTaxRate(world.inA.standard, { percent: "8" });

    expect(await dataBehind(token)).toEqual(before);
    expect(htmlOf(await pageBehind(token))).toBe(html);
  });

  it("stays the same when the data of the person is removed", async () => {
    const quote = await seedPrivateApproved(world);
    const token = tokenOf(await send(quote));
    const before = await dataBehind(token);

    await signInAs(world.olga, world.orgA);
    expect(
      await erasePersonCommand({ id: quote.personId, typedName: "Nowak" }),
    ).toEqual({ success: true });

    expect(await dataBehind(token)).toEqual(before);
    const text = await textBehind(token);
    expect(text).toContain("Anna Nowak");
    expect(text).toContain("Lipowa 5");
  });
});
