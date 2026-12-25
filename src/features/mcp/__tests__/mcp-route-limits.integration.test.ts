import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/features/mcp/services/server-factory", async () => {
  const { createProbeServer } = await import("./mcp-probe-fixture");
  return { createMcpServer: createProbeServer };
});

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs } from "@/test/logs";
import { addMember, type World } from "./consent-world-fixture";
import { seenCalls } from "./mcp-probe-fixture";
import {
  callMcp,
  CHALLENGE_WITHOUT_TOKEN,
  expectForbidden,
  expectUnauthorized,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import { tokenFor, type Holder } from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

let world: World;
let basia: Holder;
let token: string;

async function connected(holder: Holder): Promise<string> {
  await storeConsent(holder);
  return tokenFor(holder);
}

async function statusesOf(
  count: number,
  options: Parameters<typeof callMcp>[0],
): Promise<number[]> {
  const statuses: number[] = [];
  for (let call = 0; call < count; call += 1) {
    statuses.push((await callMcp(options)).status);
  }
  return statuses;
}

function onlyStatus(status: number, count: number): number[] {
  return new Array<number>(count).fill(status);
}

async function expectLimited(response: Response): Promise<void> {
  expect(response.status).toBe(429);
  expect(response.headers.get("retry-after")).toBe("60");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: "rate_limited" });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  world = await seedWorldOfTheEndpoint();
  basia = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  token = await connected(basia);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the limit of one app, user and organization", () => {
  it("answers 120 calls in a minute and refuses number 121", async () => {
    const first = await callMcp({ token, address: "198.51.100.10" });
    expect(first.headers.get("ratelimit-policy")).toBe('"default";q=120;w=60');
    expect(first.headers.get("ratelimit")).toBe('"default";a=119;w=60');
    expect(await statusesOf(119, { token, address: "198.51.100.10" })).toEqual(
      onlyStatus(200, 119),
    );
    seenCalls.length = 0;

    const refused = await callMcp({ token, address: "198.51.100.11" });

    expect(refused.headers.get("ratelimit-policy")).toBe(
      '"default";q=120;w=60',
    );
    expect(refused.headers.get("ratelimit")).toBe('"default";a=0;w=60');
    await expectLimited(refused);
    expect(seenCalls).toEqual([]);

    vi.advanceTimersByTime(60_000);
    expect((await callMcp({ token })).status).toBe(200);
  });

  it("does not count for another organization, app or user", async () => {
    await addMember(world.betaId, world.basiaId, "member");
    const others = [
      { ...basia, organizationId: world.betaId },
      { ...basia, clientId: await registeredClientId() },
      { ...basia, userId: world.annaId },
    ];
    const tokens = await Promise.all(others.map(connected));
    await statusesOf(120, { token });
    expect((await callMcp({ token })).status).toBe(429);

    const answers = await Promise.all(
      tokens.map((other) => callMcp({ token: other })),
    );

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
  });

  it("holds for every token of the connection", async () => {
    await statusesOf(120, { token });

    await expectLimited(
      await callMcp({ token: await tokenFor(basia, { jti: "another" }) }),
    );
  });

  it("counts calls without a grant too", async () => {
    await prisma.oauthConsent.deleteMany({
      where: { clientId: basia.clientId },
    });
    await expectForbidden(await callMcp({ token }));
    await statusesOf(119, { token });

    await expectLimited(await callMcp({ token }));
  });
});

describe("the limit of calls without a valid token from one address", () => {
  it("answers 401 to 60 calls, then 429 to every such call from there for the minute", async () => {
    const address = "198.51.100.20";
    for (let call = 0; call < 30; call += 1) {
      await expectUnauthorized(
        await callMcp({ address }),
        CHALLENGE_WITHOUT_TOKEN,
      );
    }
    expect(await statusesOf(30, { address, token: "wrong" })).toEqual(
      onlyStatus(401, 30),
    );

    await expectLimited(await callMcp({ address }));
    await expectLimited(await callMcp({ address, token: "wrong" }));
    expect(seenCalls).toEqual([]);
    expect((await callMcp({ address: "198.51.100.21" })).status).toBe(401);

    vi.advanceTimersByTime(60_000);
    expect((await callMcp({ address })).status).toBe(401);
  });

  it("answers a valid token from there as usual, however often", async () => {
    const address = "198.51.100.28";
    await statusesOf(60, { address, token: "wrong" });
    await expectLimited(await callMcp({ address, token: "wrong" }));

    expect(await statusesOf(3, { address, token })).toEqual([200, 200, 200]);

    expect(seenCalls).toHaveLength(3);
    await expectLimited(await callMcp({ address, token: "wrong" }));
  });

  it("does not hide the answer to a valid token whose app was disconnected", async () => {
    const address = "198.51.100.29";
    await statusesOf(60, { address });
    await prisma.oauthConsent.deleteMany({
      where: { clientId: basia.clientId },
    });

    await expectForbidden(await callMcp({ address, token }));
  });

  it("does not count a call it refused with 429 again", async () => {
    const address = "198.51.100.31";
    const logs = captureLogs();
    try {
      await statusesOf(60, { address });
      vi.advanceTimersByTime(30_000);
      const refused = [
        await callMcp({ address }),
        await callMcp({ address, token: "wrong" }),
        await callMcp({ address }),
      ];
      expect(refused.map(({ status }) => status)).toEqual([429, 429, 429]);
      expect(refused.map(({ headers }) => headers.get("retry-after"))).toEqual([
        "30",
        "30",
        "30",
      ]);

      vi.advanceTimersByTime(30_000);
      expect((await callMcp({ address })).status).toBe(401);
    } finally {
      logs.restore();
    }

    expect(
      logs.records
        .filter(({ level }) => level === "warn")
        .map(({ attributes }) => attributes),
    ).toEqual([
      { address, reason: "missing", count: 1 },
      { address, reason: "missing", count: 60 },
    ]);
  });

  it("counts tokens without the scope of the tools too", async () => {
    const address = "198.51.100.24";
    const narrow = await tokenFor(basia, { scope: "offline_access" });
    expect(await statusesOf(59, { address, token: narrow })).toEqual(
      onlyStatus(403, 59),
    );
    expect((await callMcp({ address })).status).toBe(401);

    await expectLimited(await callMcp({ address, token: narrow }));
    expect((await callMcp({ address, token })).status).toBe(200);
    expect(
      (await callMcp({ address: "198.51.100.25", token: narrow })).status,
    ).toBe(403);
    expect((await callMcp({ address: "198.51.100.25", token })).status).toBe(
      200,
    );

    vi.advanceTimersByTime(60_000);
    expect((await callMcp({ address, token: narrow })).status).toBe(403);
  });

  it.each([
    ["missing", "198.51.100.26", undefined],
    ["invalid", "198.51.100.27", "wrong"],
  ])("is logged once with the reason %s", async (reason, address, badToken) => {
    const logs = captureLogs();
    try {
      await callMcp({ address, token: badToken });
    } finally {
      logs.restore();
    }

    expect(
      logs.records
        .filter(({ level }) => level === "warn")
        .map(({ message, attributes }) => ({ message, attributes })),
    ).toEqual([
      {
        message: "[MCP] Calls without a valid token",
        attributes: { address, reason, count: 1 },
      },
    ]);
  });

  it("does not exist without a trusted address", async () => {
    const options = auth.options as {
      advanced: { ipAddress?: { disableIpTracking: boolean } };
    };
    options.advanced.ipAddress = { disableIpTracking: true };
    try {
      expect(await statusesOf(61, {})).toEqual(onlyStatus(401, 61));
      expect((await callMcp({ token })).status).toBe(200);
    } finally {
      delete options.advanced.ipAddress;
    }
  });
});
