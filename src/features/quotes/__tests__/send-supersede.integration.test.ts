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

import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  accept,
  ALREADY_ACCEPTED,
  dropSlowAnswers,
  OUTDATED,
  record,
  recordRejection,
  reject,
  savedOn,
  slowDownAnswers,
  storedAnswers,
  whileAnswering,
} from "./answer-fixture";
import {
  change,
  createApprovalWorld,
  expectNothingMoves,
  historyOf,
  STATUS_CHANGED,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import { dataBehind, linkFor } from "./customer-fixture";
import {
  allowQuoteWrites,
  archiveCompany,
  audits,
  COMPANY_NOT_FOUND,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  refuseQuoteWrites,
  SAVE_FAILED,
  SAVED_VERSION,
  sentEvents,
  signInAs,
  storedQuote,
} from "./quotes-fixture";
import {
  linksTo,
  NEW_ADDRESS,
  seedApproved,
  seedSent,
  send,
  tokenOf,
  VALIDITY_ENDED,
} from "./send-fixture";
import { seedNext } from "./versions-fixture";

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

async function seedTwo(first = "sent", second: object = {}) {
  const sent = await seedSent(world, { status: first });
  return {
    first: { ...sent, token: await linkFor(world.orgA, sent.versionId) },
    second: await seedNext(world, sent, 2, "approved", second),
  };
}

async function statusOf({ versionId }: { versionId: string }) {
  return (await storedVersion(versionId)).status;
}

describe("sending a newer version", () => {
  it.each(["sent", "rejected", "expired"])(
    "makes one that is %s outdated, with a row of history, an event and an entry of the log for both",
    async (status) => {
      const { first, second } = await seedTwo(status);

      expect(await send(second)).toEqual(NEW_ADDRESS);

      expect(await storedVersion(first.versionId)).toMatchObject({
        status: "superseded",
        statusSince: NOW,
        gross: "110.7",
      });
      expect(await statusOf(second)).toBe("sent");
      expect(await historyOf(first.versionId)).toEqual([
        {
          workflow: "quotes.version",
          transition: "supersede",
          fromStatus: status,
          toStatus: "superseded",
          reason: null,
          actorUserId: world.marek.id,
        },
      ]);
      const changes = sentEvents()
        .filter(({ name }) => name === "quotes.status-changed")
        .map(({ payload }) => payload);
      expect(changes).toHaveLength(2);
      expect(changes).toEqual(
        expect.arrayContaining([
          {
            workflow: "quotes.version",
            recordId: first.versionId,
            statusChangeId: expect.any(String),
            transition: "supersede",
            from: status,
            to: "superseded",
            quoteId: first.id,
            number: "Q/1/2027",
            versionNumber: 1,
          },
          {
            workflow: "quotes.version",
            recordId: second.versionId,
            statusChangeId: expect.any(String),
            transition: "send",
            from: "approved",
            to: "sent",
            quoteId: first.id,
            number: "Q/1/2027",
            versionNumber: 2,
          },
        ]),
      );
      expect(received).toHaveLength(4);
      expect(sentEvents()).toContainEqual({
        name: "quotes.sent",
        payload: {
          quoteId: first.id,
          number: "Q/1/2027",
          versionId: second.versionId,
          versionNumber: 2,
        },
      });
      expect(audits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: "workflow.status_changed",
            entityId: first.versionId,
            oldData: { status },
            newData: { status: "superseded", transition: "supersede" },
          }),
          expect.objectContaining({
            action: "workflow.status_changed",
            entityId: second.versionId,
            newData: { status: "sent", transition: "send" },
          }),
        ]),
      );
      expect(audits).toHaveLength(3);
    },
  );

  it("changes every older version in these statuses, and no other one", async () => {
    const quote = await seedSent(world, { status: "superseded" });
    const rejected = await seedNext(world, quote, 2, "rejected");
    const expired = await seedNext(world, quote, 3, "expired");
    const sent = await seedNext(world, quote, 4, "sent");
    const draft = await seedNext(world, quote, 5, "draft");
    const pending = await seedNext(world, quote, 6, "pending_approval");
    const newest = await seedNext(world, quote, 7, "approved");
    const ofOther = await seedSent(world, {}, "Q/2/2027");
    const untouched = [quote, draft, pending, ofOther];
    const before = await Promise.all(
      untouched.map(({ versionId }) => storedVersion(versionId)),
    );

    expect(await send(newest)).toEqual(NEW_ADDRESS);

    for (const old of [rejected, expired, sent]) {
      expect(await statusOf(old)).toBe("superseded");
      expect(await historyOf(old.versionId)).toHaveLength(1);
    }
    expect(
      await Promise.all(
        untouched.map(({ versionId }) => storedVersion(versionId)),
      ),
    ).toEqual(before);
    expect(await historyOf(quote.versionId)).toEqual([]);
  });

  it("leaves only the word outdated behind the old link, and the new one is open", async () => {
    const { first, second } = await seedTwo();

    const token = tokenOf(await send(second));

    expect(await dataBehind(first.token)).toEqual({
      status: "open",
      value: { state: "outdated" },
    });
    expect(await dataBehind(token)).toMatchObject({
      status: "open",
      value: { state: "open", versionNumber: 2 },
    });
    expect(await accept({ token })).toEqual(savedOn("2027-03-01"));
  });

  it("closes the old version for every answer", async () => {
    const { first, second } = await seedTwo();
    await send(second);
    forgetQuoteTraces();

    for (const answer of [
      () => accept(first),
      () => reject(first),
      () => record(first),
      () => recordRejection(first),
    ]) {
      await expectNothingMoves(answer, OUTDATED);
    }
  });
});

describe("a newer version that was not sent", () => {
  it.each(["share_links", "status_changes", "quote_versions"] as const)(
    "leaves the older one sent when the database refuses %s",
    async (table) => {
      const { first, second } = await seedTwo();
      await refuseQuoteWrites([table]);
      try {
        await expectNothingMoves(() => send(second), SAVE_FAILED);
      } finally {
        await allowQuoteWrites();
      }

      expect(await statusOf(first)).toBe("sent");
      expect(await accept(first)).toEqual(savedOn("2027-03-01"));
    },
  );

  it("leaves the older one sent after its day, or for an archived company", async () => {
    const { second } = await seedTwo("sent", { validUntil: "2027-02-28" });
    await expectNothingMoves(() => send(second), VALIDITY_ENDED);

    await withoutTenantScope("test seed", () =>
      prisma.quoteVersion.updateMany({
        where: { id: second.versionId },
        data: { validUntil: new Date("2027-03-20T00:00:00.000Z") },
      }),
    );
    await archiveCompany(world.own.northwind);
    await expectNothingMoves(() => send(second), COMPANY_NOT_FOUND);
  });
});

describe("the older version accepted while the newer one is ready", () => {
  it("is the current one, and the newer one cannot be sent", async () => {
    const { first, second } = await seedTwo();

    expect(await accept(first)).toEqual(savedOn("2027-03-01"));

    expect(await statusOf(first)).toBe("accepted");
    expect(await storedQuote(first.id)).toMatchObject({
      currentVersionId: first.versionId,
    });
    forgetQuoteTraces();
    await expectNothingMoves(() => send(second), ALREADY_ACCEPTED);
    expect(await linksTo(second.versionId)).toEqual([]);
  });

  it("at the same moment as the sending: exactly one wins", async () => {
    const { first, second } = await seedTwo();

    const [answer, sent] = await Promise.all([accept(first), send(second)]);

    const outcome = {
      answer,
      sent,
      first: await statusOf(first),
      second: await statusOf(second),
      answers: (await storedAnswers(first.id)).length,
      links: (await linksTo(second.versionId)).length,
    };
    expect([
      {
        answer: savedOn("2027-03-01"),
        sent: ALREADY_ACCEPTED,
        first: "accepted",
        second: "approved",
        answers: 1,
        links: 0,
      },
      {
        answer: OUTDATED,
        sent: NEW_ADDRESS,
        first: "superseded",
        second: "sent",
        answers: 0,
        links: 1,
      },
    ]).toContainEqual(outcome);
  });

  it("first: the sending waits for the answer and is refused", async () => {
    const { first, second } = await seedTwo();
    await slowDownAnswers();
    try {
      expect(
        await whileAnswering(
          () => accept(first),
          () => send(second),
        ),
      ).toEqual([savedOn("2027-03-01"), ALREADY_ACCEPTED]);
    } finally {
      await dropSlowAnswers();
    }

    expect(await statusOf(first)).toBe("accepted");
    expect(await statusOf(second)).toBe("approved");
  });
});

describe("a version whose status moved in the meantime", () => {
  it("is not sent from the old page, and the answer names the status", async () => {
    const quote = await seedApproved(world);
    await change(quote, "reopen");
    forgetQuoteTraces();

    await expectNothingMoves(
      () => send(quote, { version: SAVED_VERSION }),
      STATUS_CHANGED,
    );
  });

  it("is not sent twice from the same page", async () => {
    const quote = await seedApproved(world);
    await send(quote);
    forgetQuoteTraces();

    await expectNothingMoves(
      () => send(quote, { version: SAVED_VERSION }),
      STATUS_CHANGED,
    );
  });
});
