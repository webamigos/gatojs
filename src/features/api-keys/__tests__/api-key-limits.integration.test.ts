import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

type SharedLimiter = typeof import("@/shared/lib/rate-limit/shared-limiter");
type LimiterOptions = Parameters<SharedLimiter["createSharedLimiter"]>[0];

const PATIENT_WAIT_MS = 15_000;

const { redisWait } = vi.hoisted(() => ({
  redisWait: { ms: undefined as number | undefined },
}));

// WHY: after 100 ms without an answer of Redis the app counts in its own memory. On a busy
// machine that hides whether the count is shared, so the cases that need Redis wait longer.
vi.mock(
  "@/shared/lib/rate-limit/shared-limiter",
  async (importOriginal: () => Promise<SharedLimiter>) => {
    const { createSharedLimiter } = await importOriginal();
    return {
      createSharedLimiter: (options: LimiterOptions) =>
        createSharedLimiter({
          ...options,
          waitMs: redisWait.ms ?? options.waitMs,
        }),
    };
  },
);
vi.mock("@/shared/config/project", () => ({
  project: { name: "Limits test", slug: "api-key-limits-test" },
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const REDIS_URL = process.env.INTEGRATION_REDIS_URL ?? "";
const KEYS_OF_THIS_TEST = "gato:rate-limit:api-key-limits-test:*";
const KEY_A = "gato_project_live_limitsOrgA0001";
const KEY_B = "gato_project_live_limitsOrgB0002";
const RATE_LIMITED = { ok: false, status: 429, error: "rate_limited" };

type AppCopy = Awaited<ReturnType<typeof importApp>>;

let redis: Redis;
let copies: AppCopy[] = [];
let orgA: { id: string };
let orgB: { id: string };
let keyA: { id: string };
let keyB: { id: string };

async function importApp() {
  const [service, route, redisClient, database] = [
    await import("../services/authenticate-api-key"),
    await import("@/app/api/v1/organization/route"),
    await import("@/shared/lib/redis/client"),
    await import("@/shared/lib/prisma"),
  ];
  return { ...service, ...route, ...redisClient, prisma: database.prisma };
}

// WHY: two processes share no globalThis, so each copy gets its own names for the shared
// state and its own Prisma client.
async function startProcess(name: string): Promise<AppCopy> {
  const symbolFor = Symbol.for.bind(Symbol);
  const renamed = vi
    .spyOn(Symbol, "for")
    .mockImplementation((key) =>
      symbolFor(key.startsWith("gatojs.") ? `${name}:${key}` : key),
    );
  Reflect.deleteProperty(globalThis, "prisma");
  Reflect.deleteProperty(globalThis, "authPrisma");
  vi.resetModules();
  try {
    const copy = await importApp();
    copies.push(copy);
    return copy;
  } finally {
    renamed.mockRestore();
  }
}

async function connectPatiently(copy: AppCopy): Promise<void> {
  redisWait.ms = PATIENT_WAIT_MS;
  const client = await copy.getRedisClient();
  if (client === null) {
    throw new Error("a copy of the app has no Redis");
  }
  client.options.commandTimeout = PATIENT_WAIT_MS;
  await client.ping();
}

function requestOf(key: string): Request {
  return new Request("http://localhost/api/v1/organization", {
    headers: {
      authorization: `Bearer ${key}`,
      "x-forwarded-for": "203.0.113.7",
    },
  });
}

function callFrom(copy: AppCopy, times: number) {
  return Array.from({ length: times }, () =>
    copy.authenticateApiKey(requestOf(KEY_A), "organization:read"),
  );
}

async function seedKey(organizationId: string, plaintext: string) {
  return prisma.apiKey.create({
    data: {
      organizationId,
      name: "Key",
      displayPrefix: plaintext.slice(0, 24),
      hashedKey: createHmac("sha256", process.env.API_KEY_PEPPER ?? "")
        .update(plaintext)
        .digest("hex"),
      scopes: ["organization:read"],
    },
    select: { id: true },
  });
}

async function closedPort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

async function removeCounters(): Promise<void> {
  const keys = await redis.keys(KEYS_OF_THIS_TEST);
  if (keys.length > 0) {
    await redis.del(...keys);
  }
}

beforeAll(async () => {
  redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 1 });
  await redis.ping();
});

beforeEach(async () => {
  await removeCounters();
  await resetDatabase();
  const owner = await createUser({ email: "owner@example.test" });
  orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  keyA = await seedKey(orgA.id, KEY_A);
  keyB = await seedKey(orgB.id, KEY_B);
  vi.stubEnv("REDIS_URL", REDIS_URL);
});

afterEach(async () => {
  for (const copy of copies) {
    (await copy.getRedisClient())?.disconnect();
    await copy.prisma.$disconnect();
  }
  copies = [];
  redisWait.ms = undefined;
  vi.unstubAllEnvs();
  await removeCounters();
});

afterAll(async () => {
  await redis.quit();
  await prisma.$disconnect();
});

describe.skipIf(!REDIS_URL)("the limit of a key over two processes", () => {
  it("accepts exactly 10 of 40 parallel calls when they share Redis", async () => {
    vi.stubEnv("API_RATE_LIMIT_PER_MINUTE", "10");
    const first = await startProcess("shared-redis-first");
    const second = await startProcess("shared-redis-second");
    await connectPatiently(first);
    await connectPatiently(second);

    const results = await Promise.all([
      ...callFrom(first, 20),
      ...callFrom(second, 20),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(10);
    expect(results.filter((result) => !result.ok)).toEqual(
      Array.from({ length: 30 }, () => RATE_LIMITED),
    );
    const counter = `gato:rate-limit:api-key-limits-test:credential:api_key:${keyA.id}:default`;
    expect(await redis.keys(KEYS_OF_THIS_TEST)).toEqual([counter]);
    expect(await redis.get(counter)).toBe("40");
    const ttl = await redis.pttl(counter);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60_000);
  });

  it("is counted by each process alone when Redis is stopped", async () => {
    vi.stubEnv("API_RATE_LIMIT_PER_MINUTE", "10");
    const first = await startProcess("stopped-redis-first");
    const second = await startProcess("stopped-redis-second");
    vi.stubEnv("REDIS_URL", `redis://127.0.0.1:${await closedPort()}`);

    const ofFirst = await Promise.all(callFrom(first, 12));
    const ofSecond = await Promise.all(callFrom(second, 12));

    for (const results of [ofFirst, ofSecond]) {
      expect(results.filter((result) => result.ok)).toHaveLength(10);
      expect(results.filter((result) => !result.ok)).toEqual([
        RATE_LIMITED,
        RATE_LIMITED,
      ]);
    }
    expect(await redis.keys(KEYS_OF_THIS_TEST)).toEqual([]);
  });

  it("is 300 without the variable", async () => {
    vi.stubEnv("API_RATE_LIMIT_PER_MINUTE", undefined);
    const app = await startProcess("default-limit");
    vi.stubEnv("REDIS_URL", `redis://127.0.0.1:${await closedPort()}`);

    const accepted = await Promise.all(callFrom(app, 300));

    expect(accepted.every((result) => result.ok)).toBe(true);
    expect(await callFrom(app, 1)[0]).toEqual(RATE_LIMITED);
  });
});

describe.skipIf(!REDIS_URL)("GET /api/v1/organization over the limit", () => {
  it("answers 429 for the key of A and still 200 for the key of B", async () => {
    vi.stubEnv("API_RATE_LIMIT_PER_MINUTE", "3");
    const app = await startProcess("two-keys");
    await connectPatiently(app);
    for (let index = 0; index < 3; index += 1) {
      expect((await app.GET(requestOf(KEY_A))).status).toBe(200);
    }

    const refused = await app.GET(requestOf(KEY_A));
    const other = await app.GET(requestOf(KEY_B));

    expect(refused.status).toBe(429);
    expect(refused.headers.get("cache-control")).toBe("no-store");
    expect(await refused.json()).toEqual({ error: "rate_limited" });
    expect(other.status).toBe(200);
    expect(await other.json()).toEqual({
      id: orgB.id,
      name: "Org B",
      slug: "org-b",
    });
    const counters = "gato:rate-limit:api-key-limits-test:credential:api_key";
    expect(await redis.get(`${counters}:${keyA.id}:default`)).toBe("4");
    expect(await redis.get(`${counters}:${keyB.id}:default`)).toBe("1");
  });
});
