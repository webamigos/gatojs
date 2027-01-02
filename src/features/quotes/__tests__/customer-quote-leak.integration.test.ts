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

import {
  secretsIn,
  wholeText,
} from "@/features/catalog/__tests__/costs-fixture";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { closeLinksCommand } from "../services/commands/close-links-command";
import { createLinkCommand } from "../services/commands/create-link-command";
import {
  createApprovalWorld,
  savedItem,
  storedVersion,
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
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  SAVED_AT,
  seedQuote,
  signInAs,
} from "./quotes-fixture";
import {
  changeCompany,
  changePerson,
  changeQuote,
  NEW_ADDRESS,
  NORTHWIND_ADDRESS,
  NORTHWIND_BUYER,
  seedLinkTo,
  send,
  VALIDITY_ENDED,
} from "./send-fixture";

const SECRET_WORD = /SECRET-[A-Z]+/g;
const REASON = /margin|no-list-price/gi;
const LIST_PRICE = /(?<!\d)8[\s,.']?642[.,]97/g;
const OTHER_VERSION = /(?<!\d)4241(?!\d)/g;
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await prisma.user.updateMany({
    where: { id: { in: [world.marek.id, world.hanna.id, world.olga.id] } },
    data: { name: "SECRET-EMPLOYEE" },
  });
  await changeCompany(world.own.northwind, {
    ...NORTHWIND_ADDRESS,
    email: "SECRET-MAIL@example.com",
    phone: "SECRET-PHONE",
    website: "https://SECRET-SITE.example",
  });
  await changePerson(world.own.anna, { phone: "SECRET-NUMBER" });
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function without(text: string, pattern: RegExp): string[] {
  return text.match(pattern) ?? [];
}

function secretsOfCompany(text: string): string[] {
  return [
    ...secretsIn(text),
    ...without(text, SECRET_WORD),
    ...without(text, REASON),
    ...without(text, LIST_PRICE),
    ...without(text, OTHER_VERSION),
  ];
}

function secretsOfPage(text: string): string[] {
  return [...secretsOfCompany(text), ...without(text, ID)];
}

const SECRET_FIELDS = {
  internalNote: "SECRET-NOTE",
  approvalReasons: ["margin", "no-list-price"],
};

async function seedSecrets(status: string) {
  const author = { createdById: world.marek.id, submittedById: world.hanna.id };
  const quote = await seedForCustomer(world, {
    ...SECRET_FIELDS,
    ...author,
    status,
    sentAt: status === "approved" ? null : SAVED_AT,
  });
  const { orgA: organizationId, goods, inA } = world;
  await withoutTenantScope("test seed", async () => {
    await prisma.quoteItem.updateMany({
      where: { versionId: quote.versionId, position: 0 },
      data: {
        variantId: goods.costly,
        listPrice: "8642.97",
        priceListName: "SECRET-LIST",
      },
    });
    await prisma.quoteVersion.create({
      data: {
        ...SECRET_FIELDS,
        ...author,
        organizationId,
        quoteId: quote.id,
        quoteNumber: "Q/1/2027",
        versionNumber: 4241,
        validUntil: new Date("2027-04-30T00:00:00.000Z"),
        introduction: "SECRET-VERSION",
        net: "8642.97",
        tax: "0",
        gross: "8642.97",
        items: {
          create: [
            {
              organizationId,
              position: 0,
              name: "SECRET-ITEM",
              unitName: "pcs",
              quantityDigits: 1,
              quantity: "1",
              unitPrice: "8642.97",
              discountPercent: "0",
              net: "8642.97",
              taxRateId: inA.standard,
              taxRateName: "SECRET-RATE",
              taxPercent: "0",
            },
          ],
        },
      },
    });
    await prisma.statusChange.create({
      data: {
        organizationId,
        workflow: "quotes.version",
        recordId: quote.versionId,
        transition: "return",
        fromStatus: "pending_approval",
        toStatus: "draft",
        reason: "SECRET-REASON",
        actorUserId: world.hanna.id,
      },
    });
    if (status === "accepted" || status === "rejected") {
      await prisma.quoteAnswer.create({
        data: {
          organizationId,
          quoteId: quote.id,
          versionId: quote.versionId,
          answer: status,
          firstName: "SECRET-FIRST",
          lastName: "SECRET-LAST",
          email: "SECRET-ANSWER@example.com",
          consentText: "SECRET-CONSENT",
          comment: "SECRET-COMMENT",
          answeredAt: SAVED_AT,
          channel: "recorded",
          recordedById: world.marek.id,
        },
      });
    }
  });
  return quote;
}

describe("the search for a secret", () => {
  it.each([
    [{ cost: "7331.4242" }, "7331.42"],
    [{ minimum: "37.91" }, "37.91"],
    [{ internalNote: "SECRET-NOTE" }, "SECRET-NOTE"],
    [{ listPrice: "8642.97" }, "8642.97"],
    ["PLN 8,642.97", "8,642.97"],
    [{ reasons: ["margin"] }, "margin"],
    [{ versionNumber: 4241 }, "4241"],
    [
      { id: "0190a000-0000-7000-8000-00000000ffff" },
      "0190a000-0000-7000-8000-00000000ffff",
    ],
  ])("finds it in %o", (value, found) => {
    expect(secretsOfPage(wholeText(value))).toContain(found);
  });
});

function withoutIds(text: string): string {
  return text.replaceAll(
    /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/g,
    "",
  );
}

describe("the page for the customer", () => {
  it.each(["sent", "accepted", "rejected", "expired", "superseded"])(
    "has no secret of the company in its data, its properties and its HTML: %s",
    async (status) => {
      const { versionId } = await seedSecrets(status);
      const token = await linkFor(world.orgA, versionId);

      const data = await dataBehind(token);
      const page = await pageBehind(token);
      const html = htmlOf(page);

      const isShown = status !== "superseded";
      expect(data).toMatchObject({ status: "open" });
      expect(wholeText(page).includes("Cable")).toBe(isShown);
      expect(html.includes("Cable")).toBe(isShown);
      for (const text of [wholeText(data), wholeText(page), html]) {
        expect(secretsOfPage(text)).toEqual([]);
      }
    },
  );

  it("has no amount, name, number or day of an outdated quote", async () => {
    const { versionId } = await seedSecrets("superseded");
    const token = await linkFor(world.orgA, versionId);

    const page = await pageBehind(token);

    for (const text of [
      wholeText(await dataBehind(token)),
      wholeText(page).replaceAll(token, ""),
      textOf(htmlOf(page)),
    ]) {
      expect(withoutIds(text)).not.toMatch(
        /331|275|225|Q\/1|Northwind|Nowak|Org A|2027|GOODS|PLN/,
      );
    }
  });
});

describe("the commands of sending", () => {
  it("give no secret in an answer, an event or the log", async () => {
    await signInAs(world.marek, world.orgA);
    const quote = await seedSecrets("approved");
    const { versionId } = quote;

    const answers: unknown[] = [
      await send(quote),
      await createLinkCommand({ versionId }),
      await closeLinksCommand({ versionId }),
    ];

    expect(answers).toEqual([
      NEW_ADDRESS,
      NEW_ADDRESS,
      { success: true, data: { closed: 2 } },
    ]);
    expect(received).toHaveLength(6);
    for (const value of [answers, received, audits]) {
      expect(secretsOfCompany(wholeText(value))).toEqual([]);
    }
    expect(withoutIds(wholeText([received, audits]))).not.toMatch(
      /Northwind|Nowak|PL5260001246|anna@|331/,
    );
  });

  it("keep no secret in the copy of the buyer", async () => {
    await signInAs(world.marek, world.orgA);
    const quote = await seedSecrets("approved");

    await send(quote);

    const { buyer } = await storedVersion(quote.versionId);
    expect(buyer).toEqual(NORTHWIND_BUYER);
  });

  it("give no secret in a refusal", async () => {
    await signInAs(world.marek, world.orgA);
    const quote = await seedSecrets("approved");
    const ended = await seedQuote(world.orgA, world.own, "Q/2/2027", {
      version: {
        ...SECRET_FIELDS,
        status: "approved",
        validUntil: "2027-02-28",
      },
      items: [
        savedItem(world, world.goods.costly, { priceListName: "SECRET-LIST" }),
      ],
    });
    await seedLinkTo(world.orgA, quote.versionId);

    const refusals: unknown[] = [
      await send(ended),
      await send(quote, { version: "2027-01-01T00:00:00.000Z" }),
      await createLinkCommand({ versionId: quote.versionId }),
    ];
    await changeQuote(quote.id, { personId: world.own.ewa });
    refusals.push(await send(quote));
    await archiveCompany(world.own.northwind);
    refusals.push(await send(quote));

    expect(refusals[0]).toEqual(VALIDITY_ENDED);
    expect(refusals).toEqual(
      new Array(5).fill(expect.objectContaining({ success: false })),
    );
    expect(secretsOfPage(wholeText(refusals))).toEqual([]);
  });
});
