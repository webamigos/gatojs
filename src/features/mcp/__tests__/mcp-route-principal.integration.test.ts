import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: {
        ...optionalModulesOff("jobs", "webhooks"),
        mcp: { permissions: { "mcp.connect": ["owner", "admin"] } },
      },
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
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});

import { prisma } from "@/shared/lib/prisma";
import {
  addGlobalUser,
  addMember,
  ANNA,
  removeMember,
  signedIn,
  type World,
} from "./consent-world-fixture";
import { seenCalls } from "./mcp-probe-fixture";
import {
  callMcp,
  expectForbidden,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import { tokenFor, type Holder } from "./mcp-token-fixture";
import {
  codeOf,
  exchangeCode,
  authorizePath,
  registeredClientId,
  storeConsent,
  type TokenAnswer,
} from "./oauth-flow-fixture";
import { serverRequest } from "./server-request-fixture";

const CID = "0190a000-0000-7000-8000-000000000001";

let world: World;
let clientId: string;
let basia: Holder;
let token: string;

function memberWhere() {
  return { organizationId: world.alfaId, userId: world.basiaId };
}

function setRole(role: string) {
  return prisma.member.updateMany({ where: memberWhere(), data: { role } });
}

function suspend(banExpires: Date | null) {
  return prisma.user.update({
    where: { id: world.basiaId },
    data: { banned: true, banExpires },
  });
}

async function expectAccepted(sent: string = token): Promise<void> {
  expect((await callMcp({ token: sent })).status).toBe(200);
  expect(seenCalls).toHaveLength(1);
  seenCalls.length = 0;
}

async function expectRefused(sent: string = token): Promise<void> {
  await expectForbidden(await callMcp({ token: sent }));
  expect(seenCalls).toEqual([]);
}

beforeEach(async () => {
  world = await seedWorldOfTheEndpoint();
  serverRequest.headers = new Headers();
  seenCalls.length = 0;
  clientId = await registeredClientId();
  await setRole("admin");
  basia = { userId: world.basiaId, clientId, organizationId: world.alfaId };
  await storeConsent(basia);
  token = await tokenFor(basia);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("code that a call reaches", () => {
  it("acts as the user of the token, in the organization of the token", async () => {
    await callMcp({ token, headers: { "x-correlation-id": CID } });

    expect(seenCalls).toEqual([
      {
        organizationScope: world.alfaId,
        principal: {
          channel: "mcp",
          userId: world.basiaId,
          organizationId: world.alfaId,
          accountRole: "user",
          credentialId: clientId,
          scopes: ["mcp:read", "offline_access"],
          correlationId: CID,
        },
        context: {
          userId: world.basiaId,
          organizationId: world.alfaId,
          orgRole: "admin",
          memberRole: "admin",
          userRole: "user",
          serviceMode: false,
          impersonatedBy: null,
          timezone: "UTC",
        },
      },
    ]);
  });

  it("acts as the user of the token when the request has the session of another one", async () => {
    const headers = await (await signedIn(ANNA)).requestHeaders();
    serverRequest.headers = headers;

    const response = await callMcp({
      token,
      headers: { cookie: headers.get("cookie") ?? "" },
    });

    expect(response.status).toBe(200);
    expect(seenCalls.map(({ context }) => context.userId)).toEqual([
      world.basiaId,
    ]);
  });

  it("keeps two users and two organizations apart in parallel calls", async () => {
    await addMember(world.betaId, world.basiaId, "admin");
    await storeConsent({ ...basia, organizationId: world.betaId });
    const anna = { ...basia, userId: world.annaId };
    await storeConsent(anna);
    const tokens = await Promise.all([
      tokenFor(basia),
      tokenFor({ ...basia, organizationId: world.betaId }),
      tokenFor(anna),
    ]);

    const answers = await Promise.all(
      tokens.map(async (sent) =>
        (
          await callMcp({
            token: sent,
            headers: { "mcp-session-id": "session-1" },
          })
        ).json(),
      ),
    );

    expect(
      answers.map(
        (answer) =>
          (answer as { result: { content: { text: string }[] } }).result
            .content[0]?.text,
      ),
    ).toEqual([
      `${world.basiaId} in ${world.alfaId}`,
      `${world.basiaId} in ${world.betaId}`,
      `${world.annaId} in ${world.alfaId}`,
    ]);
    expect(
      seenCalls.every(
        ({ organizationScope, principal, context }) =>
          organizationScope === context.organizationId &&
          principal?.organizationId === context.organizationId,
      ),
    ).toBe(true);
  });

  it("leaves no principal behind after the call", async () => {
    await callMcp({ token });
    const { currentRequestPrincipal } =
      await import("@/shared/lib/auth/request-principal");

    expect(currentRequestPrincipal()).toBeNull();
  });

  it("works with a token from the whole sign-in and consent flow", async () => {
    const { browser } = await signedIn("basia@example.com");
    const code = await codeOf(await browser.get(authorizePath(clientId)));
    const answer = await exchangeCode(clientId, code ?? "missing");
    const { access_token: issued } = (await answer.json()) as TokenAnswer;

    await expectAccepted(issued);
  });
});

describe("a token that is still valid stops working at once", () => {
  beforeEach(() => expectAccepted());

  it("when the user is suspended", async () => {
    await suspend(null);

    await expectRefused();
  });

  it("while the user is suspended for a time, and not after it", async () => {
    await suspend(new Date(Date.now() + 60_000));
    await expectRefused();

    await suspend(new Date(Date.now() - 60_000));
    await expectAccepted();
  });

  it("when the user leaves the organization", async () => {
    await removeMember(world.alfaId, world.basiaId);

    await expectRefused();
  });

  it("when the user loses the permission to connect apps", async () => {
    await setRole("member");
    await expectRefused();

    await setRole("admin");
    await expectAccepted();
  });

  it("when the grant is gone", async () => {
    await prisma.oauthConsent.deleteMany({ where: { clientId } });

    await expectRefused();
  });

  it("when an operator disables the app, and not for another app", async () => {
    const other = { ...basia, clientId: await registeredClientId() };
    await storeConsent(other);
    await prisma.oauthClient.update({
      where: { clientId },
      data: { disabled: true },
    });

    await expectRefused();
    await expectAccepted(await tokenFor(other));
  });

  it.each([false, null])(
    "but works again when the disabled mark of the app is %s",
    async (disabled) => {
      await prisma.oauthClient.update({
        where: { clientId },
        data: { disabled: true },
      });
      await expectRefused();

      await prisma.oauthClient.update({
        where: { clientId },
        data: { disabled },
      });
      await expectAccepted();
    },
  );

  it("when the organization is deleted", async () => {
    await prisma.organization.delete({ where: { id: world.alfaId } });

    await expectRefused();
  });

  it("when the user is deleted", async () => {
    await prisma.user.delete({ where: { id: world.basiaId } });

    await expectRefused();
  });
});

describe("a grant counts only for its user, app and organization", () => {
  beforeEach(async () => {
    await prisma.oauthConsent.deleteMany({ where: { clientId } });
    await addMember(world.betaId, world.basiaId, "admin");
  });

  it("not for another organization of the same user", async () => {
    await storeConsent({ ...basia, organizationId: world.betaId });

    await expectRefused();
    await expectAccepted(
      await tokenFor({ ...basia, organizationId: world.betaId }),
    );
  });

  it("not for another user of the same organization", async () => {
    await storeConsent({ ...basia, userId: world.annaId });

    await expectRefused();
  });

  it("not for another app", async () => {
    await storeConsent({ ...basia, clientId: await registeredClientId() });

    await expectRefused();
  });

  it("not when it names no organization", async () => {
    await storeConsent({
      clientId,
      userId: world.basiaId,
      organizationId: null,
    });

    await expectRefused();
  });
});

describe("a global role", () => {
  it.each(["admin", "superadmin"] as const)(
    "%s gives no access to an organization without a membership",
    async (role) => {
      const userId = await addGlobalUser("adam@example.com", role, []);
      const holder = { ...basia, userId };
      await storeConsent(holder);

      await expectRefused(await tokenFor(holder));
    },
  );

  it("superadmin is only a member in the context of a call", async () => {
    const userId = await addGlobalUser("adam@example.com", "superadmin", []);
    await addMember(world.alfaId, userId, "admin");
    const holder = { ...basia, userId };
    await storeConsent(holder);

    await callMcp({ token: await tokenFor(holder) });

    expect(seenCalls).toEqual([
      expect.objectContaining({
        principal: expect.objectContaining({ accountRole: "superadmin" }),
        context: expect.objectContaining({
          userId,
          orgRole: "admin",
          userRole: "user",
          serviceMode: false,
        }),
      }),
    ]);
  });
});
