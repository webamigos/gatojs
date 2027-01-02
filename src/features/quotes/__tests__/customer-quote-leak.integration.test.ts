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
import { prisma } from "@/shared/lib/prisma";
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
  textOf,
} from "./customer-fixture";
import {
  hideSecrets,
  SECRET_FIELDS,
  secretsOfCompany,
  secretsOfPage,
  seedSecrets,
  withoutStyles,
} from "./leak-fixture";
import {
  archiveCompany,
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  seedQuote,
  signInAs,
} from "./quotes-fixture";
import {
  changeQuote,
  NEW_ADDRESS,
  NORTHWIND_BUYER,
  seedLinkTo,
  send,
  VALIDITY_ENDED,
} from "./send-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await hideSecrets(world);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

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
      const { versionId } = await seedSecrets(world, status);
      const token = await linkFor(world.orgA, versionId);

      const data = await dataBehind(token);
      const page = await pageBehind(token);
      const html = withoutStyles(htmlOf(page));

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
    const { versionId } = await seedSecrets(world, "superseded");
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
    const quote = await seedSecrets(world, "approved");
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
    const quote = await seedSecrets(world, "approved");

    await send(quote);

    const { buyer } = await storedVersion(quote.versionId);
    expect(buyer).toEqual(NORTHWIND_BUYER);
  });

  it("give no secret in a refusal", async () => {
    await signInAs(world.marek, world.orgA);
    const quote = await seedSecrets(world, "approved");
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
