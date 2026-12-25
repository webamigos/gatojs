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
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});

import { prisma } from "@/shared/lib/prisma";
import { connectApp } from "./connected-app-fixture";
import { ANNA, seedWorld, signedIn, type World } from "./consent-world-fixture";
import {
  refresh,
  registeredClientId,
  RESOURCE,
  token,
  type TokenAnswer,
} from "./oauth-flow-fixture";

const REFUSED = {
  error: "invalid_grant",
  error_description: "invalid refresh token",
};

let world: World;
let clientId: string;
let connected: TokenAnswer;

async function rotate(refreshToken: string): Promise<string> {
  const response = await refresh(clientId, refreshToken);
  expect(response.status).toBe(200);
  const answer = (await response.json()) as TokenAnswer;
  expect(answer.access_token.split(".")).toHaveLength(3);
  return answer.refresh_token;
}

const CASES: [string, () => Promise<[client: string, token: string]>][] = [
  [
    "whose row is gone",
    async () => {
      await prisma.oauthRefreshToken.deleteMany();
      return [clientId, connected.refresh_token];
    },
  ],
  [
    "that was never issued",
    async () => [clientId, "qWcVbNmAsDfGhJkLpOiUyTrEwQzXcVbN"],
  ],
  [
    "of an ended connection",
    async () => {
      await prisma.oauthConsent.deleteMany();
      return [clientId, connected.refresh_token];
    },
  ],
  [
    "that was already used",
    async () => {
      await rotate(connected.refresh_token);
      return [clientId, connected.refresh_token];
    },
  ],
  [
    "of another app",
    async () => [await registeredClientId(), connected.refresh_token],
  ],
];

beforeEach(async () => {
  world = await seedWorld();
  clientId = await registeredClientId();
  connected = await connectApp(await signedIn(ANNA), clientId, world.alfaId);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a refresh with a token", () => {
  it.each(CASES)(
    "%s gives no tokens, and the answer does not say why",
    async (_label, present) => {
      const [client, presented] = await present();
      const storedBefore = await prisma.oauthRefreshToken.count();

      const response = await refresh(client, presented);

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(REFUSED);
      expect(await prisma.oauthRefreshToken.count()).toBeLessThanOrEqual(
        storedBefore,
      );
    },
  );

  it("works again and again with the newest one", async () => {
    const second = await rotate(connected.refresh_token);
    const third = await rotate(second);
    const fourth = await rotate(third);

    expect(new Set([connected.refresh_token, second, third, fourth]).size).toBe(
      4,
    );
  });

  it("ends the newest one too after an old one is used again", async () => {
    const second = await rotate(connected.refresh_token);

    await refresh(clientId, connected.refresh_token);

    const response = await refresh(clientId, second);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("left out is still an invalid request, not a refused token", async () => {
    const response = await token({
      grant_type: "refresh_token",
      client_id: clientId,
      resource: RESOURCE,
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_request" });
  });
});
