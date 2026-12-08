import type { BetterAuthOptions } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { evalMock, mockEnv } = vi.hoisted(() => ({
  evalMock: vi.fn(),
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "http://localhost:3000",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
  },
}));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  env: mockEnv,
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));

const KEY = "203.0.113.7/sign-in/email";
const RULE = { window: 10, max: 3 };
const ALLOWED = { allowed: true, retryAfter: null };

function mockIoredis() {
  vi.doMock("ioredis", () => {
    class Redis {
      eval = evalMock;
    }
    return { Redis, default: Redis };
  });
}

async function loadAuth() {
  vi.resetModules();
  return (await import("../index")).auth;
}

async function loadAuthAndLogger() {
  vi.resetModules();
  const { logger } = await import("@/shared/lib/logger");
  const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
  const { auth } = await import("../index");
  return { auth, warn };
}

function optionsOf(auth: Awaited<ReturnType<typeof loadAuth>>) {
  return auth.options as BetterAuthOptions;
}

function customStorageOf(auth: Awaited<ReturnType<typeof loadAuth>>) {
  const storage = optionsOf(auth).rateLimit?.customStorage;
  if (storage === undefined) {
    throw new Error("rateLimit.customStorage is not defined");
  }
  return storage;
}

describe("auth rate limit with REDIS_URL set", () => {
  beforeEach(() => {
    vi.stubEnv("REDIS_URL", "redis://localhost:6390");
    mockIoredis();
    evalMock.mockReset();
  });

  afterEach(() => {
    vi.doUnmock("ioredis");
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("defines rateLimit.customStorage with a consume function", async () => {
    const auth = await loadAuth();

    expect(typeof optionsOf(auth).rateLimit?.customStorage?.consume).toBe(
      "function",
    );
  });

  it("leaves secondaryStorage undefined so ban and revoke keep working", async () => {
    const auth = await loadAuth();

    expect(optionsOf(auth).secondaryStorage).toBeUndefined();
    expect("secondaryStorage" in optionsOf(auth)).toBe(false);
  });

  it("does not set rateLimit.storage, which customStorage would shadow", async () => {
    const auth = await loadAuth();

    expect(optionsOf(auth).rateLimit).toBeDefined();
    expect(optionsOf(auth).rateLimit).not.toHaveProperty("storage");
  });

  it("counts in Redis under the gato:rate-limit:<project slug>: prefix with the window in milliseconds", async () => {
    evalMock.mockResolvedValue([1, 10000]);
    const auth = await loadAuth();

    const result = await customStorageOf(auth).consume(KEY, RULE);

    expect(result).toEqual(ALLOWED);
    expect(evalMock).toHaveBeenCalledTimes(1);
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      1,
      "gato:rate-limit:acme:203.0.113.7/sign-in/email",
      "10000",
    );
  });

  it("blocks when Redis reports a count above max and rounds the TTL up to seconds", async () => {
    evalMock.mockResolvedValue([4, 7200]);
    const auth = await loadAuth();

    const result = await customStorageOf(auth).consume(KEY, RULE);

    expect(result).toEqual({ allowed: false, retryAfter: 8 });
  });

  it("serves from one shared in-process fallback when Redis fails, blocking the 4th call", async () => {
    evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const auth = await loadAuth();
    const storage = customStorageOf(auth);

    const results = [
      await storage.consume(KEY, RULE),
      await storage.consume(KEY, RULE),
      await storage.consume(KEY, RULE),
      await storage.consume(KEY, RULE),
    ];

    expect(results).toEqual([
      ALLOWED,
      ALLOWED,
      ALLOWED,
      { allowed: false, retryAfter: 10 },
    ]);
  });

  it("keeps the fallback counters per key", async () => {
    evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const auth = await loadAuth();
    const storage = customStorageOf(auth);
    for (let i = 0; i < 3; i += 1) {
      await storage.consume(KEY, RULE);
    }

    expect(await storage.consume("203.0.113.8/sign-in/email", RULE)).toEqual(
      ALLOWED,
    );
  });

  it("warns once about a Redis outage however many requests fail within a minute", async () => {
    evalMock.mockRejectedValue(new Error("ECONNREFUSED"));
    const { auth, warn } = await loadAuthAndLogger();
    const storage = customStorageOf(auth);

    for (let i = 0; i < 4; i += 1) {
      await storage.consume(KEY, RULE);
    }

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[AUTH] Redis rate limit store failed, using in-process limiter",
      { error: "ECONNREFUSED" },
    );
  });

  it("does not warn while Redis works", async () => {
    evalMock.mockResolvedValue([1, 10000]);
    const { auth, warn } = await loadAuthAndLogger();

    await customStorageOf(auth).consume(KEY, RULE);

    expect(warn).not.toHaveBeenCalled();
  });

  it("does not force rateLimit.enabled, so it stays off outside production", async () => {
    const auth = await loadAuth();

    expect(optionsOf(auth).rateLimit?.enabled).toBeUndefined();
    expect((await auth.$context).rateLimit.enabled).toBe(false);
  });
});

describe("auth rate limit without REDIS_URL", () => {
  afterEach(() => {
    vi.doUnmock("ioredis");
    vi.unstubAllEnvs();
  });

  it.each(["", "   "])(
    "REDIS_URL=%j loads auth without importing ioredis and without secondaryStorage",
    async (value) => {
      vi.stubEnv("REDIS_URL", value);
      vi.doMock("ioredis", () => {
        throw new Error("ioredis must not be imported without REDIS_URL");
      });

      const auth = await loadAuth();

      expect(optionsOf(auth).secondaryStorage).toBeUndefined();
      expect("secondaryStorage" in optionsOf(auth)).toBe(false);
    },
  );
});
