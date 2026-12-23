import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createMany, deleteMany, logged, prismaLoads } = vi.hoisted(() => ({
  createMany: vi.fn(),
  deleteMany: vi.fn(),
  logged: [] as unknown[][],
  prismaLoads: { count: 0 },
}));

vi.mock("@/shared/lib/prisma", () => {
  prismaLoads.count += 1;
  return { prisma: { apiCallLog: { createMany, deleteMany } } };
});
vi.mock("@/env", () => ({ env: { CALL_LOG_RETENTION_DAYS: 30 } }));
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
import { forgetSharedState, pendingWork, recordOf } from "./call-log.fixture";

const REFUSAL: Partial<CallRecord> = {
  status: null,
  outcome: "rate_limited",
  durationMs: null,
  refusal: true,
};

async function loadCallLog() {
  vi.resetModules();
  return import("../index");
}

async function loadShutdown() {
  vi.resetModules();
  return import("../shutdown");
}

function repeat(times: number, run: () => void) {
  Array.from({ length: times }).forEach(run);
}

function writtenCounts(): number[] {
  return createMany.mock.calls
    .flatMap(([args]) => (args as { data: CallRow[] }).data)
    .map(({ count }) => count);
}

function watch(promise: Promise<void>) {
  const state = { done: false };
  void promise.then(() => {
    state.done = true;
  });
  return state;
}

beforeEach(() => {
  forgetSharedState();
  logged.length = 0;
  prismaLoads.count = 0;
  createMany.mockReset().mockResolvedValue({ count: 1 });
  deleteMany.mockReset().mockResolvedValue({ count: 0 });
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date"],
    now: new Date("2027-02-15T12:00:00.000Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
  forgetSharedState();
  vi.resetModules();
});

describe("flushCallLogOnShutdown", () => {
  it("writes 5 waiting rows and a merged row of 7 that another copy of the module holds", async () => {
    const { recordCall } = await loadCallLog();
    repeat(4, () => recordCall(recordOf()));
    repeat(8, () => recordCall(recordOf(REFUSAL)));
    const { flushCallLogOnShutdown } = await loadShutdown();
    expect(createMany).not.toHaveBeenCalled();

    await flushCallLogOnShutdown(2000);

    expect(writtenCounts()).toEqual([1, 1, 1, 1, 1, 7]);
    expect(logged).toEqual([]);
  });

  it("writes a merged sum when no row waits", async () => {
    const { recordCall } = await loadCallLog();
    recordCall(recordOf(REFUSAL));
    await vi.advanceTimersByTimeAsync(1000);
    repeat(3, () => recordCall(recordOf(REFUSAL)));
    expect(writtenCounts()).toEqual([1]);
    const { flushCallLogOnShutdown } = await loadShutdown();

    await flushCallLogOnShutdown(2000);

    expect(writtenCounts()).toEqual([1, 3]);
  });

  it("gives up after 2,000 ms when the database hangs, and not before", async () => {
    createMany.mockReturnValue(new Promise(() => undefined));
    const { recordCall } = await loadCallLog();
    recordCall(recordOf());
    const { flushCallLogOnShutdown } = await loadShutdown();
    const flush = watch(flushCallLogOnShutdown(2000));

    await vi.advanceTimersByTimeAsync(1999);
    await pendingWork();
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(flush.done).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await pendingWork();
    expect(flush.done).toBe(true);
  });

  it("uses the limit it is given", async () => {
    createMany.mockReturnValue(new Promise(() => undefined));
    const { recordCall } = await loadCallLog();
    recordCall(recordOf());
    const { flushCallLogOnShutdown } = await loadShutdown();
    const flush = watch(flushCallLogOnShutdown(50));

    await vi.advanceTimersByTimeAsync(50);
    await pendingWork();
    expect(flush.done).toBe(true);
  });

  it("reports the 3 rows it could not write when the time runs out, in one line", async () => {
    createMany.mockReturnValue(new Promise(() => undefined));
    const { recordCall } = await loadCallLog();
    repeat(3, () => recordCall(recordOf()));
    const { flushCallLogOnShutdown } = await loadShutdown();
    const flush = watch(flushCallLogOnShutdown(2000));

    await vi.advanceTimersByTimeAsync(1999);
    await pendingWork();
    expect(logged).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    await pendingWork();
    expect(flush.done).toBe(true);
    expect(logged).toEqual([["warn", "[CALL LOG] Rows dropped", { count: 3 }]]);
  });

  it("reports the calls of a merged row, not one row", async () => {
    createMany.mockReturnValue(new Promise(() => undefined));
    const { recordCall } = await loadCallLog();
    repeat(1000, () => recordCall(recordOf(REFUSAL)));
    const { flushCallLogOnShutdown } = await loadShutdown();
    void flushCallLogOnShutdown(50);

    await vi.advanceTimersByTimeAsync(50);
    await pendingWork();
    expect(logged).toEqual([
      ["warn", "[CALL LOG] Rows dropped", { count: 1000 }],
    ]);
  });

  it("reports only the 150 rows behind a first write that ended in time", async () => {
    createMany
      .mockResolvedValueOnce({ count: 100 })
      .mockReturnValue(new Promise(() => undefined));
    const { recordCall } = await loadCallLog();
    repeat(250, () => recordCall(recordOf()));
    const { flushCallLogOnShutdown } = await loadShutdown();
    void flushCallLogOnShutdown(2000);

    await vi.advanceTimersByTimeAsync(2000);
    await pendingWork();
    expect(logged).toEqual([
      ["warn", "[CALL LOG] Rows dropped", { count: 150 }],
    ]);
  });

  it("reports the held rows and those a full buffer refused earlier in one line", async () => {
    createMany.mockReturnValue(new Promise(() => undefined));
    const { recordCall } = await loadCallLog();
    repeat(10_500, () => recordCall(recordOf()));
    const { flushCallLogOnShutdown } = await loadShutdown();
    void flushCallLogOnShutdown(2000);

    await vi.advanceTimersByTimeAsync(2000);
    await pendingWork();
    expect(logged).toEqual([
      ["warn", "[CALL LOG] Rows dropped", { count: 10_500 }],
    ]);
  });

  it("writes no line when the last write ends 1 ms before the time runs out", async () => {
    createMany.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ count: 3 }), 1999);
        }),
    );
    const { recordCall } = await loadCallLog();
    repeat(3, () => recordCall(recordOf()));
    const { flushCallLogOnShutdown } = await loadShutdown();
    const flush = watch(flushCallLogOnShutdown(2000));

    await vi.advanceTimersByTimeAsync(1999);
    await pendingWork();
    expect(flush.done).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    await pendingWork();
    expect(logged).toEqual([]);
  });

  it("does not fail when the database refuses the rows", async () => {
    createMany.mockRejectedValue(new Error("connection lost"));
    const { recordCall } = await loadCallLog();
    recordCall(recordOf());
    const { flushCallLogOnShutdown } = await loadShutdown();

    await expect(flushCallLogOnShutdown(2000)).resolves.toBeUndefined();
    expect(logged).toEqual([["warn", "[CALL LOG] Rows dropped", { count: 1 }]]);
  });

  it("ends at once and never loads the Prisma client in a process without calls", async () => {
    const { flushCallLogOnShutdown } = await loadShutdown();

    await expect(flushCallLogOnShutdown(2000)).resolves.toBeUndefined();

    expect(prismaLoads.count).toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });
});
