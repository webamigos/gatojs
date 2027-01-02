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
import {
  accept,
  ALREADY_ACCEPTED,
  ALREADY_REJECTED,
  ENGLISH_CONSENT,
  historyRows,
  PERSONAL,
  POLISH_CONSENT,
  record,
  reject,
  savedOn,
  seedNewerDraft,
  seedShared,
  storedAnswers,
} from "./answer-fixture";
import {
  changeQuoteSettings,
  createApprovalWorld,
  expectNothingMoves,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import { linkFor } from "./customer-fixture";
import {
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  SAVED_AT,
  sentEvents,
  signInAs,
  signOut,
  storedQuote,
} from "./quotes-fixture";
import { changeQuote } from "./send-fixture";

let world: ApprovalWorld;

const at = (moment: string) => vi.setSystemTime(new Date(moment));

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a quote accepted through the link", () => {
  it("has one answer with the data of the person, the text and the link", async () => {
    const quote = await seedShared(world);

    expect(
      await accept(quote, {
        firstName: " Ewa ",
        lastName: "Adamska ",
        email: " ewa@northwind.example",
      }),
    ).toEqual(savedOn("2027-03-01"));

    expect(await storedAnswers(quote.id)).toEqual([
      {
        id: expect.any(String),
        organizationId: world.orgA,
        quoteId: quote.id,
        versionId: quote.versionId,
        acceptedQuoteId: quote.id,
        answer: "accepted",
        firstName: "Ewa",
        lastName: "Adamska",
        email: "ewa@northwind.example",
        consentText: ENGLISH_CONSENT,
        comment: null,
        answeredAt: NOW,
        channel: "link",
        shareLinkId: quote.linkId,
        recordedById: null,
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "accepted",
      statusSince: NOW,
    });
  });

  it("has one row of history and one entry of the log, from outside and without a person", async () => {
    const quote = await seedShared(world);

    await accept(quote);

    expect(await historyRows(quote.versionId)).toMatchObject([
      {
        organizationId: world.orgA,
        workflow: "quotes.version",
        transition: "accept",
        fromStatus: "sent",
        toStatus: "accepted",
        reason: null,
        source: "external",
        actorUserId: null,
      },
    ]);
    expect(audits).toMatchObject([
      {
        organizationId: world.orgA,
        actorUserId: null,
        channel: "WEB",
        action: "workflow.status_changed",
        entityType: "quotes.version",
        entityId: quote.versionId,
      },
    ]);
    expect(audits[0]?.oldData).toEqual({ status: "sent" });
    expect(audits[0]?.newData).toEqual({
      status: "accepted",
      transition: "accept",
      source: "external",
    });
  });

  it("is announced once with the amounts and without the person", async () => {
    const quote = await seedShared(world);

    await accept(quote);

    const [change] = await historyRows(quote.versionId);
    expect(received).toHaveLength(2);
    expect(sentEvents()).toEqual(
      expect.arrayContaining([
        {
          name: "quotes.status-changed",
          payload: {
            workflow: "quotes.version",
            recordId: quote.versionId,
            statusChangeId: change?.id,
            transition: "accept",
            from: "sent",
            to: "accepted",
            quoteId: quote.id,
            number: "Q/1/2027",
            versionNumber: 7,
          },
        },
        {
          name: "quotes.accepted",
          payload: {
            quoteId: quote.id,
            number: "Q/1/2027",
            versionId: quote.versionId,
            versionNumber: 7,
            net: "275",
            gross: "331",
            currency: "PLN",
          },
        },
      ]),
    );
    for (const event of received) {
      expect(event).toMatchObject({
        organizationId: world.orgA,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
      });
    }
  });

  it("keeps the text that the customer saw, in the language of the page", async () => {
    const polish = await seedShared(world);
    await accept(polish, { locale: "pl" });
    await changeQuoteSettings(world.orgA, {
      consentText: { en: "Own terms.\nSecond line." },
    });

    expect(await storedAnswers(polish.id)).toMatchObject([
      { consentText: POLISH_CONSENT },
    ]);
  });

  it("keeps the own text of the settings", async () => {
    await changeQuoteSettings(world.orgA, {
      consentText: { en: "Own terms.\nSecond line.", pl: "Własne warunki." },
    });
    const quote = await seedShared(world);

    await accept(quote);

    expect(await storedAnswers(quote.id)).toMatchObject([
      { consentText: "Own terms.\nSecond line." },
    ]);
  });

  it.each(["olga", "celina", "support"] as const)(
    "stays without a person when %s is signed in in the same browser",
    async (name) => {
      const quote = await seedShared(world);
      await signInAs(world[name], name === "celina" ? world.orgB : world.orgA);

      expect(await accept(quote)).toEqual(savedOn("2027-03-01"));

      expect(await storedAnswers(quote.id)).toMatchObject([
        { organizationId: world.orgA, recordedById: null },
      ]);
      expect(await historyRows(quote.versionId)).toMatchObject([
        { source: "external", actorUserId: null, serviceMode: false },
      ]);
      for (const trace of [...received, ...audits]) {
        expect(trace).toMatchObject({
          organizationId: world.orgA,
          actorUserId: null,
        });
      }
    },
  );

  it("is version 1 also when version 2 is a draft, which stays as it was", async () => {
    const quote = await seedShared(world);
    const draft = await seedNewerDraft(world, quote.id);
    const before = await storedVersion(draft);

    expect(await accept(quote)).toEqual(savedOn("2027-03-01"));

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "accepted",
    });
    expect(await storedVersion(draft)).toEqual(before);
  });

  it("makes the accepted version the current one of the quote", async () => {
    const quote = await seedShared(world);
    await seedNewerDraft(world, quote.id);

    await accept(quote);

    expect(await storedQuote(quote.id)).toMatchObject({
      currentVersionId: quote.versionId,
    });
  });
});

describe("a quote rejected through the link", () => {
  it("has one answer with only the comment", async () => {
    const quote = await seedShared(world);

    expect(await reject(quote, { comment: " Too expensive " })).toEqual(
      savedOn("2027-03-01"),
    );

    expect(await storedAnswers(quote.id)).toEqual([
      {
        id: expect.any(String),
        organizationId: world.orgA,
        quoteId: quote.id,
        versionId: quote.versionId,
        acceptedQuoteId: null,
        answer: "rejected",
        firstName: null,
        lastName: null,
        email: null,
        consentText: null,
        comment: "Too expensive",
        answeredAt: NOW,
        channel: "link",
        shareLinkId: quote.linkId,
        recordedById: null,
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "rejected",
      statusSince: NOW,
    });
  });

  it("needs no comment", async () => {
    const quote = await seedShared(world);

    expect(await reject(quote, { comment: "" })).toEqual(savedOn("2027-03-01"));

    expect(await storedAnswers(quote.id)).toMatchObject([{ comment: null }]);
  });

  it("is announced once, without an amount and without the comment", async () => {
    const quote = await seedShared(world);

    await reject(quote);

    expect(received).toHaveLength(2);
    expect(sentEvents()).toEqual(
      expect.arrayContaining([
        {
          name: "quotes.status-changed",
          payload: expect.objectContaining({
            transition: "reject",
            from: "sent",
            to: "rejected",
            number: "Q/1/2027",
          }),
        },
        {
          name: "quotes.rejected",
          payload: {
            quoteId: quote.id,
            number: "Q/1/2027",
            versionId: quote.versionId,
            versionNumber: 7,
          },
        },
      ]),
    );
    expect(await historyRows(quote.versionId)).toMatchObject([
      {
        transition: "reject",
        toStatus: "rejected",
        reason: null,
        source: "external",
        actorUserId: null,
      },
    ]);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.newData).toEqual({
      status: "rejected",
      transition: "reject",
      source: "external",
    });
  });
});

describe("what the customer typed", () => {
  it.each([
    ["an acceptance", accept],
    ["a rejection", reject],
  ])("is in no event, entry or history of %s", async (_name, answer) => {
    const quote = await seedShared(world);

    await answer(quote);

    const traces = [received, audits, await historyRows(quote.versionId)];
    expect(received).toHaveLength(2);
    expect(wholeText(traces)).not.toMatch(PERSONAL);
  });
});

describe("the day of an answer", () => {
  it("is that of the organization", async () => {
    at("2027-03-04T23:30:00.000Z");

    expect(await accept(await seedShared(world))).toEqual(
      savedOn("2027-03-05"),
    );
  });

  it("is in UTC for an organization without a timezone", async () => {
    await prisma.organization.update({
      where: { id: world.orgA },
      data: { timezone: null },
    });
    at("2027-03-04T23:30:00.000Z");

    expect(await reject(await seedShared(world))).toEqual(
      savedOn("2027-03-04"),
    );
  });
});

describe("the same answer given again", () => {
  it.each([
    ["an acceptance", accept, { firstName: "Anna", email: "a@b.example" }],
    ["a rejection", reject, { comment: "Another reason" }],
  ])(
    "is for %s a success with the first day, and writes nothing",
    async (_name, answer, other) => {
      const quote = await seedShared(world);
      await answer(quote);
      forgetQuoteTraces();

      for (const moment of [
        "2027-03-01T10:00:01.000Z",
        "2027-03-10T10:00:00.000Z",
        "2027-05-10T10:00:00.000Z",
      ]) {
        at(moment);
        await expectNothingMoves(
          () => answer(quote, other),
          savedOn("2027-03-01"),
        );
      }
    },
  );

  it("is a success through another link to the same version", async () => {
    const quote = await seedShared(world);
    const other = { token: await linkFor(world.orgA, quote.versionId) };
    await accept(quote);
    forgetQuoteTraces();

    await expectNothingMoves(() => accept(other), savedOn("2027-03-01"));
  });

  it("is a success when the quote was archived since", async () => {
    const quote = await seedShared(world);
    await accept(quote);
    await changeQuote(quote.id, { archivedAt: SAVED_AT });
    forgetQuoteTraces();
    at("2027-03-10T10:00:00.000Z");

    await expectNothingMoves(() => accept(quote), savedOn("2027-03-01"));
  });

  it("is a success with the written day after a salesperson wrote it down", async () => {
    const quote = await seedShared(world, {
      sentAt: new Date("2027-02-20T09:00:00.000Z"),
    });
    await signInAs(world.marek, world.orgA);
    await record(quote, { day: "2027-02-26" });
    signOut();
    forgetQuoteTraces();

    await expectNothingMoves(() => accept(quote), savedOn("2027-02-26"));
  });
});

describe("another answer after the first one", () => {
  it("does not change an acceptance", async () => {
    const quote = await seedShared(world);
    await accept(quote);
    forgetQuoteTraces();

    await expectNothingMoves(() => reject(quote), ALREADY_ACCEPTED);
    at("2027-05-10T10:00:00.000Z");
    await expectNothingMoves(() => reject(quote), ALREADY_ACCEPTED);
  });

  it("does not change a rejection", async () => {
    const quote = await seedShared(world);
    await reject(quote);
    forgetQuoteTraces();

    await expectNothingMoves(() => accept(quote), ALREADY_REJECTED);
    at("2027-05-10T10:00:00.000Z");
    await expectNothingMoves(() => accept(quote), ALREADY_REJECTED);
  });
});
