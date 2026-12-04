import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { probeJobsRedis } from "../jobs-probe.js";

type CreateClient = NonNullable<
  Parameters<typeof probeJobsRedis>[0]["createClient"]
>;
type Client = Awaited<ReturnType<CreateClient>>;

const PAGE_SIZE = 100;

function matchingKeys(keys: string[], pattern: string): string[] {
  const prefix = pattern.slice(0, -1);
  return keys.filter((key) => key.startsWith(prefix));
}

function fakeClient(
  store: Record<string, string | null>,
  overrides: Record<string, unknown> = {},
) {
  const keys = Object.keys(store);
  const disconnect = vi.fn();
  const mget = vi.fn(async (...args: unknown[]) => {
    const requested = args.flat() as string[];
    if (requested.length === 0) {
      throw new Error("ERR wrong number of arguments for 'mget' command");
    }
    return requested.map((key) => store[key] ?? null);
  });
  const patterns: string[] = [];
  const scan = vi.fn(async (cursor: string, ...args: unknown[]) => {
    const matchAt = args.indexOf("MATCH");
    const pattern = String(args[matchAt + 1]);
    patterns.push(pattern);
    const all = matchingKeys(keys, pattern);
    const start = Number(cursor);
    const page = all.slice(start, start + PAGE_SIZE);
    const next =
      start + PAGE_SIZE >= all.length ? "0" : String(start + PAGE_SIZE);
    return [next, page] as [string, string[]];
  });
  const client = { scan, mget, disconnect, ...overrides } as unknown as Client;
  return { client, scan, mget, disconnect, patterns };
}

function options(client: Client, extra: Record<string, unknown> = {}) {
  return {
    projectDir: "/nonexistent-project",
    redisUrl: "redis://localhost:6379",
    prefix: "app",
    now: 1_000_000,
    createClient: async () => client,
    ...extra,
  };
}

afterEach(async () => {
  await removeTempDirs();
});

describe("probeJobsRedis", () => {
  it("keeps digits-only values as heartbeats and drops other and missing values", async () => {
    const { client } = fakeClient({
      "app:workers:a-1": "1000",
      "app:workers:a-2": "abc",
      "app:workers:a-3": null,
    });

    await expect(probeJobsRedis(options(client))).resolves.toEqual({
      status: "ok",
      heartbeats: [{ id: "a-1", lastBeatAt: 1000 }],
    });
  });

  it.each(["", "12abc", "-5", "1.5", " 7", "0x10", "1e3"])(
    "rejects the non-digit value %j",
    async (value) => {
      const { client } = fakeClient({ "app:workers:w": value });

      await expect(probeJobsRedis(options(client))).resolves.toEqual({
        status: "ok",
        heartbeats: [],
      });
    },
  );

  it("accepts a 13-digit epoch millisecond value", async () => {
    const { client } = fakeClient({ "app:workers:w": "1764800000000" });

    await expect(probeJobsRedis(options(client))).resolves.toEqual({
      status: "ok",
      heartbeats: [{ id: "w", lastBeatAt: 1_764_800_000_000 }],
    });
  });

  it("scans only keys under the given prefix", async () => {
    const { client, patterns } = fakeClient({
      "app:workers:mine": "5",
      "other:workers:theirs": "6",
      "app:other:x": "7",
    });

    const result = await probeJobsRedis(options(client));

    expect(patterns[0]).toBe("app:workers:*");
    expect(result).toEqual({
      status: "ok",
      heartbeats: [{ id: "mine", lastBeatAt: 5 }],
    });
  });

  it("keeps colons inside a worker id", async () => {
    const { client } = fakeClient({ "app:workers:host:42": "9" });

    await expect(probeJobsRedis(options(client))).resolves.toEqual({
      status: "ok",
      heartbeats: [{ id: "host:42", lastBeatAt: 9 }],
    });
  });

  it("follows SCAN pages until the cursor returns to 0 and reads all 350 keys", async () => {
    const store: Record<string, string> = {};
    for (let index = 0; index < 350; index += 1) {
      store[`app:workers:w-${index}`] = String(index + 1);
    }
    const { client, scan } = fakeClient(store);

    const result = await probeJobsRedis(options(client));

    expect(scan.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.heartbeats).toHaveLength(350);
      expect(
        result.heartbeats.map((entry: { id: string }) => entry.id).sort(),
      ).toContain("w-349");
    }
  });

  it("keeps scanning after a page with no keys and a non-zero cursor", async () => {
    const pages: Record<string, [string, string[]]> = {
      "0": ["7", []],
      "7": ["9", ["app:workers:late"]],
      "9": ["0", []],
    };
    const { client } = fakeClient(
      { "app:workers:late": "42" },
      {
        scan: vi.fn(async (cursor: string) => pages[cursor]),
      },
    );

    await expect(probeJobsRedis(options(client))).resolves.toEqual({
      status: "ok",
      heartbeats: [{ id: "late", lastBeatAt: 42 }],
    });
  });

  it("returns ok with no heartbeats when nothing matches", async () => {
    const { client } = fakeClient({});

    await expect(probeJobsRedis(options(client))).resolves.toEqual({
      status: "ok",
      heartbeats: [],
    });
  });

  it("disconnects after a successful probe", async () => {
    const { client, disconnect } = fakeClient({ "app:workers:a": "1" });

    await probeJobsRedis(options(client));

    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("disconnects and reports unreachable when SCAN fails", async () => {
    const { client, disconnect } = fakeClient(
      {},
      {
        scan: vi.fn(async () => {
          throw new Error("NOAUTH Authentication required");
        }),
      },
    );

    await expect(probeJobsRedis(options(client))).resolves.toEqual({
      status: "unreachable",
      reason: "NOAUTH Authentication required",
    });
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("disconnects and reports unreachable when MGET fails", async () => {
    const { client, disconnect } = fakeClient(
      { "app:workers:a": "1" },
      {
        mget: vi.fn(async () => {
          throw new Error("READONLY");
        }),
      },
    );

    await expect(probeJobsRedis(options(client))).resolves.toEqual({
      status: "unreachable",
      reason: "READONLY",
    });
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("reports unreachable when the client cannot be created", async () => {
    await expect(
      probeJobsRedis({
        ...options(fakeClient({}).client),
        createClient: async () => {
          throw new Error("connect ECONNREFUSED");
        },
      }),
    ).resolves.toEqual({
      status: "unreachable",
      reason: "connect ECONNREFUSED",
    });
  });

  it("does not throw when the client creation rejects with a plain string", async () => {
    await expect(
      probeJobsRedis({
        ...options(fakeClient({}).client),
        createClient: () => Promise.reject("nope"),
      }),
    ).resolves.toEqual({ status: "unreachable", reason: "nope" });
  });

  it("cuts a 500 character reason to 200 characters", async () => {
    const result = await probeJobsRedis({
      ...options(fakeClient({}).client),
      createClient: async () => {
        throw new Error("x".repeat(500));
      },
    });

    expect(result).toEqual({
      status: "unreachable",
      reason: "x".repeat(200),
    });
  });

  it("keeps a 200 character reason whole", async () => {
    const result = await probeJobsRedis({
      ...options(fakeClient({}).client),
      createClient: async () => {
        throw new Error("y".repeat(200));
      },
    });

    expect(result).toEqual({
      status: "unreachable",
      reason: "y".repeat(200),
    });
  });

  it("passes the URL and the password to createClient", async () => {
    const { client } = fakeClient({});
    const createClient = vi.fn(async () => client);

    await probeJobsRedis(
      options(client, {
        redisUrl: "redis://cache.internal:6380/2",
        password: "pw",
        createClient,
      }),
    );

    expect(createClient).toHaveBeenCalledWith(
      "redis://cache.internal:6380/2",
      "pw",
    );
  });

  it("reports that ioredis is not installed when the project has none", async () => {
    const projectDir = await makeTempDir("gato-jobs-probe-");
    await writeFile(
      join(projectDir, "package.json"),
      JSON.stringify({ name: "app", private: true }),
    );

    await expect(
      probeJobsRedis({
        projectDir,
        redisUrl: "redis://localhost:6379",
        prefix: "app",
        now: 1_000_000,
      }),
    ).resolves.toEqual({
      status: "unreachable",
      reason: "ioredis is not installed in the project",
    });
  });
});
