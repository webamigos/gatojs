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

type Endpoint = typeof import("@/features/mcp/services/endpoint");
type SharedLimiter = typeof import("@/shared/lib/rate-limit/shared-limiter");
type LimiterOptions = Parameters<SharedLimiter["createSharedLimiter"]>[0];

const { endpointOfCall, PATIENT_WAIT_MS } = vi.hoisted(() => {
  process.env.MCP_RATE_LIMIT_PER_MINUTE = "10";
  return {
    endpointOfCall: new WeakMap<Request, Endpoint>(),
    PATIENT_WAIT_MS: 15_000,
  };
});
// WHY: the route imports the endpoint at every call, from the registry of the copy that was
// started last. This sends a call to the endpoint loaded with the copy that received it.
vi.mock("@/features/mcp/services/endpoint", () => {
  const endpointOf = (request: Request): Endpoint => {
    const endpoint = endpointOfCall.get(request);
    if (endpoint === undefined) {
      throw new Error("a call was not sent to a started copy");
    }
    return endpoint;
  };
  return {
    answerCall: (...call: Parameters<Endpoint["answerCall"]>) =>
      endpointOf(call[0]).answerCall(...call),
  };
});
// WHY: after 100 ms without an answer of Redis the app counts in its own memory. On a busy
// machine that hides whether the count is shared, so these cases wait longer.
vi.mock(
  "@/shared/lib/rate-limit/shared-limiter",
  async (importOriginal: () => Promise<SharedLimiter>) => {
    const { createSharedLimiter } = await importOriginal();
    return {
      createSharedLimiter: (options: LimiterOptions) =>
        createSharedLimiter({ ...options, waitMs: PATIENT_WAIT_MS }),
    };
  },
);
vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "MCP limits test", slug: "mcp-limits-test" },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/features/mcp/services/server-factory", async () => {
  const { createProbeServer } = await import("./mcp-probe-fixture");
  return { createMcpServer: createProbeServer };
});

import { prisma } from "@/shared/lib/prisma";
import { seedWorld } from "./consent-world-fixture";
import { loadRoute, requestTo, type CallOptions } from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const REDIS_URL = process.env.INTEGRATION_REDIS_URL ?? "";
const KEYS_OF_THIS_TEST = "gato:rate-limit:mcp-limits-test:*";

type AppCopy = Awaited<ReturnType<typeof importApp>>;

let redis: Redis;
let copies: AppCopy[] = [];

async function importApp() {
  const [route, endpoint, redisClient, database] = [
    await loadRoute(),
    await vi.importActual<Endpoint>("@/features/mcp/services/endpoint"),
    await import("@/shared/lib/redis/client"),
    await import("@/shared/lib/prisma"),
  ];
  return {
    ...redisClient,
    prisma: database.prisma,
    call(options: CallOptions): Promise<Response> {
      const request = requestTo("POST", options);
      endpointOfCall.set(request, endpoint);
      return route.POST(request);
    },
  };
}

// WHY: two processes share no globalThis, so each copy gets its own names for the shared
// state and its own Prisma client. A name is used once: its limiter keeps its Redis client.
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
    const client = await copy.getRedisClient();
    if (client === null) {
      throw new Error("a copy of the app has no Redis");
    }
    client.options.commandTimeout = PATIENT_WAIT_MS;
    await client.ping();
    return copy;
  } finally {
    renamed.mockRestore();
  }
}

// WHY: a failed call is counted after the check of its address, so with all calls at once more
// than 60 would pass the check. In pairs the count is exact.
async function statusesOfPairs(
  instances: AppCopy[],
  pairs: number,
  options: CallOptions,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let pair = 0; pair < pairs; pair += 1) {
    const answers = await Promise.all(
      instances.map((instance) => instance.call(options)),
    );
    statuses.push(...answers.map(({ status }) => status));
  }
  return statuses;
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

beforeEach(removeCounters);

afterEach(async () => {
  for (const copy of copies) {
    (await copy.getRedisClient())?.disconnect();
    await copy.prisma.$disconnect();
  }
  copies = [];
  await removeCounters();
});

afterAll(async () => {
  await redis.quit();
  await prisma.$disconnect();
});

describe.skipIf(!REDIS_URL)("two instances with one Redis", () => {
  it("accept exactly 10 of 40 calls", async () => {
    const world = await seedWorld();
    const holder = {
      userId: world.basiaId,
      clientId: await registeredClientId(),
      organizationId: world.alfaId,
    };
    await storeConsent(holder);
    const token = await tokenFor(holder);
    const first = await startProcess("first");
    const second = await startProcess("second");

    const statuses = await statusesOfPairs([first, second], 20, { token });

    expect(statuses.filter((status) => status === 200)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(30);
    expect(await redis.keys(KEYS_OF_THIS_TEST)).toContain(
      `gato:rate-limit:mcp-limits-test:credential:oauth_client:${holder.clientId}:${holder.userId}:${holder.organizationId}:default`,
    );
  });

  it("share the count of calls without a valid token", async () => {
    const address = "198.51.100.30";
    const third = await startProcess("third");
    const fourth = await startProcess("fourth");

    expect(await statusesOfPairs([third, fourth], 30, { address })).toEqual(
      new Array<number>(60).fill(401),
    );
    expect((await fourth.call({ address })).status).toBe(429);
    expect(await redis.keys(KEYS_OF_THIS_TEST)).toEqual([
      "gato:rate-limit:mcp-limits-test:address:198.51.100.30:mcp-failures",
    ]);
  });
});
