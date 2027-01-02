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
import {
  accept,
  dropSlowAnswers,
  EXPIRED,
  savedOn,
  slowDownAnswers,
  storedAnswers,
  whileAnswering,
} from "./answer-fixture";
import {
  createApprovalWorld,
  historyOf,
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
  seedQuote,
  sentEvents,
} from "./quotes-fixture";
import { seedSent } from "./send-fixture";
import {
  LAST_DAY,
  LAST_MINUTE,
  MIDNIGHT,
  runDeclaredJob,
  runExpiry,
  seedNext,
  setTimezone,
} from "./versions-fixture";

let world: ApprovalWorld;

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

async function seedOverdue(validUntil = LAST_DAY, number?: string) {
  const quote = await seedSent(world, { validUntil }, number);
  return { ...quote, token: await linkFor(world.orgA, quote.versionId) };
}

async function statusOf({ versionId }: { versionId: string }) {
  return (await storedVersion(versionId)).status;
}

const EXPIRE = {
  workflow: "quotes.version",
  transition: "expire",
  fromStatus: "sent",
  toStatus: "expired",
  reason: null,
  actorUserId: null,
};

describe("the daily job about the last valid day", () => {
  it("changes nothing in the last minute of the day in Warsaw, and ends the version at midnight", async () => {
    const quote = await seedOverdue();
    const before = await storedVersion(quote.versionId);

    vi.setSystemTime(LAST_MINUTE);
    expect(await runExpiry(world.orgA)).toEqual({ expired: 0 });
    expect(await storedVersion(quote.versionId)).toEqual(before);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);

    vi.setSystemTime(MIDNIGHT);
    expect(await runExpiry(world.orgA)).toEqual({ expired: 1 });
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "expired",
      statusSince: MIDNIGHT,
      gross: "110.7",
    });
    expect(await historyOf(quote.versionId)).toEqual([EXPIRE]);
  });

  it("sends two events and writes one entry of the system, without a person", async () => {
    const quote = await seedOverdue();
    vi.setSystemTime(MIDNIGHT);

    await runExpiry(world.orgA);

    expect(
      sentEvents().toSorted((a, b) => a.name.localeCompare(b.name)),
    ).toEqual([
      {
        name: "quotes.expired",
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
          transition: "expire",
          from: "sent",
          to: "expired",
          quoteId: quote.id,
          number: "Q/1/2027",
          versionNumber: 1,
        },
      },
    ]);
    const ofOrganization = expect.objectContaining({
      organizationId: world.orgA,
      actorUserId: null,
    });
    expect(received).toEqual([ofOrganization, ofOrganization]);
    expect(audits).toEqual([
      expect.objectContaining({
        organizationId: world.orgA,
        actorUserId: null,
        channel: "SYSTEM",
        action: "workflow.status_changed",
        entityType: "quotes.version",
        entityId: quote.versionId,
        oldData: { status: "sent" },
        newData: { status: "expired", transition: "expire" },
      }),
    ]);
  });

  it.each([
    ["America/New_York", "2027-03-02T04:59:59.999Z", 0],
    ["America/New_York", "2027-03-02T05:00:00.000Z", 1],
    ["Asia/Tokyo", "2027-03-01T14:59:59.999Z", 0],
    ["Asia/Tokyo", "2027-03-01T15:00:00.000Z", 1],
  ])("uses the day in %s at %s: %i", async (timezone, moment, expired) => {
    await setTimezone(world.orgA, timezone);
    await seedOverdue();
    vi.setSystemTime(new Date(moment));

    expect(await runExpiry(world.orgA, { timezone })).toEqual({ expired });
  });

  it("ends every overdue version after days without a run, and keeps the others", async () => {
    const old = await seedOverdue("2027-02-10");
    const yesterday = await seedOverdue("2027-02-28", "Q/2/2027");
    const today = await seedOverdue("2027-03-01", "Q/3/2027");

    expect(await runExpiry(world.orgA)).toEqual({ expired: 2 });

    expect([
      await statusOf(old),
      await statusOf(yesterday),
      await statusOf(today),
    ]).toEqual(["expired", "expired", "sent"]);
  });

  it("changes only sent versions", async () => {
    const others = [
      "draft",
      "pending_approval",
      "approved",
      "accepted",
      "rejected",
      "superseded",
    ];
    for (const [index, status] of others.entries()) {
      await seedSent(
        world,
        { status, validUntil: "2027-02-10" },
        `Q/${index + 10}/2027`,
      );
    }
    const before = await prisma.quoteVersion.findMany({
      where: { organizationId: world.orgA },
      orderBy: { id: "asc" },
    });

    expect(await runExpiry(world.orgA)).toEqual({ expired: 0 });

    expect(
      await prisma.quoteVersion.findMany({
        where: { organizationId: world.orgA },
        orderBy: { id: "asc" },
      }),
    ).toEqual(before);
    expect(received).toEqual([]);
  });

  it("ends an overdue version also when the quote has a newer draft", async () => {
    const quote = await seedOverdue("2027-02-10");
    const draft = await seedNext(world, quote, 2, "draft", {
      validUntil: "2027-02-10",
    });

    expect(await runExpiry(world.orgA)).toEqual({ expired: 1 });

    expect([await statusOf(quote), await statusOf(draft)]).toEqual([
      "expired",
      "draft",
    ]);
  });

  it("does not touch another organization", async () => {
    const own = await seedOverdue("2027-02-10");
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/1/2027", {
      version: {
        status: "sent",
        sentAt: SAVED_AT,
        validUntil: "2027-02-10",
      },
    });

    expect(await runExpiry(world.orgA)).toEqual({ expired: 1 });

    expect([await statusOf(own), await statusOf(foreign)]).toEqual([
      "expired",
      "sent",
    ]);
    expect(await historyOf(foreign.versionId)).toEqual([]);
  });

  it("started by hand by a person still names nobody in the history", async () => {
    const quote = await seedOverdue("2027-02-10");

    expect(await runExpiry(world.orgA, { actorUserId: world.olga.id })).toEqual(
      { expired: 1 },
    );

    expect(await historyOf(quote.versionId)).toEqual([EXPIRE]);
  });

  it("started by hand in service mode is still the work of the system everywhere", async () => {
    const quote = await seedOverdue("2027-02-10");

    await runExpiry(world.orgA, {
      actorUserId: world.olga.id,
      serviceMode: true,
    });

    const ofSystem = expect.objectContaining({
      actorUserId: null,
      serviceMode: false,
    });
    expect(received).toEqual([ofSystem, ofSystem]);
    expect(audits).toEqual([ofSystem]);
    expect(
      await prisma.statusChange.findMany({
        where: { organizationId: world.orgA, recordId: quote.versionId },
        select: { actorUserId: true, serviceMode: true },
      }),
    ).toEqual([{ actorUserId: null, serviceMode: false }]);
  });

  it("is the work of the job that the module declares", async () => {
    const quote = await seedOverdue("2027-02-10");

    await runDeclaredJob(world.orgA);

    expect(await statusOf(quote)).toBe("expired");
  });
});

describe("the job started twice", () => {
  it("leaves one row of history", async () => {
    const quote = await seedOverdue("2027-02-10");

    expect(await runExpiry(world.orgA)).toEqual({ expired: 1 });
    forgetQuoteTraces();
    expect(await runExpiry(world.orgA)).toEqual({ expired: 0 });

    expect(await historyOf(quote.versionId)).toHaveLength(1);
    expect(received).toEqual([]);
  });

  it("at the same moment leaves one row of history", async () => {
    const quote = await seedOverdue("2027-02-10");

    const runs = await Promise.all([
      runExpiry(world.orgA),
      runExpiry(world.orgA),
    ]);

    expect(runs.reduce((sum, { expired }) => sum + expired, 0)).toBe(1);
    expect(await historyOf(quote.versionId)).toHaveLength(1);
    expect(received).toHaveLength(2);
  });
});

describe("the job and a customer who accepts", () => {
  it("waits for an answer that came first, and leaves the version accepted", async () => {
    const quote = await seedOverdue();
    vi.setSystemTime(LAST_MINUTE);
    await slowDownAnswers();
    try {
      const outcome = await whileAnswering(
        () => accept(quote),
        () => {
          vi.setSystemTime(MIDNIGHT);
          return runExpiry(world.orgA);
        },
      );

      expect(outcome).toEqual([savedOn("2027-03-01"), { expired: 0 }]);
    } finally {
      await dropSlowAnswers();
    }
    expect(await statusOf(quote)).toBe("accepted");
    expect(await historyOf(quote.versionId)).toMatchObject([
      { transition: "accept" },
    ]);
  });

  it("is first: the answer is refused", async () => {
    const quote = await seedOverdue();
    vi.setSystemTime(MIDNIGHT);

    const [job, answer] = await Promise.all([
      runExpiry(world.orgA),
      accept(quote),
    ]);

    expect(job).toEqual({ expired: 1 });
    expect(answer).toEqual(EXPIRED);
    expect(await statusOf(quote)).toBe("expired");
    expect(await storedAnswers(quote.id)).toEqual([]);
  });
});
