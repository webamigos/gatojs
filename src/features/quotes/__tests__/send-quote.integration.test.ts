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

import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { runWhileUncommitted } from "@/features/contacts/__tests__/people-fixture";
import { lockQuote } from "../services/quote-client";
import { updateDraftCommand } from "../services/commands/update-draft-command";
import {
  change,
  changeQuoteSettings,
  createApprovalWorld,
  expectNothingMoves,
  historyOf,
  setListPrice,
  STATUS_CHANGED,
  storedVersion,
  versionOnPage,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  allowQuoteWrites,
  archiveCompany,
  audits,
  COMPANY_NOT_FOUND,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOT_A_DRAFT,
  NOT_FOUND,
  NOW,
  PERSON_NOT_FOUND,
  PERSON_NOT_LINKED,
  quoteInput,
  received,
  RECORD_CHANGED,
  recordQuoteTraces,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_AT,
  SAVED_VERSION,
  sentEvents,
  signInAs,
  storedItems,
  storedQuotes,
  UNKNOWN_ID,
} from "./quotes-fixture";
import {
  changeCompany,
  changePerson,
  changeQuote,
  linksTo,
  NEW_ADDRESS,
  NORTHWIND_BUYER,
  seedApproved,
  send,
  tokenOf,
  VALIDITY_ENDED,
} from "./send-fixture";

let world: ApprovalWorld;

const at = (moment: string) => vi.setSystemTime(new Date(moment));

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

function setTimezone(timezone: string): Promise<unknown> {
  return prisma.organization.update({
    where: { id: world.orgA },
    data: { timezone },
  });
}

describe("an approved version sent by a salesperson", () => {
  it("is sent with the day, a copy of the buyer and the same amounts", async () => {
    const quote = await seedApproved(world);
    const items = await storedItems(quote.versionId);

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "sent",
      statusSince: NOW,
      sentAt: NOW,
      versionNumber: 1,
      net: "90",
      tax: "20.7",
      gross: "110.7",
    });
    expect((await storedVersion(quote.versionId)).buyer).toEqual({
      kind: "company",
      name: "Northwind",
      identifierValue: "PL5260001246",
      street: "Prosta 1",
      postalCode: "00-001",
      city: "Warszawa",
      country: "PL",
      person: { name: "Anna Nowak", email: "anna@northwind.example" },
    });
    expect(await storedItems(quote.versionId)).toEqual(items);
  });

  it("gets one link, which ends 90 days after the last valid day", async () => {
    const quote = await seedApproved(world);

    await send(quote);

    expect(await linksTo(quote.versionId)).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        target: "quotes.version",
        targetId: quote.versionId,
        expiresAt: new Date("2027-06-18T22:00:00.000Z"),
        createdById: world.marek.id,
        revokedAt: null,
      }),
    ]);
  });

  it("has one row of history, three events and two entries of the log", async () => {
    const quote = await seedApproved(world);

    await send(quote);

    const [link] = await linksTo(quote.versionId);
    expect(await historyOf(quote.versionId)).toEqual([
      {
        workflow: "quotes.version",
        transition: "send",
        fromStatus: "approved",
        toStatus: "sent",
        reason: null,
        actorUserId: world.marek.id,
      },
    ]);
    expect(
      sentEvents().toSorted((a, b) => a.name.localeCompare(b.name)),
    ).toEqual([
      {
        name: "quotes.sent",
        payload: {
          quoteId: quote.id,
          number: "Q/1/2027",
          versionId: quote.versionId,
          versionNumber: 1,
        },
      },
      {
        name: "quotes.status-changed",
        payload: {
          workflow: "quotes.version",
          recordId: quote.versionId,
          statusChangeId: expect.any(String),
          transition: "send",
          from: "approved",
          to: "sent",
          quoteId: quote.id,
          number: "Q/1/2027",
          versionNumber: 1,
        },
      },
      {
        name: "share-links.created",
        payload: {
          shareLinkId: link?.id,
          target: "quotes.version",
          targetId: quote.versionId,
        },
      },
    ]);
    expect(audits.toSorted((a, b) => b.action.localeCompare(a.action))).toEqual(
      [
        expect.objectContaining({
          organizationId: world.orgA,
          actorUserId: world.marek.id,
          action: "workflow.status_changed",
          entityType: "quotes.version",
          entityId: quote.versionId,
          oldData: { status: "approved" },
          newData: { status: "sent", transition: "send" },
        }),
        expect.objectContaining({
          action: "share-links.created",
          entityId: link?.id,
        }),
      ],
    );
  });

  it("gives the address only in the answer: not in the database, the events or the log", async () => {
    const lines: unknown[] = [];
    for (const level of ["debug", "info", "warn", "error"] as const) {
      vi.spyOn(logger, level).mockImplementation((...line: unknown[]) => {
        lines.push(line);
      });
    }
    const quote = await seedApproved(world);

    const token = tokenOf(await send(quote));

    const written = JSON.stringify([
      await storedQuotes(),
      await historyOf(quote.versionId),
      received,
      audits,
      lines,
    ]);
    expect(written).toContain(quote.versionId);
    expect(written).not.toContain(token);
    expect(written).not.toContain(token.slice(22));
    vi.restoreAllMocks();
  });

  it("leaves another approved version as it was", async () => {
    const quote = await seedApproved(world);
    const other = await seedApproved(world, {}, "Q/2/2027");
    const before = await storedVersion(other.versionId);

    await send(quote);

    expect(await storedVersion(other.versionId)).toEqual(before);
    expect(await linksTo(other.versionId)).toEqual([]);
  });

  it("can have been approved by a head of sales because of its discount", async () => {
    const quote = await seedApproved(world, { approvalReasons: ["discount"] });

    expect(await send(quote)).toEqual(NEW_ADDRESS);
  });
});

describe("the copy of the buyer", () => {
  it("has only the company for a quote without a person", async () => {
    const quote = await seedApproved(world);
    await changeQuote(quote.id, { personId: null });

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect((await storedVersion(quote.versionId)).buyer).toEqual({
      ...NORTHWIND_BUYER,
      person: null,
    });
  });

  it("has empty fields for a company and a person about whom little is known", async () => {
    const quote = await seedApproved(world);
    await changeQuote(quote.id, {
      companyId: world.own.contoso,
      personId: world.own.ewa,
    });

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect((await storedVersion(quote.versionId)).buyer).toEqual({
      kind: "company",
      name: "Contoso",
      identifierValue: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      person: { name: "Ewa Adamska", email: null },
    });
  });

  it("is not made from an archived company", async () => {
    const quote = await seedApproved(world);
    await archiveCompany(world.own.northwind);

    await expectNothingMoves(() => send(quote), COMPANY_NOT_FOUND);
  });

  it("is not made from an archived person or a person of another company", async () => {
    const quote = await seedApproved(world);
    await changeQuote(quote.id, { personId: world.own.ewa });
    await expectNothingMoves(() => send(quote), PERSON_NOT_LINKED);

    await changeQuote(quote.id, { personId: world.own.anna });
    await changePerson(world.own.anna, { archivedAt: SAVED_AT });
    await expectNothingMoves(() => send(quote), PERSON_NOT_FOUND);
  });
});

describe("a version that cannot be sent", () => {
  it.each([
    "draft",
    "pending_approval",
    "sent",
    "accepted",
    "rejected",
    "expired",
    "superseded",
  ])("is one that is %s", async (status) => {
    const quote = await seedApproved(world, { status });

    await expectNothingMoves(() => send(quote), STATUS_CHANGED);
  });

  it.each(["2027-03-01T08:59:59.999Z", "2027-03-01T09:00:00.001Z"])(
    "is one that the person saw as it was at %s",
    async (version) => {
      const quote = await seedApproved(world);

      await expectNothingMoves(() => send(quote, { version }), RECORD_CHANGED);
    },
  );

  it("is one of an archived quote, an unknown one, and the id of a quote", async () => {
    const quote = await seedApproved(world);
    await changeQuote(quote.id, { archivedAt: SAVED_AT });
    await expectNothingMoves(() => send(quote), NOT_FOUND);

    await changeQuote(quote.id, { archivedAt: null });
    for (const versionId of [UNKNOWN_ID, quote.id]) {
      await expectNothingMoves(() => send(quote, { versionId }), NOT_FOUND);
    }
  });

  it.each([
    { version: undefined },
    { version: "yesterday" },
    { versionId: "1" },
    { versionId: undefined },
    { gross: "1" },
    { validUntil: "2028-01-01" },
    { expiresAt: "2099-01-01T00:00:00.000Z" },
  ])("is one with the input %j", async (fields) => {
    const quote = await seedApproved(world);

    await expectNothingMoves(() => send(quote, fields), INVALID_INPUT);
  });
});

describe("the last valid day", () => {
  it("is still a day to send, until midnight in the timezone of the organization", async () => {
    const quote = await seedApproved(world, { validUntil: "2027-03-01" });
    const other = await seedApproved(
      world,
      { validUntil: "2027-03-01" },
      "Q/2/2027",
    );

    at("2027-03-01T22:59:59.999Z");
    expect(await send(quote)).toEqual(NEW_ADDRESS);

    forgetQuoteTraces();
    at("2027-03-01T23:00:00.000Z");
    await expectNothingMoves(() => send(other), VALIDITY_ENDED);
  });

  it("was yesterday in Warsaw, although it is still today in UTC", async () => {
    const quote = await seedApproved(world, { validUntil: "2027-02-28" });
    at("2027-02-28T23:30:00.000Z");

    await expectNothingMoves(() => send(quote), VALIDITY_ENDED);
  });

  it("is still today in New York, although it was yesterday in UTC", async () => {
    await setTimezone("America/New_York");
    const quote = await seedApproved(world, { validUntil: "2027-03-01" });
    at("2027-03-02T04:59:59.999Z");

    expect(await send(quote)).toEqual(NEW_ADDRESS);
    expect(await linksTo(quote.versionId)).toMatchObject([
      { expiresAt: new Date("2027-05-31T04:00:00.000Z") },
    ]);
  });
});

describe("the end of the link", () => {
  it.each([
    ["the last valid day", 0, "2027-03-20", "2027-03-20T23:00:00.000Z"],
    ["one day later", 1, "2027-03-20", "2027-03-21T23:00:00.000Z"],
    ["the day of summer time", 8, "2027-03-20", "2027-03-28T22:00:00.000Z"],
    ["the day of winter time", 225, "2027-03-20", "2027-10-31T23:00:00.000Z"],
    ["a leap day", 31, "2028-01-29", "2028-02-29T23:00:00.000Z"],
  ])(
    "is the end of %s, for the setting %i",
    async (_name, linkDaysAfterEnd, validUntil, end) => {
      await changeQuoteSettings(world.orgA, { linkDaysAfterEnd });
      const quote = await seedApproved(world, { validUntil });

      expect(await send(quote)).toEqual(NEW_ADDRESS);

      expect(await linksTo(quote.versionId)).toMatchObject([
        { expiresAt: new Date(end) },
      ]);
    },
  );

  it.each([
    [
      "2027-03-01T10:00:00.000Z",
      "2032-03-01",
      "2037-02-27T00:00:00.000Z",
      "2037-03-01T10:00:00.000Z",
    ],
    [
      "2028-02-29T10:00:00.000Z",
      "2033-02-28",
      "2038-02-26T00:00:00.000Z",
      "2038-03-01T10:00:00.000Z",
    ],
  ])(
    "is at most ten years after %s",
    async (now, validUntil, earliest, latest) => {
      at(now);
      await changeQuoteSettings(world.orgA, { linkDaysAfterEnd: 3650 });
      const quote = await seedApproved(world, { validUntil });

      expect(await send(quote)).toEqual(NEW_ADDRESS);

      const [link] = await linksTo(quote.versionId);
      expect(link?.expiresAt.getTime()).toBeLessThanOrEqual(Date.parse(latest));
      expect(link?.expiresAt.getTime()).toBeGreaterThanOrEqual(
        Date.parse(earliest),
      );
    },
  );

  it("is 90 days after the last valid day before anyone saved the settings", async () => {
    await withoutTenantScope("test seed", () =>
      prisma.quoteSettings.deleteMany({
        where: { organizationId: world.orgA },
      }),
    );
    const quote = await seedApproved(world);

    await send(quote);

    expect(await linksTo(quote.versionId)).toMatchObject([
      { expiresAt: new Date("2027-06-18T22:00:00.000Z") },
    ]);
  });
});

describe("what changed after the approval", () => {
  it("does not count the amounts again and does not stop the sending", async () => {
    const quote = await seedApproved(world);
    await setListPrice(world.goods.x, "110");
    await changeQuoteSettings(world.orgA, { maxDiscountPercent: "0" });
    await withoutTenantScope("test seed", async () => {
      await prisma.taxRate.updateMany({
        where: { id: world.inA.standard },
        data: { name: "New rate", percent: "8" },
      });
      await prisma.variantCost.updateMany({
        where: { variantId: world.goods.x },
        data: { cost: "99" },
      });
      await prisma.productVariant.updateMany({
        where: { id: world.goods.x },
        data: { archivedAt: SAVED_AT },
      });
    });

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "sent",
      net: "90",
      tax: "20.7",
      gross: "110.7",
      approvalReasons: [],
    });
    expect(await storedItems(quote.versionId)).toMatchObject([
      {
        unitPrice: "100",
        listPrice: "100",
        net: "90",
        taxRateName: "Standard",
        taxPercent: "23",
      },
    ]);
  });
});

describe("a sent version", () => {
  it("can no longer be changed: not its fields, its items or its status", async () => {
    const quote = await seedApproved(world);
    await send(quote);
    forgetQuoteTraces();
    const version = await versionOnPage(quote.versionId);
    const draft = {
      ...quoteInput(world.own, { validUntil: "2027-03-20" }),
      versionId: quote.versionId,
      version,
    };

    for (const fields of [
      {},
      { introduction: "Changed" },
      { internalNote: "Changed" },
      { validUntil: "2027-12-31" },
      { companyId: world.own.contoso },
      { items: [] },
      {
        items: [
          { variantId: world.goods.y, quantity: "1", discountPercent: "0" },
        ],
      },
    ]) {
      const before = await storedQuotes();
      const answer = await updateDraftCommand({ ...draft, ...fields });
      expect(answer.success).toBe(false);
      expect(await storedQuotes()).toEqual(before);
    }
    await expectNothingMoves(() => updateDraftCommand(draft), NOT_A_DRAFT);
    await expectNothingMoves(() => change(quote, "reopen"), STATUS_CHANGED);
  });

  it("is not sent again by a second click, from the old page or the new one", async () => {
    const quote = await seedApproved(world);
    await send(quote);
    forgetQuoteTraces();
    at("2027-03-01T10:00:01.000Z");

    await expectNothingMoves(() => send(quote), STATUS_CHANGED);
    const before = await storedQuotes();
    expect(await send(quote, { version: SAVED_VERSION })).toMatchObject({
      success: false,
    });
    expect(await storedQuotes()).toEqual(before);
    expect(await linksTo(quote.versionId)).toHaveLength(1);
  });
});

describe("requests at the same moment", () => {
  it("send a version once and make one link", async () => {
    const quote = await seedApproved(world);

    const answers = await Promise.all([send(quote), send(quote), send(quote)]);

    expect(answers.filter(({ success }) => success)).toHaveLength(1);
    for (const { code } of answers.filter(({ success }) => !success)) {
      expect(["workflows.status-changed", "core.record-changed"]).toContain(
        code,
      );
    }
    expect(await linksTo(quote.versionId)).toHaveLength(1);
    expect(await historyOf(quote.versionId)).toHaveLength(1);
    expect(received).toHaveLength(3);
    expect(audits).toHaveLength(2);
  });

  it("send a version or open it again, never both", async () => {
    const quote = await seedApproved(world);

    const [sent, reopened] = await Promise.all([
      send(quote),
      change(quote, "reopen"),
    ]);

    expect([sent.success, reopened.success].toSorted()).toEqual([false, true]);
    expect(await linksTo(quote.versionId)).toHaveLength(sent.success ? 1 : 0);
    expect(await storedVersion(quote.versionId)).toMatchObject(
      sent.success
        ? { status: "sent" }
        : { status: "draft", sentAt: null, buyer: null },
    );
    expect(await historyOf(quote.versionId)).toHaveLength(1);
  });

  it("wait for a change of the quote that another request did not finish", async () => {
    const quote = await seedApproved(world);

    const answer = await runWhileUncommitted(
      async (tx) => {
        await lockQuote(tx, { organizationId: world.orgA }, quote.id);
        await tx.quote.updateMany({
          where: { id: quote.id, organizationId: world.orgA },
          data: { personId: null },
        });
      },
      () => send(quote),
    );

    expect(answer).toEqual(NEW_ADDRESS);
    expect((await storedVersion(quote.versionId)).buyer).toEqual({
      ...NORTHWIND_BUYER,
      person: null,
    });
  });
});

describe("a part of the sending that the database refuses", () => {
  it.each(["share_links", "status_changes", "quote_versions"] as const)(
    "leaves the version approved and without a buyer: %s",
    async (table) => {
      const quote = await seedApproved(world);
      await refuseQuoteWrites([table]);
      try {
        await expectNothingMoves(() => send(quote), SAVE_FAILED);
      } finally {
        await allowQuoteWrites();
      }

      expect(await storedVersion(quote.versionId)).toMatchObject({
        status: "approved",
        buyer: null,
        sentAt: null,
      });
      expect(await linksTo(quote.versionId)).toEqual([]);

      expect(await send(quote)).toEqual(NEW_ADDRESS);
    },
  );

  it("leaves a company that changed in the meantime out of the version", async () => {
    const quote = await seedApproved(world);
    await refuseQuoteWrites(["share_links"]);
    try {
      expect(await send(quote)).toEqual(SAVE_FAILED);
    } finally {
      await allowQuoteWrites();
    }
    await changeCompany(world.own.northwind, { name: "Northwind Group" });

    expect(await send(quote)).toEqual(NEW_ADDRESS);

    expect((await storedVersion(quote.versionId)).buyer).toMatchObject({
      name: "Northwind Group",
    });
  });
});
