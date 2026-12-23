import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createMany, deleteMany, logged, env } = vi.hoisted(() => ({
  createMany: vi.fn(),
  deleteMany: vi.fn(),
  logged: [] as unknown[][],
  env: { CALL_LOG_RETENTION_DAYS: 30 },
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { apiCallLog: { createMany, deleteMany } },
}));
vi.mock("@/env", () => ({ env }));
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/logger", () => {
  const level =
    (name: string) =>
    (...line: unknown[]) => {
      logged.push([name, ...line]);
    };
  return {
    logger: {
      debug: () => undefined,
      info: level("info"),
      warn: level("warn"),
      error: level("error"),
    },
  };
});

import type { CallRecord, CallRow } from "../call-record";
import {
  ORG_B,
  forgetSharedState,
  pendingWork,
  recordOf,
} from "./call-log.fixture";

const REFUSAL: Partial<CallRecord> = {
  status: 403,
  outcome: "denied",
  reason: "scope",
  durationMs: null,
  refusal: true,
};

function loadCopy() {
  vi.resetModules();
  return import("../index");
}

function repeat(times: number, run: () => void) {
  Array.from({ length: times }).forEach(run);
}

function writtenRows(): CallRow[] {
  return createMany.mock.calls.flatMap(
    ([args]) => (args as { data: CallRow[] }).data,
  );
}

function writtenCounts(): number[] {
  return writtenRows().map(({ count }) => count);
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await pendingWork();
}

beforeEach(() => {
  forgetSharedState();
  logged.length = 0;
  env.CALL_LOG_RETENTION_DAYS = 30;
  createMany.mockReset().mockResolvedValue({ count: 1 });
  deleteMany.mockReset().mockResolvedValue({ count: 0 });
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "Date",
      "performance",
    ],
    now: new Date("2027-02-15T12:00:00.000Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
  forgetSharedState();
  vi.resetModules();
});

describe("recorded refusals", () => {
  it("write one row at once and the other 999 when the minute ends, without another call", async () => {
    const { recordCall } = await loadCopy();
    repeat(1000, () => recordCall(recordOf(REFUSAL)));

    await advance(1000);
    expect(writtenCounts()).toEqual([1]);
    await advance(58_999);
    expect(writtenCounts()).toEqual([1]);
    await advance(2001);
    expect(writtenCounts()).toEqual([1, 999]);
    await advance(120_000);
    expect(writtenCounts()).toEqual([1, 999]);
  });

  it("write one row for one refusal", async () => {
    const { recordCall } = await loadCopy();
    recordCall(recordOf(REFUSAL));
    await advance(180_000);

    expect(writtenCounts()).toEqual([1]);
  });

  it("are not merged when a handler refused, also beside an equal refusal", async () => {
    const { recordCall } = await loadCopy();
    recordCall(recordOf(REFUSAL));
    recordCall(recordOf({ ...REFUSAL, refusal: false }));
    recordCall(recordOf({ ...REFUSAL, refusal: false }));
    await advance(180_000);

    expect(writtenCounts()).toEqual([1, 1, 1]);
  });

  it("are merged over two copies of the module", async () => {
    const first = await loadCopy();
    const second = await loadCopy();
    expect(first.recordCall).not.toBe(second.recordCall);
    repeat(3, () => first.recordCall(recordOf(REFUSAL)));
    repeat(2, () => second.recordCall(recordOf(REFUSAL)));
    await advance(180_000);

    expect(writtenCounts()).toEqual([1, 4]);
  });

  it("do not make callLogSettled wait for the end of the minute", async () => {
    const { recordCall, callLogSettled } = await loadCopy();
    recordCall(recordOf(REFUSAL));
    await advance(1000);
    recordCall(recordOf(REFUSAL));
    let settled = false;
    void callLogSettled().then(() => {
      settled = true;
    });
    await pendingWork();

    expect(settled).toBe(true);
  });

  it("let the process exit while a sum waits", async () => {
    vi.useRealTimers();
    const setTimer = vi.spyOn(globalThis, "setTimeout");
    const setRepeated = vi.spyOn(globalThis, "setInterval");
    const { recordCall } = await loadCopy();
    setTimer.mockClear();
    setRepeated.mockClear();
    recordCall(recordOf(REFUSAL));
    recordCall(recordOf(REFUSAL));
    const timers = [...setTimer.mock.results, ...setRepeated.mock.results].map(
      ({ value }) => value as NodeJS.Timeout,
    );
    setTimer.mockRestore();
    setRepeated.mockRestore();
    const holding = timers.filter((timer) => timer.hasRef());
    timers.forEach((timer) => clearTimeout(timer));

    expect(timers.length).toBeGreaterThan(0);
    expect(holding).toEqual([]);
  });

  it("leave out every field that is not a column from the merged row", async () => {
    const { recordCall } = await loadCopy();
    const record = {
      ...recordOf(REFUSAL),
      authorization: "Bearer gato_project_live_PLANTED",
      url: "https://app.example.com/PLANTED",
    };
    repeat(3, () => recordCall(record));
    await advance(180_000);

    expect(writtenCounts()).toEqual([1, 2]);
    expect(Object.keys(writtenRows()[1] ?? {}).sort()).toEqual([
      "correlationId",
      "count",
      "createdAt",
      "credentialId",
      "credentialType",
      "durationMs",
      "id",
      "method",
      "operation",
      "organizationId",
      "outcome",
      "reason",
      "status",
      "userId",
    ]);
    expect(JSON.stringify(createMany.mock.calls)).not.toContain("PLANTED");
  });
});

describe("the cleanup after a flush", () => {
  it.each([
    [30, "2027-01-16T12:00:01.000Z"],
    [7, "2027-02-08T12:00:01.000Z"],
  ])("deletes rows older than %i days", async (days, cutoff) => {
    env.CALL_LOG_RETENTION_DAYS = days;
    const { recordCall } = await loadCopy();
    recordCall(recordOf());
    expect(deleteMany).not.toHaveBeenCalled();
    await advance(1000);

    expect(deleteMany.mock.calls).toEqual([
      [{ where: { createdAt: { lt: new Date(cutoff) } }, limit: 5000 }],
    ]);
    expect(logged).toEqual([]);
  });

  it("starts only when the rows are written", async () => {
    let finishWrite: () => void = () => undefined;
    createMany.mockReturnValue(
      new Promise((resolve) => {
        finishWrite = () => resolve({ count: 1 });
      }),
    );
    const { recordCall } = await loadCopy();
    recordCall(recordOf());
    await advance(1000);
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(deleteMany).not.toHaveBeenCalled();

    finishWrite();
    await advance(0);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it("runs once for two flushes 3,599,999 ms apart", async () => {
    const { recordCall } = await loadCopy();
    recordCall(recordOf());
    await advance(3_599_999);
    recordCall(recordOf());
    await advance(1000);

    expect(createMany).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it("runs again for a flush 3,600,000 ms later", async () => {
    const { recordCall } = await loadCopy();
    recordCall(recordOf());
    await advance(3_600_000);
    recordCall(recordOf());
    await advance(1000);

    expect(createMany).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenCalledTimes(2);
  });

  it("does not start while another one runs, and holds up neither a flush nor callLogSettled", async () => {
    deleteMany.mockReturnValue(new Promise(() => undefined));
    const { recordCall, callLogSettled } = await loadCopy();
    recordCall(recordOf());
    await advance(7_200_000);
    recordCall(recordOf({ organizationId: ORG_B }));
    let settled = false;
    void callLogSettled().then(() => {
      settled = true;
    });
    await advance(1000);

    expect(settled).toBe(true);
    expect(createMany).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });
});

describe("a failing cleanup", () => {
  function failure() {
    return Object.assign(
      new Error(
        ["PLANTED postgres://user", "PLANTED@db.internal:5432"].join(":"),
      ),
      {
        name: "PrismaClientKnownRequestError",
        code: "PLANTED",
        meta: { note: "PLANTED" },
      },
    );
  }

  it.each([
    ["rejects", () => Promise.reject(failure())],
    [
      "throws at once",
      () => {
        throw failure();
      },
    ],
  ])(
    "logs only the error name when the client %s, and writes no row twice",
    async (_, fail) => {
      deleteMany.mockImplementation(fail);
      const { recordCall } = await loadCopy();
      recordCall(recordOf());
      await advance(1000);

      expect(logged).toEqual([
        [
          expect.stringMatching(/^(warn|error)$/),
          "[CALL LOG] Cleanup failed",
          expect.any(Object),
        ],
      ]);
      expect(Object.values(logged[0]?.[2] as object)).toEqual([
        "PrismaClientKnownRequestError",
      ]);
      expect(createMany).toHaveBeenCalledTimes(1);
    },
  );

  it("is tried again an hour later and not before", async () => {
    deleteMany.mockRejectedValue(failure());
    const { recordCall } = await loadCopy();
    recordCall(recordOf());
    await advance(1_800_000);
    recordCall(recordOf());
    await advance(1000);
    expect(deleteMany).toHaveBeenCalledTimes(1);

    await advance(1_799_000);
    recordCall(recordOf());
    await advance(1000);
    expect(deleteMany).toHaveBeenCalledTimes(2);
    expect(writtenCounts()).toEqual([1, 1, 1]);
  });
});
