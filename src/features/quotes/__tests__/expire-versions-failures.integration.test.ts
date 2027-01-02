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

import { moduleSubscribers } from "@/server-registry.generated";
import { JobFailure } from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  createApprovalWorld,
  historyOf,
  storedVersion,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  allowQuoteWrites,
  audits,
  forgetQuoteTraces,
  NOW,
  received,
  recordQuoteTraces,
  refuseCommits,
} from "./quotes-fixture";
import { seedSent } from "./send-fixture";
import {
  MIDNIGHT,
  refuseChangesOf,
  runExpiry,
  seedManySent,
} from "./versions-fixture";

let world: ApprovalWorld;

let onExpired = () => {};

beforeAll(() => {
  recordQuoteTraces();
  (moduleSubscribers as unknown as object[]).push({
    module: "quotes",
    value: {
      "quotes.expired": {
        id: "quotes.stop-after-expired",
        run: async () => onExpired(),
      },
    },
  });
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
});

afterEach(() => {
  onExpired = () => {};
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

const LONG_RUN_MS = 180_000;
const PERSONAL = /Northwind|Anna|Nowak|anna@/;

let logs: LogCapture;

beforeEach(() => {
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  await allowQuoteWrites();
});

function countIn(status: string): Promise<number> {
  return prisma.quoteVersion.count({
    where: { organizationId: world.orgA, status },
  });
}

async function failureOf(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("many overdue versions", () => {
  it(
    "all end in one run",
    async () => {
      await seedManySent(world, 201);
      vi.setSystemTime(MIDNIGHT);

      expect(await runExpiry(world.orgA)).toEqual({ expired: 201 });

      expect(await countIn("expired")).toBe(201);
      expect(
        await prisma.statusChange.count({
          where: { organizationId: world.orgA },
        }),
      ).toBe(201);
    },
    LONG_RUN_MS,
  );

  it(
    "end also when two of them fail, and the job asks for another try",
    async () => {
      const ids = await seedManySent(world, 103);
      const failing = ids[1] ?? "";
      vi.setSystemTime(MIDNIGHT);
      await refuseChangesOf(failing);

      const failure = await failureOf(runExpiry(world.orgA));

      expect(failure).toBeInstanceOf(JobFailure);
      expect(failure).toMatchObject({ retryable: true });
      expect(String(failure)).not.toMatch(PERSONAL);
      expect(await countIn("expired")).toBe(102);
      expect(await storedVersion(failing)).toMatchObject({ status: "sent" });
      expect(await historyOf(failing)).toEqual([]);
      expect(received).toHaveLength(204);
      expect(JSON.stringify([received, audits])).not.toContain(failing);

      await allowQuoteWrites();
      expect(await runExpiry(world.orgA)).toEqual({ expired: 1 });
      expect(await historyOf(failing)).toHaveLength(1);
    },
    LONG_RUN_MS,
  );
});

describe("a full page of versions that cannot expire", () => {
  it(
    "does not stop the next ones, and each is tried once",
    async () => {
      const ids = await seedManySent(world, 102);
      vi.setSystemTime(MIDNIGHT);
      await refuseChangesOf("01a27925-0900-7000-9000-000000000099", "<=");
      const stop = new AbortController();
      const failed: unknown[] = [];
      const log = {
        ...logger,
        error: (_message: string, fields?: Record<string, unknown>) => {
          failed.push(fields?.versionId);
          // WHY: a job that reads the same page for ever must fail here, not hang.
          if (failed.length > 100) {
            stop.abort();
          }
        },
      };

      const failure = await failureOf(
        runExpiry(world.orgA, { log, signal: stop.signal }),
      );

      expect(failed).toEqual(ids.slice(0, 100));
      expect(failure).toBeInstanceOf(JobFailure);
      expect(await countIn("expired")).toBe(2);
      expect(await countIn("sent")).toBe(100);
    },
    LONG_RUN_MS,
  );
});

describe("a job that is told to stop", () => {
  it("ends before the next version, and the rest stays sent", async () => {
    const ids = await seedManySent(world, 3);
    vi.setSystemTime(MIDNIGHT);
    const stop = new AbortController();
    onExpired = () => stop.abort(new Error("The worker stops"));

    const failure = await failureOf(
      runExpiry(world.orgA, { signal: stop.signal }),
    );

    expect(failure).toMatchObject({ message: "The worker stops" });
    expect(
      await Promise.all(
        ids.map(async (id) => (await storedVersion(id)).status),
      ),
    ).toEqual(["expired", "sent", "sent"]);
  });
});

describe("a version that cannot be changed", () => {
  it("is in the log without the data of the customer", async () => {
    const { versionId } = await seedSent(world, { validUntil: "2027-02-10" });
    await refuseChangesOf(versionId);

    await failureOf(runExpiry(world.orgA));

    expect(
      logs.records.filter(({ level }) => level === "warn" || level === "error"),
    ).not.toEqual([]);
    expect(JSON.stringify(logs.records)).not.toMatch(PERSONAL);
  });

  it("sends no event and writes no entry when only the commit fails", async () => {
    const quote = await seedSent(world, { validUntil: "2027-02-10" });
    await refuseCommits("quote_versions");

    expect(await failureOf(runExpiry(world.orgA))).toBeInstanceOf(JobFailure);

    expect(await storedVersion(quote.versionId)).toMatchObject({
      status: "sent",
    });
    expect(await historyOf(quote.versionId)).toEqual([]);
    expect(received).toEqual([]);
    expect(audits).toEqual([]);
  });
});
