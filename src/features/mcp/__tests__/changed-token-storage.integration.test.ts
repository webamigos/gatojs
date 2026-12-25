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
vi.mock("@better-auth/mcp", async (importOriginal) => {
  const library = await importOriginal<typeof import("@better-auth/mcp")>();
  return {
    ...library,
    mcp: (options: Parameters<typeof library.mcp>[0]) =>
      library.mcp({
        ...options,
        storeTokens: { hash: async (value) => `project:${value}` },
      }),
  };
});

import { prisma } from "@/shared/lib/prisma";
import { connectApp } from "./connected-app-fixture";
import { ANNA, seedWorld, signedIn } from "./consent-world-fixture";
import {
  refresh,
  registeredClientId,
  type TokenAnswer,
} from "./oauth-flow-fixture";

let clientId: string;
let connected: TokenAnswer;

beforeEach(async () => {
  const { alfaId } = await seedWorld();
  clientId = await registeredClientId();
  connected = await connectApp(await signedIn(ANNA), clientId, alfaId);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a project that changed how the library stores tokens", () => {
  it("does not refresh a token of an ended connection", async () => {
    const [stored] = await prisma.oauthRefreshToken.findMany();
    expect(stored?.token).toBe(`project:${connected.refresh_token}`);
    await prisma.oauthConsent.deleteMany();

    const response = await refresh(clientId, connected.refresh_token);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "invalid_grant",
      error_description: "invalid refresh token",
    });
    expect(
      await prisma.oauthRefreshToken.findMany({ select: { id: true } }),
    ).toEqual([{ id: stored?.id }]);
  });
});
