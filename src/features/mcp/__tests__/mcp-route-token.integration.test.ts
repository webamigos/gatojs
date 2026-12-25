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

import { createHash } from "node:crypto";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import type { World } from "./consent-world-fixture";
import { seenCalls } from "./mcp-probe-fixture";
import {
  callMcp,
  CHALLENGE_OF_A_BAD_TOKEN,
  CHALLENGE_WITHOUT_TOKEN,
  expectForbidden,
  expectUnauthorized,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import {
  headerOf,
  secondsNow,
  tokenFor,
  tokenOfAnotherKey,
  unsignedToken,
  type Holder,
} from "./mcp-token-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

let world: World;
let basiaInAlfa: Holder;

beforeEach(async () => {
  world = await seedWorldOfTheEndpoint();
  basiaInAlfa = {
    userId: world.basiaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(basiaInAlfa);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a call with a valid token", () => {
  it("reaches the tool", async () => {
    const response = await callMcp({ token: await tokenFor(basiaInAlfa) });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      result: {
        content: [
          { type: "text", text: `${world.basiaId} in ${world.alfaId}` },
        ],
      },
    });
  });
});

describe("a call without a token", () => {
  it("answers 401 and says where to connect", async () => {
    await expectUnauthorized(await callMcp(), CHALLENGE_WITHOUT_TOKEN);
    expect(seenCalls).toEqual([]);
  });

  it("answers the same when a valid token is only in the address", async () => {
    const token = await tokenFor(basiaInAlfa);

    const response = await callMcp({
      url: `http://localhost:3000/api/mcp?access_token=${token}&token=${token}`,
    });

    await expectUnauthorized(response, CHALLENGE_WITHOUT_TOKEN);
    expect(seenCalls).toEqual([]);
  });

  it("answers the same to the session cookie of a member", async () => {
    const { signedIn, BASIA } = await import("./consent-world-fixture");
    const headers = await (await signedIn(BASIA)).requestHeaders();

    const response = await callMcp({
      headers: { cookie: headers.get("cookie") ?? "" },
    });

    await expectUnauthorized(response, CHALLENGE_WITHOUT_TOKEN);
    expect(seenCalls).toEqual([]);
  });
});

describe("a token that is not valid here", () => {
  it.each([
    ["for another resource", { aud: "https://other.example/api/mcp" }],
    ["for the origin of the app", { aud: "http://localhost:3000" }],
    [
      "for the profile endpoint",
      { aud: "http://localhost:3000/api/auth/oauth2/userinfo" },
    ],
    [
      "for an address that starts like the resource",
      { aud: "http://localhost:3000/api/mcp/other" },
    ],
    ["of another issuer", { iss: "https://other.example/api/auth" }],
    ["without a client", { azp: undefined }],
    [
      "of a browser session",
      {
        aud: "http://localhost:3000",
        azp: undefined,
        scope: undefined,
        org_id: undefined,
      },
    ],
  ])(
    "%s gets the same 401 as every other bad token",
    async (_name, changed) => {
      const token = await tokenFor(basiaInAlfa, changed);

      await expectUnauthorized(
        await callMcp({ token }),
        CHALLENGE_OF_A_BAD_TOKEN,
      );
      expect(seenCalls).toEqual([]);
    },
  );

  it("because it has expired gets the same 401", async () => {
    const now = secondsNow();
    const token = await tokenFor(basiaInAlfa, { iat: now - 901, exp: now - 1 });

    await expectUnauthorized(
      await callMcp({ token }),
      CHALLENGE_OF_A_BAD_TOKEN,
    );
    expect(seenCalls).toEqual([]);
  });

  it("because of its signature gets the same 401", async () => {
    const { kid } = headerOf(await tokenFor(basiaInAlfa));
    const tokens = [
      tokenOfAnotherKey(basiaInAlfa, kid),
      tokenOfAnotherKey(basiaInAlfa, "0190a000-0000-4000-8000-0000000000ff"),
      tokenOfAnotherKey(basiaInAlfa, undefined),
      unsignedToken(basiaInAlfa, kid),
    ];

    for (const token of tokens) {
      await expectUnauthorized(
        await callMcp({ token }),
        CHALLENGE_OF_A_BAD_TOKEN,
      );
    }
    expect(seenCalls).toEqual([]);
  });

  it.each([
    "gato_project_live_abc123DEFsecretTail0001",
    "not-a-token",
    "a.b.c",
    "..",
  ])("such as %s gets the same 401", async (token) => {
    await expectUnauthorized(
      await callMcp({ token }),
      CHALLENGE_OF_A_BAD_TOKEN,
    );
    expect(seenCalls).toEqual([]);
  });

  it("because it is opaque gets the same 401, also when it is stored", async () => {
    const token = "OpaqueTokenOfTheTestAbcdefghijkl";
    const { adapter } = await auth.$context;
    await adapter.create({
      model: "oauthAccessToken",
      data: {
        token: createHash("sha256").update(token).digest("base64url"),
        clientId: basiaInAlfa.clientId,
        userId: basiaInAlfa.userId,
        referenceId: basiaInAlfa.organizationId,
        resources: ["http://localhost:3000/api/mcp"],
        scopes: ["mcp:read"],
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 900_000),
      },
    });

    await expectUnauthorized(
      await callMcp({ token }),
      CHALLENGE_OF_A_BAD_TOKEN,
    );
    expect(seenCalls).toEqual([]);
  });

  it("is refused in every other authorization scheme", async () => {
    const token = await tokenFor(basiaInAlfa);

    for (const authorization of [token, `Basic ${token}`, `Token ${token}`]) {
      const response = await callMcp({ headers: { authorization } });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "unauthorized" });
    }
    expect(seenCalls).toEqual([]);
  });
});

describe("a token without the scope of the tools", () => {
  it.each(["offline_access", "mcp:write", "mcp:reader mcp:read:own"])(
    "but with %s gets 403 and the scope it needs",
    async (scope) => {
      const response = await callMcp({
        token: await tokenFor(basiaInAlfa, { scope }),
      });

      expect(response.status).toBe(403);
      const challenge = response.headers.get("www-authenticate") ?? "";
      expect(challenge).toMatch(/^Bearer error="insufficient_scope", /);
      expect(challenge).toContain('scope="mcp:read"');
      expect(challenge).toContain(
        'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource/api/mcp"',
      );
      expect(await response.json()).toEqual({ error: "insufficient_scope" });
      expect(seenCalls).toEqual([]);
    },
  );

  it("and without any scope is refused", async () => {
    const response = await callMcp({
      token: await tokenFor(basiaInAlfa, { scope: undefined }),
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "insufficient_scope" });
    expect(seenCalls).toEqual([]);
  });
});

describe("a signed token with claims the app never writes", () => {
  it.each([
    ["no org_id", { org_id: undefined }],
    ["an empty org_id", { org_id: "" }],
    ["an org_id that is a name", { org_id: "alfa" }],
    ["an org_id that is a number", { org_id: 7 }],
    ["an org_id that is null", { org_id: null }],
    ["an org_id that is an object", { org_id: { not: "" } }],
    ["a user that is not an id", { sub: "basia" }],
    ["no user", { sub: undefined }],
  ])("%s gets 403 and no server error", async (_name, changed) => {
    const token = await tokenFor(basiaInAlfa, changed);

    await expectForbidden(await callMcp({ token }));
    expect(seenCalls).toEqual([]);
  });

  it("an org_id that is a list with the right id gets 403", async () => {
    const token = await tokenFor(basiaInAlfa, { org_id: [world.alfaId] });

    await expectForbidden(await callMcp({ token }));
    expect(seenCalls).toEqual([]);
  });
});
