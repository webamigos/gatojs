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

import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { seenCalls } from "./mcp-probe-fixture";
import {
  callMcp,
  CHALLENGE_OF_A_BAD_TOKEN,
  expectUnauthorized,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import {
  headerOf,
  storeSecondSigningKey,
  tokenFor,
  tokenOfAnotherKey,
  type Holder,
  type StoredKey,
} from "./mcp-token-fixture";
import {
  clearOauthTables,
  registeredClientId,
  rowsOf,
  storeConsent,
} from "./oauth-flow-fixture";

let secondKey: StoredKey;
let holder: Holder;
let logs: LogCapture;

beforeAll(async () => {
  await clearOauthTables();
  await tokenFor({ userId: "a", clientId: "b", organizationId: "c" });
  secondKey = await storeSecondSigningKey();
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  const world = await seedWorldOfTheEndpoint();
  holder = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(holder);
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await clearOauthTables();
  await prisma.$disconnect();
});

describe("while two signing keys exist", () => {
  it("a token that names its key works", async () => {
    const keys = await rowsOf("jwks");
    const ofTheSecondKey = keys.find(
      ({ privateKey }) => privateKey === "unused",
    );
    expect(keys).toHaveLength(2);

    const answers = [
      await callMcp({ token: await tokenFor(holder) }),
      await callMcp({
        token: secondKey.token(holder, { kid: ofTheSecondKey?.id }),
      }),
    ];

    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  });

  it.each<[string, Record<string, unknown>]>([
    ["no key", {}],
    ["an unknown key", { kid: "0190a000-0000-4000-8000-0000000000ff" }],
    ["an empty key", { kid: "" }],
    ["a key that is null", { kid: null }],
    ["a key that is a number", { kid: 7 }],
  ])(
    "a token that names %s gets the same 401 as every other bad token",
    async (_name, header) => {
      for (const token of [
        secondKey.token(holder, header),
        tokenOfAnotherKey(holder, header.kid),
      ]) {
        await expectUnauthorized(
          await callMcp({ token }),
          CHALLENGE_OF_A_BAD_TOKEN,
        );
      }
      expect(seenCalls).toEqual([]);
      expect(logs.records.filter(({ level }) => level === "error")).toEqual([]);
    },
  );

  it.each<[string, string, Record<string, unknown>]>([
    ["no key", "198.51.100.40", {}],
    ["an unknown key", "198.51.100.41", { kid: "another" }],
  ])(
    "60 tokens that name %s use up the minute of the address",
    async (_name, address, header) => {
      const bad = secondKey.token(holder, header);
      const statuses: number[] = [];
      for (let call = 0; call < 60; call += 1) {
        statuses.push((await callMcp({ address, token: bad })).status);
      }
      expect(statuses).toEqual(new Array<number>(60).fill(401));

      expect((await callMcp({ address, token: bad })).status).toBe(429);
    },
  );

  it("a token without a key does not stop the ones that name it", async () => {
    const token = await tokenFor(holder);
    expect(headerOf(token).kid).toBeTypeOf("string");
    await callMcp({ token: secondKey.token(holder, {}) });

    expect((await callMcp({ token })).status).toBe(200);
  });
});
