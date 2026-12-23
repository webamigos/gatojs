import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sumCalls, log } = vi.hoisted(() => ({
  sumCalls: vi.fn(),
  log: vi.fn(),
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { debug: log, info: log, warn: log, error: log },
}));
vi.mock("../queries/call-log-queries", () => ({
  listApiKeyUsageQuery: async () => sumCalls(),
}));

import { callCountsOrNull } from "../call-counts";

const USAGE = { "key-1": { calls: 42, limited: true } };

function loggedLines() {
  return log.mock.calls.map(([message, attributes]) => [
    message,
    ...Object.values(attributes),
  ]);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a sum of calls that takes longer than 2,000 ms", () => {
  it("is logged once as a TimeoutError, also when it fails later", async () => {
    const sum = Promise.withResolvers<typeof USAGE>();
    sumCalls.mockReturnValue(sum.promise);
    const counts = callCountsOrNull();

    await vi.advanceTimersByTimeAsync(2_001);

    await expect(counts).resolves.toBeNull();
    expect(loggedLines()).toEqual([
      ["[API] Call counts failed", "TimeoutError"],
    ]);

    sum.reject(new Error("statement timeout"));
    await vi.advanceTimersByTimeAsync(5_000);

    expect(loggedLines()).toEqual([
      ["[API] Call counts failed", "TimeoutError"],
    ]);
  });
});

describe("the timer of the sum of calls", () => {
  it("is gone after the sum answered", async () => {
    const sum = Promise.withResolvers<typeof USAGE>();
    sumCalls.mockReturnValue(sum.promise);
    const counts = callCountsOrNull();
    expect(vi.getTimerCount()).toBe(1);

    sum.resolve(USAGE);

    await expect(counts).resolves.toEqual({
      "key-1": { calls: 42, limited: true },
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });

  it("is gone after the sum failed", async () => {
    const sum = Promise.withResolvers<typeof USAGE>();
    sumCalls.mockReturnValue(sum.promise);
    const counts = callCountsOrNull();
    expect(vi.getTimerCount()).toBe(1);

    sum.reject(new TypeError("the database is gone"));

    await expect(counts).resolves.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    expect(loggedLines()).toEqual([["[API] Call counts failed", "TypeError"]]);
  });
});
