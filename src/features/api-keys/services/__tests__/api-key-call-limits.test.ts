import { inspect } from "node:util";
import { fc, test } from "@fast-check/vitest";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const {
  mockFindUnique,
  mockUpdate,
  mockEnv,
  mockLogger,
  mockAuth,
  mockGetRedisClient,
  mockEval,
  ENABLED_MODULES,
} = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockUpdate: vi.fn(),
  mockEnv: {
    API_KEY_PEPPER: "p".repeat(32),
    API_RATE_LIMIT_PER_MINUTE: 3,
  },
  mockLogger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  mockAuth: { options: {} as Record<string, unknown> },
  mockGetRedisClient: vi.fn(),
  mockEval: vi.fn(),
  ENABLED_MODULES: [
    { key: "api-keys", nav: [], routePrefixes: ["/api-keys"] },
    { key: "invoices", nav: [], routePrefixes: ["/invoices"] },
  ],
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    apiKey: { findUnique: mockFindUnique, update: mockUpdate },
    apiCallLog: { createMany: async () => ({ count: 1 }) },
  },
}));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: mockGetRedisClient,
}));
vi.mock("@/shared/lib/auth", () => ({ auth: mockAuth }));
vi.mock("@/modules.generated", () => ({ modules: ENABLED_MODULES }));
vi.mock("@/modules.data.generated", () => ({ modules: ENABLED_MODULES }));
vi.mock("../api-scopes", () => ({
  knownApiScopes: () => ["organization:read", "audit:read"],
}));

import {
  clearSharedState,
  loadInNewProcess,
  loadModuleCopy,
} from "./process-copy-fixture";

const KEY_1 = "gato_project_live_abc123DEFsecretTail0001";
const KEY_1_FIRST_24 = "gato_project_live_abc123";
const KEY_1_HASH =
  "1464238955262f8d868015fbaefe416603f2ed9ca37c7a3e514c01678ca7ca04";
const KEY_2 = "gato_project_live_second456TailOfKey0002";
const KEY_2_HASH =
  "0fd54fe2e43138a4ad92244ffe2355e14d205f50854eda9b94246357de7c73ed";
const UNKNOWN_KEY = "gato_project_live_unknown";
const ADDRESS = "203.0.113.7";
const OTHER_ADDRESS = "203.0.113.8";
const START = Date.parse("2026-12-22T12:00:00.000Z");
const YESTERDAY = new Date("2026-12-21T12:00:00.000Z");
const FAILED_CALLS = "[API] Calls without a valid key";
const NO_ADDRESS =
  "[API] No trusted client address, the failure limit per address is off";
const MISSING = { ok: false, status: 401, error: "missing" };
const INVALID = { ok: false, status: 401, error: "invalid" };
const RATE_LIMITED = { ok: false, status: 429, error: "rate_limited" };
const CREDENTIAL_1 = { apiKeyId: "key-1", organizationId: "org-a" };

const load = () => import("../authenticate-api-key");
const loadRoute = async () => (await import("../api-key-route")).apiKeyRoute;

type Service = Awaited<ReturnType<typeof load>>;
type CallOptions = {
  address?: string;
  scope?: string;
};

let service: Service;
let apiKeyRoute: Awaited<ReturnType<typeof loadRoute>>;

function requestOf(key: string | null, address = ADDRESS): Request {
  const headers = new Headers({ "x-forwarded-for": address });
  if (key !== null) {
    headers.set("authorization", `Bearer ${key}`);
  }
  return new Request("http://localhost/api/v1/organization?q=url-secret", {
    headers,
  });
}

function call(key: string | null, address?: string, from: Service = service) {
  return from.authenticateApiKey(requestOf(key, address), "organization:read");
}

function check(key: string | null, options: CallOptions = {}) {
  return service.checkApiKey(
    requestOf(key, options.address),
    options.scope ?? "organization:read",
  );
}

async function exportInvoices({ key = KEY_1, max = 1 } = {}) {
  const route = apiKeyRoute(
    {
      module: "invoices",
      scope: "organization:read",
      operation: "invoices.export",
      limits: [{ name: "export", max }],
    },
    () => new Response("ok"),
  );
  const { status, headers } = await route(requestOf(key));
  return {
    status,
    policy: headers.get("ratelimit-policy"),
    quota: headers.get("ratelimit"),
    retryAfter: headers.get("retry-after"),
  };
}

async function repeat<T>(times: number, run: () => Promise<T>): Promise<T[]> {
  const results: T[] = [];
  for (let index = 0; index < times; index += 1) {
    results.push(await run());
  }
  return results;
}

function distinct(results: unknown[]): unknown[] {
  return [...new Set(results.map((result) => JSON.stringify(result)))].map(
    (text) => JSON.parse(text) as unknown,
  );
}

function at(milliseconds: number): void {
  vi.advanceTimersByTime(START + milliseconds - Date.now());
}

function setClockBackOneHour(): void {
  vi.setSystemTime(Date.now() - 3_600_000);
}

function allLogCalls(): unknown[][] {
  return Object.values(mockLogger).flatMap((level) => level.mock.calls);
}

function linesOf(message: string): unknown[] {
  return allLogCalls()
    .filter(([text]) => text === message)
    .map(([, attributes]) => attributes);
}

function settled(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function storedKey(overrides: Record<string, unknown> = {}) {
  return {
    id: "key-1",
    organizationId: "org-a",
    scopes: ["organization:read"],
    revokedAt: null,
    expiresAt: null,
    ...overrides,
  };
}

function seedKey1(overrides: Record<string, unknown> = {}): void {
  mockFindUnique.mockImplementation(
    async ({ where }: { where: { hashedKey: string } }) => {
      if (where.hashedKey === KEY_1_HASH) {
        return storedKey(overrides);
      }
      return where.hashedKey === KEY_2_HASH ? storedKey({ id: "key-2" }) : null;
    },
  );
}

function useFakeRedis(): void {
  const counts = new Map<string, number>();
  mockEval.mockImplementation(
    async (script: string, _numKeys: number, key: string) => {
      const count = (counts.get(key) ?? 0) + (script.includes("INCR") ? 1 : 0);
      counts.set(key, count);
      return [count, 60_000];
    },
  );
  mockGetRedisClient.mockResolvedValue({ eval: mockEval });
}

function redisKeys(): string[] {
  const keys = mockEval.mock.calls.map((args) => String(args[2]));
  return [...new Set(keys)].sort();
}

function everythingWritten(): string {
  return inspect([allLogCalls(), mockEval.mock.calls], {
    depth: null,
    maxArrayLength: null,
    maxStringLength: null,
  });
}

beforeAll(async () => {
  service = await loadInNewProcess(load);
  apiKeyRoute = await loadRoute();
});

beforeEach(() => {
  clearSharedState();
  vi.useFakeTimers({ toFake: ["Date", "performance"], now: START });
  mockEnv.API_RATE_LIMIT_PER_MINUTE = 3;
  mockAuth.options = {};
  mockFindUnique.mockReset();
  mockUpdate.mockReset().mockResolvedValue({});
  mockGetRedisClient.mockReset().mockResolvedValue(null);
  mockEval.mockReset();
  Object.values(mockLogger).forEach((level) => level.mockReset());
  seedKey1();
});

afterEach(() => {
  vi.useRealTimers();
  clearSharedState();
});

describe("the limit per key", () => {
  it("accepts three calls a minute and answers 429 to the fourth", async () => {
    const results = await repeat(4, () => call(KEY_1));

    expect(results.map((result) => result.ok)).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(results[3]).toEqual(RATE_LIMITED);
  });

  it("returns the context, the key and the quota of an accepted call", async () => {
    expect(await check(KEY_1)).toEqual({
      result: {
        ok: true,
        context: {
          organizationId: "org-a",
          apiKeyId: "key-1",
          scopes: ["organization:read"],
        },
      },
      credential: CREDENTIAL_1,
      quotas: [{ name: "default", max: 3, remaining: 2, resetSeconds: 60 }],
      retryAfterSeconds: null,
    });
  });

  it("says when the window ends and whose key was refused", async () => {
    await repeat(3, () => check(KEY_1));
    at(33_000);

    expect(await check(KEY_1)).toEqual({
      result: RATE_LIMITED,
      credential: CREDENTIAL_1,
      quotas: [{ name: "default", max: 3, remaining: 0, resetSeconds: 27 }],
      retryAfterSeconds: 27,
    });
  });

  it("refuses until 59,999 ms and accepts again at 60,000 ms", async () => {
    await repeat(3, () => call(KEY_1));

    at(59_999);
    expect(await call(KEY_1)).toEqual(RATE_LIMITED);
    at(60_000);
    expect(await call(KEY_1)).toMatchObject({ ok: true });
  });

  it("accepts the 300th call and refuses the 301st with the default limit", async () => {
    mockEnv.API_RATE_LIMIT_PER_MINUTE = 300;
    const results = await repeat(301, () => call(KEY_1));

    expect(results.slice(0, 300).every((result) => result.ok)).toBe(true);
    expect(results[300]).toEqual(RATE_LIMITED);
  });

  it("accepts exactly three of ten parallel calls", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => call(KEY_1)),
    );

    expect(results.filter((result) => result.ok)).toHaveLength(3);
  });

  it.each([
    ["revoked", 401, { revokedAt: YESTERDAY }],
    ["expired", 401, { expiresAt: YESTERDAY }],
    ["scope", 403, { scopes: ["audit:read"] }],
  ])(
    "counts a refusal for %s, so the fourth is 429",
    async (error, status, overrides) => {
      seedKey1(overrides);
      const refused = { ok: false, status, error };

      expect(await repeat(4, () => call(KEY_1))).toEqual([
        refused,
        refused,
        refused,
        RATE_LIMITED,
      ]);
      expect(mockUpdate).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["revoked", { revokedAt: YESTERDAY }],
    ["expired", { expiresAt: YESTERDAY }],
    ["scope", { scopes: ["audit:read"] }],
  ])("names the key of a refusal for %s", async (error, overrides) => {
    seedKey1(overrides);

    expect(await check(KEY_1)).toMatchObject({
      result: { ok: false, error },
      credential: CREDENTIAL_1,
      retryAfterSeconds: null,
    });
  });

  it("returns the quota with a missing scope", async () => {
    seedKey1({ scopes: ["audit:read"] });

    expect((await check(KEY_1)).quotas).toEqual([
      { name: "default", max: 3, remaining: 2, resetSeconds: 60 },
    ]);
  });

  it("counts another key of the same organization on its own", async () => {
    await repeat(4, () => call(KEY_1));

    expect(await call(KEY_2)).toMatchObject({
      ok: true,
      context: { apiKeyId: "key-2", organizationId: "org-a" },
    });
  });

  it("follows the key, not the address", async () => {
    await repeat(3, () => call(KEY_1));

    expect(await call(KEY_1, OTHER_ADDRESS)).toEqual(RATE_LIMITED);
  });
});

describe("more policies", () => {
  it("applies default first, then the extra policy", async () => {
    expect(await exportInvoices()).toEqual({
      status: 200,
      policy: '"default";q=3;w=60, "export";q=1;w=60',
      quota: '"default";a=2;w=60, "export";a=0;w=60',
      retryAfter: null,
    });
    expect(await exportInvoices()).toEqual({
      status: 429,
      policy: '"default";q=3;w=60, "export";q=1;w=60',
      quota: '"default";a=1;w=60, "export";a=0;w=60',
      retryAfter: "60",
    });
  });

  it("takes the retry time from the policy that refused", async () => {
    await check(KEY_1);
    at(30_000);
    await exportInvoices();
    at(40_000);

    expect((await exportInvoices()).retryAfter).toBe("50");
  });

  it("does not count the extra policy when default refuses", async () => {
    await repeat(3, () => check(KEY_1));
    at(30_000);

    expect(await exportInvoices()).toEqual({
      status: 429,
      policy: '"default";q=3;w=60',
      quota: '"default";a=0;w=30',
      retryAfter: "30",
    });

    at(60_000);
    expect((await exportInvoices()).status).toBe(200);
  });

  it("does not let a larger extra policy raise the default", async () => {
    await repeat(3, () => exportInvoices({ max: 100 }));

    expect((await exportInvoices({ max: 100 })).status).toBe(429);
  });

  it("counts the extra policy of another key on its own", async () => {
    await repeat(2, () => exportInvoices());

    expect((await exportInvoices({ key: KEY_2 })).status).toBe(200);
  });
});

describe("the failure limit per address", () => {
  it("answers 401 to 60 unknown keys, then 429 without a query", async () => {
    const results = await repeat(61, () => call(UNKNOWN_KEY));

    expect(distinct(results.slice(0, 60))).toEqual([INVALID]);
    expect(results[60]).toEqual(RATE_LIMITED);
    expect(mockFindUnique).toHaveBeenCalledTimes(60);
  });

  it("refuses a valid key of a blocked address without a query or a key", async () => {
    await repeat(60, () => call(UNKNOWN_KEY));
    at(33_000);

    expect(await check(KEY_1)).toEqual({
      result: RATE_LIMITED,
      credential: null,
      quotas: [],
      retryAfterSeconds: 27,
    });
    expect(mockFindUnique).toHaveBeenCalledTimes(60);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it.each([
    [0, 60],
    [33_000, 27],
    [59_999, 1],
  ])(
    "tells a blocked address at %i ms to retry after %i seconds, with any key",
    async (milliseconds, seconds) => {
      await repeat(60, () => call(UNKNOWN_KEY));
      at(milliseconds);

      for (const key of [KEY_1, UNKNOWN_KEY, null]) {
        expect(await check(key)).toMatchObject({
          result: RATE_LIMITED,
          retryAfterSeconds: seconds,
        });
      }
    },
  );

  it("does not use the quota of the key while the address is blocked", async () => {
    await repeat(60, () => call(UNKNOWN_KEY));
    await repeat(5, () => call(KEY_1));

    expect((await check(KEY_1, { address: OTHER_ADDRESS })).quotas).toEqual([
      { name: "default", max: 3, remaining: 2, resetSeconds: 60 },
    ]);
  });

  it("does not block another address", async () => {
    await repeat(61, () => call(UNKNOWN_KEY));

    expect(await call(KEY_1, OTHER_ADDRESS)).toMatchObject({ ok: true });
  });

  it("ends 60 seconds after the first failure, also when the caller goes on", async () => {
    await repeat(60, () => call(UNKNOWN_KEY));

    at(59_999);
    expect(await call(KEY_1)).toEqual(RATE_LIMITED);
    at(60_000);
    expect(await call(KEY_1)).toMatchObject({ ok: true });
    expect(await call(UNKNOWN_KEY)).toEqual(INVALID);
  });

  it("ends after 60 seconds when the system clock goes back one hour", async () => {
    await repeat(60, () => call(UNKNOWN_KEY));
    setClockBackOneHour();
    expect(await check(KEY_1)).toMatchObject({
      result: RATE_LIMITED,
      retryAfterSeconds: 60,
    });

    vi.advanceTimersByTime(60_000);
    expect(await call(KEY_1)).toMatchObject({ ok: true });
  });

  it("answers 401 to 60 calls without a key, then 429", async () => {
    const results = await repeat(61, () => call(null));

    expect(distinct(results.slice(0, 60))).toEqual([MISSING]);
    expect(results[60]).toEqual(RATE_LIMITED);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("adds missing and unknown keys up in one counter", async () => {
    await repeat(30, () => call(null));
    await repeat(30, () => call(UNKNOWN_KEY));

    expect(await call(KEY_1)).toEqual(RATE_LIMITED);
  });

  it.each([
    ["missing", null, MISSING],
    ["invalid", UNKNOWN_KEY, INVALID],
  ])("names no key and no quota for %s", async (_label, key, result) => {
    expect(await check(key)).toEqual({
      result,
      credential: null,
      quotas: [],
      retryAfterSeconds: null,
    });
  });

  it.each([
    ["revoked", { revokedAt: YESTERDAY }],
    ["expired", { expiresAt: YESTERDAY }],
    ["scope", { scopes: ["audit:read"] }],
  ])("is not used up by 100 refusals for %s", async (error, overrides) => {
    mockEnv.API_RATE_LIMIT_PER_MINUTE = 1000;
    seedKey1(overrides);

    const results = await repeat(100, () => call(KEY_1));

    expect(results.every((item) => !item.ok && item.error === error)).toBe(
      true,
    );
    expect(await call(KEY_2)).toMatchObject({ ok: true });
    expect(linesOf(FAILED_CALLS)).toEqual([]);
  });

  it("is not used up by a key over its limit", async () => {
    await repeat(100, () => call(KEY_1));

    expect(await call(KEY_2)).toMatchObject({ ok: true });
  });

  it("is not used up by a database that fails", async () => {
    mockFindUnique.mockRejectedValue(new Error("database down"));
    for (let index = 0; index < 61; index += 1) {
      await expect(call(KEY_1)).rejects.toThrow("database down");
    }
    seedKey1();

    expect(await call(KEY_1)).toMatchObject({ ok: true });
  });
});

describe("without a trusted address", () => {
  beforeEach(() => {
    mockAuth.options = { advanced: { ipAddress: { disableIpTracking: true } } };
  });

  it.each([
    ["unknown keys", UNKNOWN_KEY, INVALID],
    ["missing keys", null, MISSING],
  ])(
    "answers 401 to 100 %s, warns once and still accepts a valid key",
    async (_label, key, result) => {
      const results = await repeat(100, () => call(key));

      expect(distinct(results)).toEqual([result]);
      expect(await call(KEY_1)).toMatchObject({ ok: true });
      expect(
        mockLogger.warn.mock.calls.filter(([text]) => text === NO_ADDRESS),
      ).toHaveLength(1);
      expect(linesOf(NO_ADDRESS)).toHaveLength(1);
    },
  );

  it("logs the failed calls once a minute, with null instead of the address", async () => {
    await repeat(3, () => call(UNKNOWN_KEY));
    at(59_999);
    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: null, reason: "invalid", count: 1 },
    ]);
    at(60_000);
    await call(UNKNOWN_KEY);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: null, reason: "invalid", count: 1 },
      { address: null, reason: "invalid", count: 3 },
    ]);
  });

  it("logs the failed calls once for two copies of the module", async () => {
    const first = await loadInNewProcess(load);
    const copy = await loadModuleCopy(load);

    await call(UNKNOWN_KEY, ADDRESS, first);
    await call(UNKNOWN_KEY, ADDRESS, copy);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: null, reason: "invalid", count: 1 },
    ]);
  });

  it("still limits the key", async () => {
    await repeat(3, () => call(KEY_1));

    expect(await call(KEY_1)).toEqual(RATE_LIMITED);
  });

  it("warns once for two copies of the module", async () => {
    const first = await loadInNewProcess(load);
    const copy = await loadModuleCopy(load);

    await call(UNKNOWN_KEY, ADDRESS, first);
    await call(UNKNOWN_KEY, ADDRESS, copy);

    expect(linesOf(NO_ADDRESS)).toHaveLength(1);
  });
});

describe("the log line of failed calls", () => {
  it("is written for the first of 25 failures, and after the minute with the rest", async () => {
    await repeat(24, () => call(UNKNOWN_KEY));
    at(59_999);
    await call(UNKNOWN_KEY);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: "203.0.113.7", reason: "invalid", count: 1 },
    ]);

    at(60_000);
    await call(UNKNOWN_KEY);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: "203.0.113.7", reason: "invalid", count: 1 },
      { address: "203.0.113.7", reason: "invalid", count: 25 },
    ]);
  });

  it("starts to count again after each line", async () => {
    await repeat(3, () => call(UNKNOWN_KEY));
    at(60_000);
    await call(UNKNOWN_KEY);
    at(120_000);
    await call(UNKNOWN_KEY);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: "203.0.113.7", reason: "invalid", count: 1 },
      { address: "203.0.113.7", reason: "invalid", count: 3 },
      { address: "203.0.113.7", reason: "invalid", count: 1 },
    ]);
  });

  it("comes after its minute when the system clock goes back one hour", async () => {
    await call(UNKNOWN_KEY);
    setClockBackOneHour();
    vi.advanceTimersByTime(59_999);
    await call(UNKNOWN_KEY);
    expect(linesOf(FAILED_CALLS)).toHaveLength(1);
    vi.advanceTimersByTime(1);
    await call(UNKNOWN_KEY);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: "203.0.113.7", reason: "invalid", count: 1 },
      { address: "203.0.113.7", reason: "invalid", count: 2 },
    ]);
  });

  it("names a missing key", async () => {
    await call(null);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: "203.0.113.7", reason: "missing", count: 1 },
    ]);
  });

  it("is written for each address", async () => {
    await call(UNKNOWN_KEY);
    await call(UNKNOWN_KEY, OTHER_ADDRESS);

    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: "203.0.113.7", reason: "invalid", count: 1 },
      { address: "203.0.113.8", reason: "invalid", count: 1 },
    ]);
  });

  it("is shared by two copies of the module", async () => {
    const first = await loadInNewProcess(load);
    const copy = await loadModuleCopy(load);

    await call(UNKNOWN_KEY, ADDRESS, first);
    await call(UNKNOWN_KEY, ADDRESS, copy);

    expect(linesOf(FAILED_CALLS)).toHaveLength(1);
  });

  it("is not written for accepted calls", async () => {
    await repeat(2, () => call(KEY_1));

    expect(allLogCalls()).toEqual([]);
  });
});

describe("secrets", () => {
  it("never reach the log or Redis, whatever the outcome", async () => {
    useFakeRedis();
    mockEnv.API_RATE_LIMIT_PER_MINUTE = 1000;
    mockUpdate.mockRejectedValue(new Error("write failed"));
    await repeat(4, () => exportInvoices());
    for (const overrides of [
      { revokedAt: YESTERDAY },
      { expiresAt: YESTERDAY },
      { scopes: [] },
    ]) {
      seedKey1(overrides);
      await call(KEY_1);
    }
    mockFindUnique.mockResolvedValue(null);
    await repeat(61, () => call(KEY_1));
    mockAuth.options = { advanced: { ipAddress: { disableIpTracking: true } } };
    await call(KEY_1);
    await settled();
    mockEval.mockRejectedValue(new Error("ECONNREFUSED"));
    await call(KEY_1);

    expect(redisKeys()).toEqual([
      "gato:rate-limit:acme:address:203.0.113.7:api-key-failures",
      "gato:rate-limit:acme:credential:api_key:key-1:default",
      "gato:rate-limit:acme:credential:api_key:key-1:invoices:export",
    ]);
    expect(linesOf(FAILED_CALLS)).toEqual([
      { address: "203.0.113.7", reason: "invalid", count: 1 },
      { address: null, reason: "invalid", count: 1 },
    ]);
    expect(linesOf(NO_ADDRESS)).toHaveLength(1);
    const written = everythingWritten();
    expect(written).toContain("write failed");
    expect(written).not.toContain(KEY_1);
    expect(written).not.toContain(KEY_1_FIRST_24);
    expect(written).not.toContain(KEY_1_HASH);
    expect(written).not.toContain("Bearer");
    expect(written).not.toContain("url-secret");
  });

  let nextAddress = 0;

  test.prop([fc.stringMatching(/^[A-Za-z0-9_-]{16,64}$/)])(
    "of any shape are refused as invalid and written nowhere",
    async (token) => {
      useFakeRedis();
      nextAddress += 1;

      const result = await call(token, `10.2.0.${nextAddress % 250}`);

      expect(result).toEqual(INVALID);
      expect(redisKeys().length).toBeGreaterThan(0);
      expect(everythingWritten()).not.toContain(token);
    },
  );
});

describe("a Redis that fails", () => {
  it("does not stop the calls, and the process counts alone", async () => {
    mockEval.mockRejectedValue(new Error("ECONNREFUSED"));
    mockGetRedisClient.mockResolvedValue({ eval: mockEval });

    const results = await repeat(4, () => call(KEY_1));

    expect(results.slice(0, 3).every((result) => result.ok)).toBe(true);
    expect(results[3]).toEqual(RATE_LIMITED);
  });
});

describe("lastUsedAt", () => {
  it("is written once a minute for a key: at 0 ms, not at 59,999 ms, again at 60,000 ms", async () => {
    await call(KEY_1);
    at(59_999);
    await call(KEY_1);
    await settled();
    expect(mockUpdate.mock.calls).toEqual([
      [
        {
          where: { id: "key-1", organizationId: "org-a" },
          data: { lastUsedAt: new Date("2026-12-22T12:00:00.000Z") },
        },
      ],
    ]);

    at(60_000);
    await call(KEY_1);
    await settled();
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(mockUpdate).toHaveBeenLastCalledWith({
      where: { id: "key-1", organizationId: "org-a" },
      data: { lastUsedAt: new Date("2026-12-22T12:01:00.000Z") },
    });
  });

  it("is written after its minute when the system clock goes back one hour", async () => {
    await call(KEY_1);
    setClockBackOneHour();
    vi.advanceTimersByTime(59_999);
    await call(KEY_1);
    await settled();
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    await call(KEY_1);
    await settled();

    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  it("is written for each key", async () => {
    await call(KEY_1);
    await call(KEY_2);
    await settled();

    expect(
      mockUpdate.mock.calls.map(([args]) => (args as { where: object }).where),
    ).toEqual([
      { id: "key-1", organizationId: "org-a" },
      { id: "key-2", organizationId: "org-a" },
    ]);
  });

  it("is written once for two copies of the module", async () => {
    const first = await loadInNewProcess(load);
    const copy = await loadModuleCopy(load);

    await call(KEY_1, ADDRESS, first);
    await call(KEY_1, ADDRESS, copy);
    await settled();

    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not stop the call when the write fails", async () => {
    mockUpdate.mockRejectedValue(new Error("write failed"));

    expect(await call(KEY_1)).toMatchObject({ ok: true });
    await settled();
    expect(await call(KEY_1)).toMatchObject({ ok: true });
  });

  it("is not written by a call over the limit", async () => {
    seedKey1({ revokedAt: YESTERDAY });
    await repeat(3, () => call(KEY_1));
    seedKey1();
    expect(await call(KEY_1)).toEqual(RATE_LIMITED);
    await settled();

    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
