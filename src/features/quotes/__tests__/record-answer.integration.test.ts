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
import { runWhileUncommitted } from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { lockQuote } from "../services/quote-client";
import {
  ALREADY_ACCEPTED,
  ALREADY_REJECTED,
  ANSWER_NOT_SAVED,
  EXPIRED,
  historyRows,
  OUTDATED,
  PERSONAL,
  record,
  recordRejection,
  savedOn,
  seedNewerDraft,
  seedShared,
  storedAnswers,
} from "./answer-fixture";
import {
  createApprovalWorld,
  expectNothingMoves,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  allowQuoteWrites,
  audits,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  received,
  recordQuoteTraces,
  refuseCommits,
  refuseQuoteWrites,
  SAVED_AT,
  sentEvents,
  signInAs,
  storedQuote,
  UNKNOWN_ID,
} from "./quotes-fixture";
import { changeQuote, NOT_SENT } from "./send-fixture";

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

const SENT_IN_FEBRUARY = { sentAt: new Date("2027-02-25T23:30:00.000Z") };

describe("an acceptance that a salesperson writes down", () => {
  it("has the name, the day it was given and who wrote it down", async () => {
    const quote = await seedShared(world, SENT_IN_FEBRUARY);

    expect(
      await record(quote, { day: "2027-02-27", comment: "By phone" }),
    ).toEqual(savedOn("2027-02-27"));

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
        email: null,
        consentText: null,
        comment: "By phone",
        answeredAt: new Date("2027-02-26T23:00:00.000Z"),
        channel: "recorded",
        shareLinkId: null,
        recordedById: world.marek.id,
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      },
    ]);
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "accepted",
      statusSince: NOW,
    });
  });

  it("is in the history, the log and the events with the salesperson and without the customer", async () => {
    const quote = await seedShared(world);

    await record(quote, { comment: "Too expensive" });

    const history = await historyRows(quote.versionId);
    expect(history).toMatchObject([
      {
        transition: "record-acceptance",
        fromStatus: "sent",
        toStatus: "accepted",
        reason: null,
        source: "user",
        actorUserId: world.marek.id,
      },
    ]);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      organizationId: world.orgA,
      actorUserId: world.marek.id,
      action: "workflow.status_changed",
      entityId: quote.versionId,
    });
    expect(audits[0]?.newData).toEqual({
      status: "accepted",
      transition: "record-acceptance",
    });
    expect(received).toHaveLength(2);
    expect(sentEvents()).toEqual(
      expect.arrayContaining([
        {
          name: "quotes.status-changed",
          payload: {
            workflow: "quotes.version",
            recordId: quote.versionId,
            statusChangeId: history[0]?.id,
            transition: "record-acceptance",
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
        actorUserId: world.marek.id,
      });
    }
    expect(wholeText([received, audits, history])).not.toMatch(PERSONAL);
  });

  it("makes the accepted version the current one of the quote", async () => {
    const quote = await seedShared(world);
    await seedNewerDraft(world, quote.id);

    await record(quote);

    expect(await storedQuote(quote.id)).toMatchObject({
      currentVersionId: quote.versionId,
    });
  });
});

describe("a rejection that a salesperson writes down", () => {
  it("needs no name and is announced without an amount", async () => {
    const quote = await seedShared(world);

    expect(await recordRejection(quote)).toEqual(savedOn("2027-03-01"));

    expect(await storedAnswers(quote.id)).toMatchObject([
      {
        acceptedQuoteId: null,
        answer: "rejected",
        firstName: null,
        lastName: null,
        comment: null,
        answeredAt: new Date("2027-02-28T23:00:00.000Z"),
        channel: "recorded",
        recordedById: world.marek.id,
      },
    ]);
    expect(await historyRows(quote.versionId)).toMatchObject([
      {
        transition: "record-rejection",
        toStatus: "rejected",
        actorUserId: world.marek.id,
      },
    ]);
    expect(received).toHaveLength(2);
    expect(sentEvents()).toContainEqual({
      name: "quotes.rejected",
      payload: {
        quoteId: quote.id,
        number: "Q/1/2027",
        versionId: quote.versionId,
        versionNumber: 7,
      },
    });
  });

  it("keeps the name and the comment when they are known", async () => {
    const quote = await seedShared(world);

    await recordRejection(quote, {
      firstName: "Ewa",
      lastName: "Adamska",
      comment: "Too expensive",
    });

    expect(await storedAnswers(quote.id)).toMatchObject([
      { firstName: "Ewa", lastName: "Adamska", comment: "Too expensive" },
    ]);
    expect(wholeText([received, audits])).not.toMatch(PERSONAL);
  });
});

describe("the day of an answer that is written down", () => {
  it("is from the day of sending until today, both in the timezone of the organization", async () => {
    const first = await seedShared(world, SENT_IN_FEBRUARY);
    for (const day of ["2027-02-25", "2027-03-02", "2026-03-01"]) {
      await expectNothingMoves(() => record(first, { day }), INVALID_INPUT);
      await expectNothingMoves(
        () => recordRejection(first, { day }),
        INVALID_INPUT,
      );
    }

    expect(await record(first, { day: "2027-02-26" })).toEqual(
      savedOn("2027-02-26"),
    );
  });

  it("is today from midnight of the organization", async () => {
    const quote = await seedShared(world);
    at("2027-03-01T22:59:59.999Z");
    await expectNothingMoves(
      () => record(quote, { day: "2027-03-02" }),
      INVALID_INPUT,
    );

    at("2027-03-01T23:00:00.000Z");
    expect(await record(quote, { day: "2027-03-02" })).toEqual(
      savedOn("2027-03-02"),
    );
  });

  it.each(["", "2027-02-30", "1.03.2027", null])("is not %j", async (day) => {
    const quote = await seedShared(world);

    await expectNothingMoves(() => record(quote, { day }), INVALID_INPUT);
  });
});

describe("an answer that cannot be written down", () => {
  it.each([{ firstName: null }, { lastName: " " }, { email: "ewa@b.example" }])(
    "has a wrong input: %j",
    async (fields) => {
      const quote = await seedShared(world);

      await expectNothingMoves(() => record(quote, fields), INVALID_INPUT);
    },
  );

  it("came after the last valid day, also for an earlier day", async () => {
    const quote = await seedShared(world, { validUntil: "2027-03-01" });
    at("2027-03-01T23:00:00.000Z");
    await expectNothingMoves(() => record(quote), EXPIRED);
    await expectNothingMoves(() => recordRejection(quote), EXPIRED);

    at("2027-03-01T22:59:59.999Z");
    expect(await record(quote)).toEqual(savedOn("2027-03-01"));
  });

  it.each([
    ["accepted", ALREADY_ACCEPTED],
    ["rejected", ALREADY_REJECTED],
    ["superseded", OUTDATED],
    ["expired", EXPIRED],
    ["draft", NOT_SENT],
    ["pending_approval", NOT_SENT],
    ["approved", NOT_SENT],
  ])("is for a version that is %s", async (status, refusal) => {
    const quote = await seedShared(world, { status });

    await expectNothingMoves(() => record(quote), refusal);
    await expectNothingMoves(() => recordRejection(quote), refusal);
  });

  it("is for an archived or unknown quote, or the id of a quote", async () => {
    const quote = await seedShared(world);
    for (const versionId of [UNKNOWN_ID, quote.id]) {
      await expectNothingMoves(() => record({ versionId }), NOT_FOUND);
    }
    await changeQuote(quote.id, { archivedAt: SAVED_AT });

    await expectNothingMoves(() => record(quote), NOT_FOUND);
  });

  it("is refused by the database, as a whole", async () => {
    const quote = await seedShared(world);
    try {
      for (const table of ["quote_answers", "status_changes"] as const) {
        await refuseQuoteWrites([table]);
        await expectNothingMoves(() => record(quote), ANSWER_NOT_SAVED);
        await allowQuoteWrites();
      }
      await refuseCommits("quote_answers");
      await expectNothingMoves(() => record(quote), ANSWER_NOT_SAVED);
    } finally {
      await allowQuoteWrites();
    }
    expect(await record(quote)).toEqual(savedOn("2027-03-01"));
  });
});

describe("two clicks at the same moment", () => {
  it("write down one answer", async () => {
    const quote = await seedShared(world);

    const answers = await Promise.all([record(quote), record(quote)]);

    expect(answers).toContainEqual(savedOn("2027-03-01"));
    expect(answers).toContainEqual(ALREADY_ACCEPTED);
    expect(await storedAnswers(quote.id)).toHaveLength(1);
    expect(await historyRows(quote.versionId)).toHaveLength(1);
    expect(received).toHaveLength(2);
  });

  it("wait for a change of the quote that came first", async () => {
    const quote = await seedShared(world);

    const answer = await runWhileUncommitted(
      async (tx) => {
        await lockQuote(tx, { organizationId: world.orgA }, quote.id);
        await tx.quoteVersion.updateMany({
          where: { id: quote.versionId, organizationId: world.orgA },
          data: { status: "superseded" },
        });
      },
      () => record(quote),
    );

    expect(answer).toEqual(OUTDATED);
    expect(await storedAnswers(quote.id)).toEqual([]);
  });
});
