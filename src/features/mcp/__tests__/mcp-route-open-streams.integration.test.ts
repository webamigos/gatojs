import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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
import { rpcAnswerOf, sendRpc } from "./mcp-client-fixture";
import {
  callMcp,
  CHALLENGE_WITHOUT_TOKEN,
  expectForbidden,
  expectUnauthorized,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import { tokenFor, type Holder } from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const METHOD_NOT_FOUND = {
  jsonrpc: "2.0",
  id: 7,
  error: { code: -32601, message: "Method not found" },
};

const EVERY_CHANGE = {
  notifications: {
    toolsListChanged: true,
    promptsListChanged: true,
    resourcesListChanged: true,
    resourceSubscriptions: ["file:///a"],
  },
};

let holder: Holder;
let token: string;

beforeEach(async () => {
  const world = await seedWorldOfTheEndpoint();
  holder = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(holder);
  token = await tokenFor(holder);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a method that would keep the answer open after the access check", () => {
  it.each<[string, Record<string, unknown>]>([
    ["subscriptions/listen", EVERY_CHANGE],
    ["subscriptions/listen", { notifications: {} }],
    ["subscriptions/listen", {}],
    ["resources/subscribe", { uri: "file:///a" }],
    ["no-such/method", {}],
  ])(
    "%s with %j gets the answer of a method that does not exist",
    async (method, params) => {
      const response = await sendRpc("2026-07-28", method, params, { token });

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toMatch(
        /^application\/json/,
      );
      expect(await response.json()).toEqual(METHOD_NOT_FOUND);
    },
  );

  it.each(["subscriptions/listen", "resources/subscribe", "logging/setLevel"])(
    "%s ends at once for an old client too",
    async (method) => {
      const response = await sendRpc(
        "2025-06-18",
        method,
        { ...EVERY_CHANGE, uri: "file:///a", level: "debug" },
        { token },
      );

      expect(await rpcAnswerOf(response)).toEqual(METHOD_NOT_FOUND);
    },
  );

  it.each<[string, Record<string, unknown>, unknown]>([
    ["a text", { id: "listen-1" }, "listen-1"],
    ["zero", { id: 0 }, 0],
    ["an object", { id: { a: 1 } }, null],
    ["a list", { id: [7] }, null],
    ["true", { id: true }, null],
    ["nothing", {}, null],
  ])(
    "is refused with the id of the request when that is %s, else with null",
    async (_name, sent, id) => {
      const response = await callMcp({
        token,
        headers: { "mcp-method": "subscriptions/listen", "mcp-name": "" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "subscriptions/listen",
          ...sent,
        }),
      });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ ...METHOD_NOT_FOUND, id });
    },
  );

  it("tells nothing to a caller without a token or without a grant", async () => {
    await expectUnauthorized(
      await sendRpc("2026-07-28", "subscriptions/listen", EVERY_CHANGE, {}),
      CHALLENGE_WITHOUT_TOKEN,
    );
    await prisma.oauthConsent.deleteMany({
      where: { clientId: holder.clientId },
    });
    await expectForbidden(
      await sendRpc("2026-07-28", "subscriptions/listen", EVERY_CHANGE, {
        token,
      }),
    );
  });

  it("counts toward the limit of the connection", async () => {
    await sendRpc("2026-07-28", "subscriptions/listen", EVERY_CHANGE, {
      token,
    });

    const next = await callMcp({ token });

    expect(next.headers.get("ratelimit")).toBe('"default";a=118;w=60');
  });
});
