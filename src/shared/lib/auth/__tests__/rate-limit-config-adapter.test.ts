import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getRedisClientMock } = vi.hoisted(() => ({
  getRedisClientMock: vi.fn(),
}));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: getRedisClientMock,
}));

import { logger } from "@/shared/lib/logger";
import { createSharedRateLimitStorage } from "../rate-limit-config";

const KEY = "203.0.113.7/sign-in/email";
const RULE = { window: 10, max: 3 };

describe("createSharedRateLimitStorage keeps the sign-in behaviour of a Redis outage", () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    getRedisClientMock.mockReset();
    warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("asks Redis again on the very next sign-in after a failure", async () => {
    const evalMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockResolvedValue([4, 7_200]);
    getRedisClientMock.mockResolvedValue({ eval: evalMock });
    const storage = createSharedRateLimitStorage();

    expect(await storage.consume(KEY, RULE)).toEqual({
      allowed: true,
      retryAfter: null,
    });
    expect(await storage.consume(KEY, RULE)).toEqual({
      allowed: false,
      retryAfter: 8,
    });
    expect(evalMock).toHaveBeenCalledTimes(2);
  });

  it("waits for a slow Redis instead of counting in this process", async () => {
    const evalMock = vi.fn(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([4, 7_200]), 1_900);
        }),
    );
    getRedisClientMock.mockResolvedValue({ eval: evalMock });
    const settled = vi.fn();

    void createSharedRateLimitStorage().consume(KEY, RULE).then(settled);
    await vi.advanceTimersByTimeAsync(1_899);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledWith({ allowed: false, retryAfter: 8 });
    expect(warn).not.toHaveBeenCalled();
  });

  it("returns only the two fields better-auth reads", async () => {
    getRedisClientMock.mockResolvedValue(null);

    const result = await createSharedRateLimitStorage().consume(KEY, RULE);

    expect(Object.keys(result).sort()).toEqual(["allowed", "retryAfter"]);
  });
});
