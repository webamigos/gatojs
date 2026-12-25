import { beforeEach, describe, expect, it, vi } from "vitest";

const { evalMock } = vi.hoisted(() => ({ evalMock: vi.fn() }));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme", slug: "acme" },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: async () => ({ eval: evalMock }),
}));

import { consumePolicies } from "../consume-policies";

const DEFAULT = { name: "default", max: 2 };

let counters: Map<string, number>;

beforeEach(() => {
  counters = new Map();
  evalMock.mockReset().mockImplementation(async (_script, _keys, key) => {
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    return [count, 60_000];
  });
});

describe("consumePolicies", () => {
  it("counts an API key under the key it always had", async () => {
    await consumePolicies("api_key", "key-1", DEFAULT, {
      module: "invoices",
      limits: [{ name: "export", max: 5 }],
    });

    expect([...counters.keys()]).toEqual([
      "gato:rate-limit:acme:credential:api_key:key-1:default",
      "gato:rate-limit:acme:credential:api_key:key-1:invoices:export",
    ]);
  });

  it("counts another type of credential with the same id on its own", async () => {
    await consumePolicies("api_key", "same", DEFAULT);
    await consumePolicies("api_key", "same", DEFAULT);

    expect(await consumePolicies("oauth_client", "same", DEFAULT)).toEqual({
      quotas: [{ name: "default", max: 2, remaining: 1, resetSeconds: 60 }],
      retryAfterSeconds: null,
    });
    expect([...counters.entries()]).toEqual([
      ["gato:rate-limit:acme:credential:api_key:same:default", 2],
      ["gato:rate-limit:acme:credential:oauth_client:same:default", 1],
    ]);
  });

  it("stops at the first policy that is over its limit", async () => {
    const limits = {
      module: "invoices",
      limits: [
        { name: "export", max: 1 },
        { name: "bulk", max: 9 },
      ],
    };
    await consumePolicies("api_key", "key-1", DEFAULT, limits);

    expect(await consumePolicies("api_key", "key-1", DEFAULT, limits)).toEqual({
      quotas: [
        { name: "default", max: 2, remaining: 0, resetSeconds: 60 },
        { name: "export", max: 1, remaining: 0, resetSeconds: 60 },
      ],
      retryAfterSeconds: 60,
    });
    expect(
      counters.get(
        "gato:rate-limit:acme:credential:api_key:key-1:invoices:bulk",
      ),
    ).toBe(1);
  });
});
