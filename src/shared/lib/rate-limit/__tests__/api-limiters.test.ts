import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getRedisClientMock, evalMock, warnMock } = vi.hoisted(() => ({
  getRedisClientMock: vi.fn(),
  evalMock: vi.fn(),
  warnMock: vi.fn(),
}));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: getRedisClientMock,
}));
vi.mock("@/shared/lib/logger", () => ({ logger: { warn: warnMock } }));

const RULE = { windowSeconds: 60, max: 3 };

function clearSharedState() {
  for (const key of Object.getOwnPropertySymbols(globalThis)) {
    if (Symbol.keyFor(key)?.startsWith("gatojs.")) {
      Reflect.deleteProperty(globalThis, key);
    }
  }
}

function loadModuleCopy() {
  vi.resetModules();
  return import("../index");
}

beforeEach(() => {
  clearSharedState();
  getRedisClientMock.mockReset().mockResolvedValue(null);
  evalMock.mockReset();
  warnMock.mockReset();
  vi.useFakeTimers({ now: 0 });
});

afterEach(() => {
  vi.useRealTimers();
  clearSharedState();
  vi.resetModules();
});

describe("the rate-limit entry point", () => {
  it("exports the two API limiters and nothing else at run time", async () => {
    const copy = await loadModuleCopy();

    expect(Object.keys(copy).sort()).toEqual([
      "addressLimiter",
      "credentialLimiter",
    ]);
  });

  it("does not ask for Redis before the first call", async () => {
    const { addressLimiter, credentialLimiter } = await loadModuleCopy();
    addressLimiter();
    credentialLimiter();

    expect(getRedisClientMock).not.toHaveBeenCalled();
  });
});

describe.each(["credentialLimiter", "addressLimiter"] as const)(
  "%s",
  (name) => {
    it("counts in this process without a warning when there is no Redis", async () => {
      const limiter = (await loadModuleCopy())[name]();

      expect(await limiter.consume("a", RULE)).toEqual({
        allowed: true,
        remaining: 2,
        resetSeconds: 60,
      });
      await limiter.consume("a", RULE);
      await limiter.consume("a", RULE);
      expect(await limiter.consume("a", RULE)).toEqual({
        allowed: false,
        remaining: 0,
        resetSeconds: 60,
      });
      expect(warnMock).not.toHaveBeenCalled();
    });

    it("is one instance for two copies of the module, so they share the count", async () => {
      const first = await loadModuleCopy();
      const second = await loadModuleCopy();
      expect(first[name]).not.toBe(second[name]);

      await first[name]().consume("a", RULE);

      expect(await second[name]().consume("a", RULE)).toEqual({
        allowed: true,
        remaining: 1,
        resetSeconds: 60,
      });
      expect(await first[name]().peek("a", RULE)).toEqual({
        allowed: true,
        remaining: 1,
        resetSeconds: 60,
      });
    });

    it("counts in Redis under gato:rate-limit:<project slug>:", async () => {
      getRedisClientMock.mockResolvedValue({ eval: evalMock });
      evalMock.mockResolvedValue([2, 60_000]);
      const limiter = (await loadModuleCopy())[name]();

      expect(await limiter.consume("credential:x:1:default", RULE)).toEqual({
        allowed: true,
        remaining: 1,
        resetSeconds: 60,
      });
      expect(evalMock).toHaveBeenCalledWith(
        expect.any(String),
        1,
        "gato:rate-limit:acme:credential:x:1:default",
        "60000",
      );
    });

    it("waits 100 ms for Redis, then counts here and logs a warning without the key", async () => {
      getRedisClientMock.mockResolvedValue({ eval: evalMock });
      evalMock.mockReturnValue(new Promise(() => undefined));
      const limiter = (await loadModuleCopy())[name]();
      const settled = vi.fn();

      void limiter.consume("203.0.113.7", RULE).then(settled);
      await vi.advanceTimersByTimeAsync(99);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      expect(settled).toHaveBeenCalledWith({
        allowed: true,
        remaining: 2,
        resetSeconds: 60,
      });
      expect(warnMock.mock.calls).toEqual([
        [
          "[RATE LIMIT] Redis failed, counting in this process",
          { error: "Redis did not answer in 100 ms" },
        ],
      ]);
    });

    it("leaves Redis alone for 5,000 ms after a failure, also through another module copy", async () => {
      getRedisClientMock.mockResolvedValue({ eval: evalMock });
      evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
      const first = await loadModuleCopy();
      const second = await loadModuleCopy();

      await first[name]().consume("a", RULE);
      vi.advanceTimersByTime(4_999);
      await second[name]().consume("a", RULE);
      expect(evalMock).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      await second[name]().consume("a", RULE);

      expect(evalMock).toHaveBeenCalledTimes(2);
    });

    it("ends a block after 60 seconds when the system clock goes back one hour", async () => {
      vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"));
      const limiter = (await loadModuleCopy())[name]();
      await limiter.consume("a", RULE);
      await limiter.consume("a", RULE);
      await limiter.consume("a", RULE);

      vi.setSystemTime(new Date("2026-12-07T09:00:00.000Z"));
      expect(await limiter.peek("a", RULE)).toEqual({
        allowed: false,
        remaining: 0,
        resetSeconds: 60,
      });
      vi.advanceTimersByTime(60_000);
      expect(await limiter.peek("a", RULE)).toEqual({
        allowed: true,
        remaining: 3,
        resetSeconds: 60,
      });
    });

    it("asks Redis again after 5,000 ms when the system clock goes back one hour", async () => {
      vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"));
      getRedisClientMock.mockResolvedValue({ eval: evalMock });
      evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
      const limiter = (await loadModuleCopy())[name]();
      await limiter.consume("a", RULE);

      vi.setSystemTime(new Date("2026-12-07T09:00:00.000Z"));
      vi.advanceTimersByTime(4_999);
      await limiter.consume("a", RULE);
      expect(evalMock).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      await limiter.consume("a", RULE);

      expect(evalMock).toHaveBeenCalledTimes(2);
    });

    it("warns at most once a minute", async () => {
      getRedisClientMock.mockResolvedValue({ eval: evalMock });
      evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
      const limiter = (await loadModuleCopy())[name]();

      await limiter.consume("a", RULE);
      vi.advanceTimersByTime(30_000);
      await limiter.consume("a", RULE);
      expect(evalMock).toHaveBeenCalledTimes(2);
      expect(warnMock).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(30_000);
      await limiter.consume("a", RULE);

      expect(warnMock).toHaveBeenCalledTimes(2);
    });
  },
);

describe("a flood of addresses", () => {
  it("does not touch the counter of a credential", async () => {
    const { addressLimiter, credentialLimiter } = await loadModuleCopy();
    await credentialLimiter().consume("k1", RULE);
    await credentialLimiter().consume("k1", RULE);

    for (let address = 1; address <= 10_001; address += 1) {
      await addressLimiter().consume(`address-${address}`, RULE);
    }

    expect(await credentialLimiter().peek("k1", RULE)).toEqual({
      allowed: true,
      remaining: 1,
      resetSeconds: 60,
    });
    expect(await addressLimiter().peek("address-1", RULE)).toMatchObject({
      remaining: 3,
    });
  });
});
