import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRateLimitStorage } from "../memory-rate-limit-storage";
import { logger } from "@/shared/lib/logger";
import {
  createRedisRateLimitStorage,
  createThrottledWarn,
} from "../rate-limit-storage";

vi.mock("@/shared/lib/logger", () => ({ logger: { warn: vi.fn() } }));

const KEY = "203.0.113.7/sign-in/email";
const OPTIONS = { window: 10, max: 3 };
const ALLOWED = { allowed: true, retryAfter: null };

function failingClient(error: Error = new Error("ECONNREFUSED")) {
  return { eval: vi.fn().mockRejectedValue(error) };
}

function fallback() {
  return createMemoryRateLimitStorage(() => 1_000_000);
}

describe("createRedisRateLimitStorage when Redis fails", () => {
  it("answers from the fallback and reports the error once on the first failure", async () => {
    const error = new Error("ECONNREFUSED");
    const onError = vi.fn();
    const storage = createRedisRateLimitStorage({
      client: failingClient(error),
      fallback: fallback(),
      onError,
    });

    const result = await storage.consume(KEY, OPTIONS);

    expect(result).toEqual(ALLOWED);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(error);
  });

  it("keeps limiting through the fallback across repeated failures", async () => {
    const storage = createRedisRateLimitStorage({
      client: failingClient(),
      fallback: fallback(),
      onError: vi.fn(),
    });

    const results = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await storage.consume(KEY, OPTIONS));
    }

    expect(results).toEqual([
      ALLOWED,
      ALLOWED,
      ALLOWED,
      { allowed: false, retryAfter: 10 },
    ]);
  });

  it("keeps different keys independent in the fallback", async () => {
    const storage = createRedisRateLimitStorage({
      client: failingClient(),
      fallback: fallback(),
      onError: vi.fn(),
    });
    for (let i = 0; i < 3; i += 1) {
      await storage.consume("203.0.113.7/sign-in/email", OPTIONS);
    }

    expect(await storage.consume("203.0.113.8/sign-in/email", OPTIONS)).toEqual(
      ALLOWED,
    );
  });

  it("does not throw when no onError is given", async () => {
    const storage = createRedisRateLimitStorage({
      client: failingClient(),
      fallback: fallback(),
    });

    await expect(storage.consume(KEY, OPTIONS)).resolves.toEqual(ALLOWED);
  });

  it.each([
    ["a string", "x"],
    ["null", null],
    ["an empty array", []],
    ["an object", {}],
  ])("treats %s reply as an error and uses the fallback", async (_, reply) => {
    const onError = vi.fn();
    const storage = createRedisRateLimitStorage({
      client: { eval: vi.fn().mockResolvedValue(reply) },
      fallback: fallback(),
      onError,
    });

    const result = await storage.consume(KEY, OPTIONS);

    expect(result).toEqual(ALLOWED);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("uses the fallback limiter on malformed replies so the limit still holds", async () => {
    const storage = createRedisRateLimitStorage({
      client: { eval: vi.fn().mockResolvedValue("x") },
      fallback: fallback(),
      onError: vi.fn(),
    });

    await storage.consume(KEY, OPTIONS);
    await storage.consume(KEY, OPTIONS);
    await storage.consume(KEY, OPTIONS);

    expect(await storage.consume(KEY, OPTIONS)).toEqual({
      allowed: false,
      retryAfter: 10,
    });
  });
});

describe("createRedisRateLimitStorage reply validation", () => {
  it.each([
    ["a number and a string", [5, "x"]],
    ["a string and a number", ["1", 5]],
    ["a bare number", 5],
    ["three items", [1, 10, 0]],
    ["one item", [1]],
  ])("rejects a reply of %s and uses the fallback", async (_, reply) => {
    const onError = vi.fn();
    const storage = createRedisRateLimitStorage({
      client: { eval: vi.fn().mockResolvedValue(reply) },
      fallback: fallback(),
      onError,
    });

    expect(await storage.consume(KEY, OPTIONS)).toEqual(ALLOWED);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("reports a malformed reply with a descriptive error", async () => {
    const onError = vi.fn();
    const storage = createRedisRateLimitStorage({
      client: { eval: vi.fn().mockResolvedValue("x") },
      fallback: fallback(),
      onError,
    });

    await storage.consume(KEY, OPTIONS);

    const error = onError.mock.calls[0]?.[0] as Error;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("Unexpected rate limit script reply");
  });
});

describe("createThrottledWarn", () => {
  const MESSAGE =
    "[AUTH] Redis rate limit store failed, using in-process limiter";

  beforeEach(() => {
    vi.mocked(logger.warn).mockClear();
  });

  it("logs the first error with the message and the error text", () => {
    const warn = createThrottledWarn(() => 1_000_000);

    warn(new Error("ECONNREFUSED"));

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(MESSAGE, {
      error: "ECONNREFUSED",
    });
  });

  it("logs a plain string error as that string", () => {
    const warn = createThrottledWarn(() => 1_000_000);

    warn("boom");

    expect(logger.warn).toHaveBeenCalledWith(MESSAGE, { error: "boom" });
  });

  it("stays silent for a second error within 60 000 ms", () => {
    let now = 5_000;
    const warn = createThrottledWarn(() => now);
    warn(new Error("first"));

    now += 59_999;
    warn(new Error("second"));

    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("logs again at exactly 60 000 ms", () => {
    let now = 5_000;
    const warn = createThrottledWarn(() => now);
    warn(new Error("first"));

    now += 60_000;
    warn(new Error("second"));

    expect(logger.warn).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenLastCalledWith(MESSAGE, { error: "second" });
  });

  it("measures the interval from the last logged warning, not the last call", () => {
    let now = 0;
    const warn = createThrottledWarn(() => now);
    warn(new Error("a"));
    now = 30_000;
    warn(new Error("b"));
    now = 60_000;
    warn(new Error("c"));

    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it("logs the very first error even when the clock reads 0", () => {
    const warn = createThrottledWarn(() => 0);

    warn(new Error("first"));

    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
