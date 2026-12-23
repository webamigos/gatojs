import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createMany, deleteMany, logged } = vi.hoisted(() => ({
  createMany: vi.fn(),
  deleteMany: vi.fn(),
  logged: [] as unknown[][],
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: { apiCallLog: { createMany, deleteMany } },
}));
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
      debug: level("debug"),
      info: level("info"),
      warn: level("warn"),
      error: level("error"),
    },
  };
});

import type { CallRecord, CallRow } from "../call-record";
import { existingCallLog } from "../shared-call-log";
import {
  CORRELATION_ID,
  ORG_A,
  ORG_B,
  forgetSharedState,
  pendingWork,
  recordOf,
} from "./call-log.fixture";

const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const PLANTED = {
  key: "gato_project_live_PLANTEDKEY",
  hashedKey: "PLANTEDHASH",
  url: "https://app.example.com/api/v1/PLANTEDPATH?q=PLANTEDQUERY",
  address: "203.0.113.77",
  message: "connect ECONNREFUSED PLANTEDHOST",
};
const PLANTED_TEXTS =
  /PLANTED|203\.0\.113\.77|gato_project_live|app\.example\.com|ECONNREFUSED/;

function loadCopy() {
  vi.resetModules();
  return import("../index");
}

function writtenRows(insert: number): CallRow[] {
  return (createMany.mock.calls[insert]?.[0] as { data: CallRow[] }).data;
}

function repeat(times: number, run: () => void) {
  Array.from({ length: times }).forEach(run);
}

beforeEach(() => {
  forgetSharedState();
  logged.length = 0;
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

describe("recordCall", () => {
  it("returns nothing and stores the call a second later with the time of the call", async () => {
    const { recordCall } = await loadCopy();

    expect(
      recordCall(
        recordOf({
          userId: "0190a000-0000-4000-8000-0000000000d1",
          status: 403,
          outcome: "denied",
          reason: "scope",
          durationMs: null,
        }),
      ),
    ).toBeUndefined();
    await vi.advanceTimersByTimeAsync(999);
    expect(createMany).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          id: expect.stringMatching(UUID_V7),
          organizationId: ORG_A,
          credentialType: "api_key",
          credentialId: "0190a000-0000-7000-8000-0000000000c1",
          userId: "0190a000-0000-4000-8000-0000000000d1",
          operation: "organization.read",
          method: "GET",
          status: 403,
          outcome: "denied",
          reason: "scope",
          durationMs: null,
          count: 1,
          correlationId: CORRELATION_ID,
          createdAt: new Date("2027-02-15T12:00:00.000Z"),
        },
      ],
      skipDuplicates: true,
    });
  });

  it("gives two calls two ids", async () => {
    const { recordCall, flushCallLog } = await loadCopy();
    recordCall(recordOf());
    recordCall(recordOf());
    await flushCallLog();

    expect(writtenRows(0)).toHaveLength(2);
    expect(writtenRows(0)[0]?.id).not.toBe(writtenRows(0)[1]?.id);
  });

  it("repeats a failed row with the same id and time, so it cannot be stored twice", async () => {
    createMany.mockRejectedValueOnce(new Error("connection lost"));
    const { recordCall, flushCallLog } = await loadCopy();
    recordCall(recordOf());
    vi.setSystemTime(new Date("2027-02-15T12:00:05.000Z"));
    await flushCallLog();

    expect(createMany).toHaveBeenCalledTimes(2);
    expect(writtenRows(1)).toEqual(writtenRows(0));
    expect(writtenRows(1)[0]?.createdAt).toEqual(
      new Date("2027-02-15T12:00:00.000Z"),
    );
    expect(logged).toEqual([]);
  });

  it("does not wait for a database that hangs", async () => {
    createMany.mockReturnValue(new Promise(() => undefined));
    const { recordCall } = await loadCopy();

    repeat(250, () => expect(recordCall(recordOf())).toBeUndefined());
    await pendingWork();

    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it("does not throw when the write throws at once, and works after it", async () => {
    createMany.mockImplementation(() => {
      throw new Error("no client");
    });
    const { recordCall, flushCallLog } = await loadCopy();

    repeat(100, () => expect(() => recordCall(recordOf())).not.toThrow());
    await flushCallLog();
    expect(logged).toEqual([
      ["warn", "[CALL LOG] Rows dropped", { count: 100 }],
    ]);

    createMany.mockReset().mockResolvedValue({ count: 1 });
    recordCall(recordOf());
    await flushCallLog();
    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it("writes a call of B that is recorded in the scope of A", async () => {
    const { recordCall } = await loadCopy();
    const { runInRequestOrganization } =
      await import("@/shared/lib/tenant-scope");
    await runInRequestOrganization({ organizationId: ORG_A }, async () => {
      recordCall(recordOf({ organizationId: ORG_B }));
    });
    await vi.advanceTimersByTimeAsync(1000);

    expect(createMany).toHaveBeenCalledTimes(1);
    expect(writtenRows(0)[0]?.organizationId).toBe(ORG_B);
    expect(logged).toEqual([]);
  });

  it("lets the process exit while a row waits", async () => {
    vi.useRealTimers();
    const setTimer = vi.spyOn(globalThis, "setTimeout");
    const { recordCall, flushCallLog } = await loadCopy();
    recordCall(recordOf());
    const timers = setTimer.mock.calls.flatMap(([, ms], index) =>
      ms === 1000
        ? [setTimer.mock.results[index]?.value as NodeJS.Timeout]
        : [],
    );
    setTimer.mockRestore();

    expect(timers.map((timer) => timer.hasRef())).toEqual([false]);
    await flushCallLog();
  });
});

describe("callLogSettled and flushCallLog", () => {
  it("end at once and write nothing without a call", async () => {
    const { callLogSettled, flushCallLog } = await loadCopy();

    await callLogSettled();
    await flushCallLog();

    expect(createMany).not.toHaveBeenCalled();
  });

  it("callLogSettled waits for the timed write and does not start one", async () => {
    const { recordCall, callLogSettled } = await loadCopy();
    let settled = false;
    recordCall(recordOf());
    void callLogSettled().then(() => {
      settled = true;
    });
    await pendingWork();
    expect(settled).toBe(false);
    expect(createMany).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    await pendingWork();
    expect(settled).toBe(true);
    expect(createMany).toHaveBeenCalledTimes(1);
  });
});

describe("callLogSettled with a slow database", () => {
  function watch(promise: Promise<void>) {
    const state = { done: false };
    void promise.then(() => {
      state.done = true;
    });
    return state;
  }

  async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    await pendingWork();
  }

  it("ends after 2,000 ms, not earlier, and keeps the row until the database answers", async () => {
    let answer: (result: { count: number }) => void = () => undefined;
    createMany.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { recordCall, callLogSettled } = await loadCopy();
    recordCall(recordOf());
    const settled = watch(callLogSettled());

    await advance(1999);
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(settled.done).toBe(false);
    await advance(1);
    expect(settled.done).toBe(true);
    expect(existingCallLog()?.buffer.held()).toBe(1);

    answer({ count: 1 });
    await pendingWork();
    expect(existingCallLog()?.buffer.held()).toBe(0);
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(logged).toEqual([]);
  });

  it("writes a row that still waited after the 2,000 ms", async () => {
    let answer: (result: { count: number }) => void = () => undefined;
    createMany.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { recordCall, callLogSettled } = await loadCopy();
    repeat(101, () => recordCall(recordOf()));
    const settled = watch(callLogSettled());
    await advance(2000);
    expect(settled.done).toBe(true);
    expect(existingCallLog()?.buffer.held()).toBe(101);

    answer({ count: 100 });
    await pendingWork();
    expect(writtenRows(1)).toHaveLength(1);
    expect(existingCallLog()?.buffer.held()).toBe(0);
  });

  it("ends with a write that takes 5 ms", async () => {
    createMany.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ count: 100 }), 5);
        }),
    );
    const { recordCall, callLogSettled } = await loadCopy();
    repeat(100, () => recordCall(recordOf()));
    const settled = watch(callLogSettled());

    await advance(4);
    expect(settled.done).toBe(false);
    await advance(1);
    expect(settled.done).toBe(true);
  });

  it("does not keep the process alive for the 2,000 ms", async () => {
    vi.useRealTimers();
    const { recordCall, callLogSettled, flushCallLog } = await loadCopy();
    const setTimer = vi.spyOn(globalThis, "setTimeout");
    recordCall(recordOf());
    void callLogSettled();
    const timers = setTimer.mock.calls.flatMap(([, ms], index) =>
      ms === 2000
        ? [setTimer.mock.results[index]?.value as NodeJS.Timeout]
        : [],
    );
    setTimer.mockRestore();

    expect(timers.map((timer) => timer.hasRef())).toEqual([false]);
    await flushCallLog();
  });
});

describe("two copies of the module in one process", () => {
  it("share one buffer", async () => {
    const first = await loadCopy();
    const second = await loadCopy();
    expect(first.recordCall).not.toBe(second.recordCall);

    repeat(60, () => first.recordCall(recordOf()));
    repeat(39, () => second.recordCall(recordOf()));
    await pendingWork();
    expect(createMany).not.toHaveBeenCalled();

    second.recordCall(recordOf());
    await first.callLogSettled();
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(writtenRows(0)).toHaveLength(100);
  });
});

describe("what never gets into a row or a log line", () => {
  it("leaves out every field that is not a column", async () => {
    const { recordCall, flushCallLog } = await loadCopy();
    const record = {
      ...recordOf(),
      authorization: `Bearer ${PLANTED.key}`,
      token: PLANTED.key,
      hashedKey: PLANTED.hashedKey,
      url: PLANTED.url,
      ip: PLANTED.address,
      error: PLANTED.message,
      body: { note: PLANTED.message },
    } satisfies CallRecord & Record<string, unknown>;
    recordCall(record);
    await flushCallLog();

    expect(Object.keys(writtenRows(0)[0] ?? {}).sort()).toEqual([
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
    expect(JSON.stringify(createMany.mock.calls)).not.toMatch(PLANTED_TEXTS);
    expect(logged).toEqual([]);
  });

  it("logs only the count of dropped rows when the error text holds a key, a URL and an address", async () => {
    createMany.mockRejectedValue(
      Object.assign(new Error(Object.values(PLANTED).join(" ")), {
        meta: PLANTED,
      }),
    );
    const { recordCall, flushCallLog } = await loadCopy();
    recordCall(recordOf());
    await flushCallLog();

    expect(logged).toEqual([["warn", "[CALL LOG] Rows dropped", { count: 1 }]]);
    expect(JSON.stringify(createMany.mock.calls)).not.toMatch(PLANTED_TEXTS);
  });

  it("stores a new id when the caller sends a key as the correlation id", async () => {
    const { recordCall, flushCallLog } = await loadCopy();
    const { correlationIdOf } = await import("../correlation-id");
    recordCall(
      recordOf({
        correlationId: correlationIdOf(
          new Headers({ "x-correlation-id": PLANTED.key }),
        ),
      }),
    );
    await flushCallLog();

    expect(writtenRows(0)).toHaveLength(1);
    expect(JSON.stringify(createMany.mock.calls)).not.toMatch(PLANTED_TEXTS);
  });
});
