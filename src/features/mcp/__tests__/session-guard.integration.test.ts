import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { moduleSubscribers } from "@/server-registry.generated";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { prisma } from "@/shared/lib/prisma";
import {
  BASIA,
  impersonated,
  seedWorld,
  signedIn,
  visitorWithoutSession,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import {
  authorizePath,
  registeredClientId,
  rowsOf,
  signedQueryFor,
  storeConsent,
  storedCodes,
} from "./oauth-flow-fixture";

const connections: AnyDomainEvent[] = [];

let world: World;
let clientId: string;
let basia: Visitor;
let oauthQuery: string;

function answers(): Record<string, () => Promise<Response>> {
  return {
    "/oauth2/authorize": () => basia.browser.get(authorizePath(clientId)),
    "/oauth2/consent": () =>
      basia.browser.post("/oauth2/consent", {
        accept: true,
        organization_id: world.alfaId,
        oauth_query: oauthQuery,
      }),
    "/oauth2/continue": () =>
      basia.browser.post("/oauth2/continue", {
        postLogin: true,
        oauth_query: oauthQuery,
      }),
  };
}

beforeAll(() => {
  (moduleSubscribers as unknown[]).push({
    module: "fixture",
    value: {
      "mcp.connected": {
        id: "fixture.connected",
        run: (event: AnyDomainEvent) => {
          connections.push(event);
        },
      },
    },
  });
});

beforeEach(async () => {
  connections.length = 0;
  world = await seedWorld();
  clientId = await registeredClientId();
  basia = await signedIn(BASIA);
  oauthQuery = await signedQueryFor(basia.browser, clientId);
  await basia.browser.get("/get-session");
  expect((await basia.requestHeaders()).get("cookie")).toContain(
    "better-auth.session_data=",
  );
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a session that is only left in the cookie cache", () => {
  it.each(["/oauth2/consent", "/oauth2/continue"])(
    "is refused by %s after it has ended",
    async (path) => {
      await prisma.session.deleteMany({ where: { userId: world.basiaId } });

      const response = await answers()[path]?.();

      expect(response?.status).toBe(401);
      expect(await rowsOf("oauthConsent")).toEqual([]);
      expect(await storedCodes()).toBe(0);
    },
  );

  it.each(["/oauth2/authorize", "/oauth2/consent", "/oauth2/continue"])(
    "is refused by %s after its user was deleted",
    async (path) => {
      await prisma.user.delete({ where: { id: world.basiaId } });

      const response = await answers()[path]?.();

      expect(response?.status).toBe(401);
      expect(await rowsOf("oauthConsent")).toEqual([]);
      expect(await storedCodes()).toBe(0);
    },
  );
});

describe("a consent request without a session", () => {
  const answerWith = (accept: boolean) =>
    visitorWithoutSession().browser.post("/oauth2/consent", {
      accept,
      organization_id: world.alfaId,
      oauth_query: oauthQuery,
    });

  it.each([
    ["allows", true],
    ["denies", false],
  ])(
    "that %s a valid signed request is refused and changes nothing",
    async (_answer, accept) => {
      const response = await answerWith(accept);

      expect(response.status).toBe(401);
      expect(await rowsOf("oauthConsent")).toEqual([]);
      expect(await storedCodes()).toBe(0);
      expect(connections).toEqual([]);
    },
  );

  it("leaves the same request to the person who is signed in", async () => {
    await answerWith(true);

    expect((await answers()["/oauth2/consent"]?.())?.status).toBe(200);

    expect(await storedCodes()).toBe(1);
    expect(connections).toHaveLength(1);
  });
});

describe("a session with a consent the person gave earlier", () => {
  beforeEach(async () => {
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    });
  });

  it("is told by /oauth2/authorize that it acts as another user", async () => {
    const admin = await impersonated(world.basiaId);

    const response = await admin.browser.get(authorizePath(clientId));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      code: "IMPERSONATION_BLOCKED",
      message: "This action is not available while you act as another user",
    });
    expect(await storedCodes()).toBe(0);
  });

  it("is told by /oauth2/authorize that the account is suspended", async () => {
    await prisma.user.update({
      where: { id: world.basiaId },
      data: { banned: true },
    });

    const response = await basia.browser.get(authorizePath(clientId));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      code: "BANNED_USER",
      message: "This account is suspended. Contact the administrator.",
    });
    expect(await storedCodes()).toBe(0);
  });
});

describe("a session that still exists", () => {
  it("gets a code with the same steps", async () => {
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: world.alfaId,
    });

    for (const path of ["/oauth2/authorize", "/oauth2/consent"]) {
      expect((await answers()[path]?.())?.status).toBeLessThan(400);
    }
    expect(await storedCodes()).toBe(2);
  });
});
