import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { evalMock, getRedisClientMock, warnMock } = vi.hoisted(() => ({
  evalMock: vi.fn(),
  getRedisClientMock: vi.fn(),
  warnMock: vi.fn(),
}));

vi.mock("@/shared/lib/logger", () => ({ logger: { warn: warnMock } }));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: getRedisClientMock,
}));

import { clearSharedState, loadInNewProcess } from "./process-copy-fixture";

const START = Date.parse("2026-12-22T12:00:00.000Z");
const FAILED_CALLS = "[API] Calls without a valid key";

const load = () => import("../failed-calls");

function failedCallLines(): unknown[] {
  return warnMock.mock.calls
    .filter(([message]) => message === FAILED_CALLS)
    .map(([, attributes]) => attributes);
}

beforeEach(() => {
  evalMock.mockReset();
  getRedisClientMock.mockReset().mockResolvedValue(null);
  warnMock.mockReset();
  vi.useFakeTimers({ toFake: ["Date", "performance"], now: START });
});

afterEach(() => {
  vi.useRealTimers();
  clearSharedState();
});

describe("blockedAddressSeconds", () => {
  it("is null up to 59 failures, then the seconds left, then null again", async () => {
    const { blockedAddressSeconds, countFailedCall } =
      await loadInNewProcess(load);
    for (let index = 0; index < 59; index += 1) {
      await countFailedCall("203.0.113.7", "invalid");
    }
    expect(await blockedAddressSeconds("203.0.113.7")).toBeNull();

    await countFailedCall("203.0.113.7", "invalid");
    vi.advanceTimersByTime(33_000);
    expect(await blockedAddressSeconds("203.0.113.7")).toBe(27);
    expect(await blockedAddressSeconds("203.0.113.8")).toBeNull();

    vi.advanceTimersByTime(27_000);
    expect(await blockedAddressSeconds("203.0.113.7")).toBeNull();
  });
});

describe("failed calls without an address", () => {
  it("write one line a minute with the number of calls since the last one", async () => {
    const { countFailedCall } = await loadInNewProcess(load);
    await countFailedCall(null, "invalid");
    await countFailedCall(null, "invalid");
    vi.advanceTimersByTime(59_999);
    await countFailedCall(null, "invalid");
    expect(failedCallLines()).toEqual([
      { address: null, reason: "invalid", count: 1 },
    ]);

    vi.advanceTimersByTime(1);
    await countFailedCall(null, "invalid");

    expect(failedCallLines()).toEqual([
      { address: null, reason: "invalid", count: 1 },
      { address: null, reason: "invalid", count: 3 },
    ]);
  });

  it("do not mix with the calls of an address", async () => {
    const { countFailedCall } = await loadInNewProcess(load);
    await countFailedCall(null, "missing");
    await countFailedCall("203.0.113.7", "invalid");

    expect(failedCallLines()).toEqual([
      { address: null, reason: "missing", count: 1 },
      { address: "203.0.113.7", reason: "invalid", count: 1 },
    ]);
  });

  it("never block, also after 100 of them", async () => {
    const { blockedAddressSeconds, countFailedCall } =
      await loadInNewProcess(load);
    for (let index = 0; index < 100; index += 1) {
      await countFailedCall(null, "invalid");
    }

    expect(await blockedAddressSeconds(null)).toBeNull();
  });

  it("touch no counter in Redis", async () => {
    evalMock.mockResolvedValue([1, 60_000]);
    getRedisClientMock.mockResolvedValue({ eval: evalMock });
    const { blockedAddressSeconds, countFailedCall } =
      await loadInNewProcess(load);

    await countFailedCall(null, "invalid");
    await blockedAddressSeconds(null);
    expect(evalMock).not.toHaveBeenCalled();

    await countFailedCall("203.0.113.7", "invalid");
    expect(evalMock).toHaveBeenCalledTimes(1);
  });
});

describe("the addresses of the failure log", () => {
  async function failFromMany(count: number) {
    const { countFailedCall } = await loadInNewProcess(load);
    for (let index = 0; index < count; index += 1) {
      await countFailedCall(`address-${index}`, "missing");
    }
    warnMock.mockClear();
    return (address: string) => countFailedCall(address, "missing");
  }

  it("are at most 10,000, and the oldest is forgotten", async () => {
    const failFrom = await failFromMany(10_001);

    await failFrom("address-10000");
    await failFrom("address-1");
    expect(failedCallLines()).toEqual([]);

    await failFrom("address-0");
    expect(failedCallLines()).toEqual([
      { address: "address-0", reason: "missing", count: 1 },
    ]);
  });

  it("count as new when used again after their minute, so the next address does not push them out", async () => {
    const failFrom = await failFromMany(10_000);
    vi.advanceTimersByTime(60_000);
    await failFrom("address-0");
    await failFrom("address-10000");
    await failFrom("address-0");

    expect(failedCallLines()).toEqual([
      { address: "address-0", reason: "missing", count: 1 },
      { address: "address-10000", reason: "missing", count: 1 },
    ]);
  });
});
