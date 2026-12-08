import { describe, expect, it, vi } from "vitest";
import { createMemoryRateLimitStorage } from "../memory-rate-limit-storage";
import { createRedisRateLimitStorage } from "../rate-limit-storage";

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
