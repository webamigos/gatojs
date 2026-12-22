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
import {
  AUTH_RATE_LIMIT_RULES,
  createSharedRateLimitStorage,
} from "../rate-limit-config";

const KEY = "203.0.113.7/sign-in/email";
const RULE = { window: 10, max: 3 };
const ALLOWED = { allowed: true, retryAfter: null };
const BLOCKED = { allowed: false, retryAfter: 10 };
const WARN_MESSAGE =
  "[AUTH] Redis rate limit store failed, using in-process limiter";

async function fourCalls(
  storage: ReturnType<typeof createSharedRateLimitStorage>,
) {
  return [
    await storage.consume(KEY, RULE),
    await storage.consume(KEY, RULE),
    await storage.consume(KEY, RULE),
    await storage.consume(KEY, RULE),
  ];
}

describe("AUTH_RATE_LIMIT_RULES", () => {
  it("allows 3 verification mails and 30 opened magic links a minute, and leaves asking for a link to the plugin", () => {
    expect(AUTH_RATE_LIMIT_RULES).toEqual({
      "/send-verification-email": { window: 60, max: 3 },
      "/magic-link/verify": { window: 60, max: 30 },
    });
  });
});

describe("createSharedRateLimitStorage", () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    getRedisClientMock.mockReset();
    warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("limits in process, 3 allowed then blocked with retryAfter 10, when there is no Redis client", async () => {
    getRedisClientMock.mockResolvedValue(null);

    const results = await fourCalls(createSharedRateLimitStorage());

    expect(results).toEqual([ALLOWED, ALLOWED, ALLOWED, BLOCKED]);
    expect(warn).not.toHaveBeenCalled();
  });

  it("falls back to the in-process limiter when resolving the client rejects, and warns once with that error", async () => {
    getRedisClientMock.mockRejectedValue(new Error("boom"));

    const results = await fourCalls(createSharedRateLimitStorage());

    expect(results).toEqual([ALLOWED, ALLOWED, ALLOWED, BLOCKED]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(WARN_MESSAGE, { error: "boom" });
  });

  it("stringifies a non-Error rejection in the warning", async () => {
    getRedisClientMock.mockRejectedValue("plain failure");

    await createSharedRateLimitStorage().consume(KEY, RULE);

    expect(warn).toHaveBeenCalledWith(WARN_MESSAGE, {
      error: "plain failure",
    });
  });

  it("uses the Redis client when it resolves", async () => {
    const evalMock = vi.fn().mockResolvedValue([4, 7200]);
    getRedisClientMock.mockResolvedValue({ eval: evalMock });

    const result = await createSharedRateLimitStorage().consume(KEY, RULE);

    expect(result).toEqual({ allowed: false, retryAfter: 8 });
    expect(evalMock).toHaveBeenCalledTimes(1);
  });

  it("keeps one fallback across calls when the client flips from failing to missing", async () => {
    const storage = createSharedRateLimitStorage();
    getRedisClientMock.mockRejectedValueOnce(new Error("boom"));
    await storage.consume(KEY, RULE);
    await storage.consume(KEY, RULE);
    getRedisClientMock.mockResolvedValue(null);
    await storage.consume(KEY, RULE);

    expect(await storage.consume(KEY, RULE)).toEqual(BLOCKED);
  });

  it("keys the Redis counter by app identity: gato:rate-limit:<project slug>:<key>", async () => {
    const evalMock = vi.fn().mockResolvedValue([1, 10000]);
    getRedisClientMock.mockResolvedValue({ eval: evalMock });

    await createSharedRateLimitStorage().consume(KEY, RULE);

    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "gato:rate-limit:acme:203.0.113.7/sign-in/email",
      "10000",
    );
  });
});
