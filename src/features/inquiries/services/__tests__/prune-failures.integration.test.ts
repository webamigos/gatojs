import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { JobFailure } from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { ORG_A, ORG_B, OTHER_KEY } from "../../__tests__/inquiries-data";
import {
  allowWrites,
  createWorld,
  NOW,
  seedForm,
} from "../../__tests__/inquiries-fixture";
import { seedInquiry } from "../../__tests__/inquiry-work-fixture";
import {
  historyIds,
  LONG_AGO,
  refuseDeletes,
  runPrune,
  seedManyDone,
  storedIds,
} from "../../__tests__/prune-fixture";

const LONG_RUN_MS = 180_000;
const PERSONAL = /anna|nowak|cable/i;

let formId: string;
let logs: LogCapture;

async function failureOf(run: Promise<unknown>): Promise<unknown> {
  return run.then(
    () => undefined,
    (error: unknown) => error,
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await createWorld();
  formId = await seedForm(ORG_A);
  logs = captureLogs();
});

afterEach(async () => {
  logs.restore();
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("many old inquiries", () => {
  it(
    "are all deleted in one run, with their history",
    async () => {
      await seedManyDone(ORG_A, formId, 201);

      expect(await runPrune(ORG_A)).toEqual({ deleted: 201 });

      expect(await storedIds()).toEqual([]);
      expect(await historyIds()).toEqual([]);
    },
    LONG_RUN_MS,
  );

  it(
    "are deleted also when one of them fails, and the job asks for another try",
    async () => {
      const ids = await seedManyDone(ORG_A, formId, 103);
      const failing = ids[1] ?? "";
      await refuseDeletes(failing);

      const failure = await failureOf(runPrune(ORG_A));

      expect(failure).toBeInstanceOf(JobFailure);
      expect(failure).toMatchObject({ retryable: true });
      expect(String(failure)).not.toMatch(PERSONAL);
      expect(await storedIds()).toEqual([failing]);
      expect(await historyIds()).toEqual([["inquiries.inquiry", failing]]);

      await allowWrites();
      expect(await runPrune(ORG_A)).toEqual({ deleted: 1 });
      expect(await historyIds()).toEqual([]);
    },
    LONG_RUN_MS,
  );
});

describe("a full page of inquiries that cannot be deleted", () => {
  it(
    "does not stop the next ones, and each is tried once",
    async () => {
      const ids = await seedManyDone(ORG_A, formId, 102);
      await refuseDeletes(ids[99] ?? "", "<=");
      const stop = new AbortController();
      const failed: unknown[] = [];
      const log = {
        ...logger,
        error: (_message: string, fields?: Record<string, unknown>) => {
          failed.push(fields?.inquiryId);
          // WHY: a job that reads the same page for ever must fail here, not hang.
          if (failed.length > 100) {
            stop.abort();
          }
        },
      };

      const failure = await failureOf(
        runPrune(ORG_A, { log, signal: stop.signal }),
      );

      expect(failed).toEqual(ids.slice(0, 100));
      expect(failure).toBeInstanceOf(JobFailure);
      expect(await storedIds()).toEqual(ids.slice(0, 100));
    },
    LONG_RUN_MS,
  );
});

describe("an inquiry that cannot be deleted", () => {
  it("is in the log by its id, without what the person wrote", async () => {
    const [id = ""] = await seedManyDone(ORG_A, formId, 1);
    await refuseDeletes(id);

    await failureOf(runPrune(ORG_A));

    const written = JSON.stringify(
      logs.records.filter(({ level }) => level === "error"),
    );
    expect(written).toContain("INQUIRY_PRUNE_FAILED");
    expect(written).toContain(id);
    expect(written).toContain(ORG_A);
    expect(JSON.stringify(logs.records)).not.toMatch(PERSONAL);
  });

  it("does not stop the job of another organization", async () => {
    const [id = ""] = await seedManyDone(ORG_A, formId, 1);
    await seedInquiry(ORG_B, await seedForm(ORG_B, { key: OTHER_KEY }), {
      status: "done",
      statusSince: LONG_AGO,
    });
    await refuseDeletes(id);

    expect(await failureOf(runPrune(ORG_A))).toBeInstanceOf(JobFailure);
    expect(await runPrune(ORG_B)).toEqual({ deleted: 1 });

    expect(await storedIds()).toEqual([id]);
  });
});

describe("a job that is told to stop", () => {
  it("deletes nothing when it was told before the first inquiry", async () => {
    const ids = await seedManyDone(ORG_A, formId, 2);

    expect(
      await failureOf(
        runPrune(ORG_A, {
          signal: AbortSignal.abort(new Error("The worker stops")),
        }),
      ),
    ).toMatchObject({ message: "The worker stops" });

    expect(await storedIds()).toEqual(ids);
  });

  it("ends before the next inquiry", async () => {
    const ids = await seedManyDone(ORG_A, formId, 3);
    await refuseDeletes(ids[1] ?? "");
    const stop = new AbortController();
    const log = {
      ...logger,
      error: () => stop.abort(new Error("The worker stops")),
    };

    expect(
      await failureOf(runPrune(ORG_A, { log, signal: stop.signal })),
    ).toMatchObject({ message: "The worker stops" });

    expect(await storedIds()).toEqual(ids.slice(1));
  });
});
