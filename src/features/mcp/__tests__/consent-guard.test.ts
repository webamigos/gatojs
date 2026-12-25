import { runWithRequestState } from "@better-auth/core/context";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { emitted } = vi.hoisted(() => ({ emitted: [] as unknown[] }));

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", async () => {
  const { flowPrisma } = await import("./connect-flow-fixture");
  return { prisma: flowPrisma };
});
vi.mock("@better-auth/oauth-provider", async (importOriginal) => {
  const { flowState } = await import("./connect-flow-fixture");
  return { ...(await importOriginal<object>()), ...flowState };
});
vi.mock("@/shared/lib/events/emit-event", () => ({
  emitEvent: async (_origin: unknown, name: unknown, payload: unknown) => {
    emitted.push([name, payload]);
  },
}));

import {
  announceConnection,
  approveConsent,
  type ConsentAnswer,
} from "../services/consent-guard";
import {
  ALFA_ID,
  BETA_ID,
  flow,
  membershipIn,
  resetFlow,
  SESSION_ID,
  USER_ID,
} from "./connect-flow-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const TEN_MINUTES_AGO = new Date("2027-01-15T09:50:00.000Z");
const OVER_TEN_MINUTES_AGO = new Date("2027-01-15T09:49:59.999Z");
const CODE_ADDRESS = "https://client.example/cb?code=code-1";

const REFUSED = {
  status: "FORBIDDEN",
  body: {
    code: "MCP_CONNECT_REFUSED",
    message: "You cannot connect AI apps in this organization",
  },
};
const EXPIRED = {
  status: "FORBIDDEN",
  body: {
    code: "MCP_CONNECT_EXPIRED",
    message: "The chosen organization expired, start the connection again",
  },
};
const YES = { accept: true, organization_id: ALFA_ID };

async function answered(
  answer: ConsentAnswer,
  returned: unknown = { url: CODE_ADDRESS },
  sessionId = SESSION_ID,
): Promise<void> {
  await runWithRequestState(new WeakMap(), async () => {
    await approveConsent(answer, { sessionId, userId: USER_ID });
    await announceConnection("/oauth2/consent", returned);
  });
}

function announced(scopes: string[], clientId = "client-1") {
  return [
    [
      "mcp.connected",
      { userId: USER_ID, clientId, clientName: "Claude", scopes },
    ],
  ];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  resetFlow();
  emitted.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a consent a person gives", () => {
  it("connects the app with the scopes of its request", async () => {
    await answered(YES);

    expect(emitted).toEqual(announced(["mcp:read", "offline_access"]));
  });

  it("connects the app with the scopes of the answer when it names them", async () => {
    await answered({ ...YES, scope: "mcp:read" });

    expect(emitted).toEqual(announced(["mcp:read"]));
  });

  it("is accepted up to ten minutes after the organization was chosen", async () => {
    flow.selection = { organizationId: ALFA_ID, createdAt: TEN_MINUTES_AGO };

    await answered(YES);

    expect(emitted).toEqual(announced(["mcp:read", "offline_access"]));
  });

  it("is refused as expired when the organization was chosen longer ago", async () => {
    flow.selection = {
      organizationId: ALFA_ID,
      createdAt: OVER_TEN_MINUTES_AGO,
    };

    await expect(answered(YES)).rejects.toMatchObject(EXPIRED);
  });

  it.each<[string, () => void]>([
    [
      "there is no OAuth request",
      () => {
        flow.state = null;
      },
    ],
    [
      "the request was not cleared for a session",
      () => {
        flow.state = { query: flow.state?.query ?? "" };
      },
    ],
    [
      "the person belongs to no organization",
      () => {
        flow.memberships = [];
      },
    ],
    [
      "nothing was chosen among two organizations",
      () => {
        flow.memberships = [membershipIn(ALFA_ID), membershipIn(BETA_ID)];
      },
    ],
    [
      "another organization was chosen",
      () => {
        flow.memberships = [membershipIn(ALFA_ID), membershipIn(BETA_ID)];
        flow.selection = { organizationId: BETA_ID, createdAt: NOW };
      },
    ],
    [
      "the account is suspended",
      () => {
        flow.memberships = [membershipIn(ALFA_ID, { banned: true })];
      },
    ],
  ])("is refused when %s", async (_label, change) => {
    change();

    await expect(answered(YES)).rejects.toMatchObject(REFUSED);
    expect(emitted).toEqual([]);
  });

  it("is refused in another session than the one of the request", async () => {
    await expect(
      answered(YES, { url: CODE_ADDRESS }, "another-session"),
    ).rejects.toMatchObject(REFUSED);
  });
});

describe("a consent that ends without a connection", () => {
  it.each([false, undefined, "true", 1])(
    "announces nothing for the answer %j",
    async (accept) => {
      await answered({ accept, organization_id: ALFA_ID });

      expect(emitted).toEqual([]);
    },
  );

  it.each([
    ["an address without a code", { url: "https://client.example/cb?error=x" }],
    ["an address nobody can read", { url: "code" }],
    ["an address that is not text", { url: new URL(CODE_ADDRESS) }],
    ["no address", {}],
    ["null", null],
    ["nothing", undefined],
  ])("announces nothing when the library returns %s", async (_label, value) => {
    await runWithRequestState(new WeakMap(), async () => {
      await approveConsent(YES, { sessionId: SESSION_ID, userId: USER_ID });
      await announceConnection("/oauth2/consent", value);
    });

    expect(emitted).toEqual([]);
  });
});
