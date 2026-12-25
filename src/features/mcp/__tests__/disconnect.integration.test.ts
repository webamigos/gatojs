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
      modules: {
        ...optionalModulesOff("jobs", "webhooks"),
        mcp: { permissions: { "mcp.connect": ["owner", "admin"] } },
      },
    },
  };
});
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/sign-in;307;",
    });
  },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { withFailures } = await import("./failing-database-fixture");
  const { databaseMomentExtension } =
    await import("@/test/integration/database-moment");
  const failing = withFailures(await importOriginal());
  return {
    ...failing,
    prisma: failing.prisma.$extends(databaseMomentExtension("app")),
    authPrisma: failing.authPrisma.$extends(databaseMomentExtension("auth")),
  };
});

import { auditSinks } from "@/server-registry.generated";
import mcpModule from "@/features/mcp/module";
import type { AuditEvent } from "@/shared/lib/audit";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
} from "@/test/integration/database-moment";
import {
  actIn,
  allowApp,
  connectApp,
  disconnectWith,
} from "./connected-app-fixture";
import {
  addGlobalUser,
  ANNA,
  BASIA,
  impersonated,
  removeMember,
  seedWorld,
  signedIn,
  visitorWithoutSession,
  type Visitor,
  type World,
} from "./consent-world-fixture";
import { failingDatabase } from "./failing-database-fixture";
import {
  disconnectedGrants,
  disconnections,
  inEveryTable,
  nameIds,
  storedGrants,
  storeGrant,
  watchDisconnections,
} from "./grants-fixture";
import { toolAnswer } from "./mcp-client-fixture";
import {
  callMcp,
  expectForbidden,
  seedWorldOfTheEndpoint,
} from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import {
  exchangeCode,
  refresh,
  register,
  registeredClientId,
  rowsOf,
  storeConsent,
  type TokenAnswer,
} from "./oauth-flow-fixture";
import { MESSAGES } from "./server-intl-fixture";

const LATE_IN_A_SECOND_MS = 900;
const TWO_SECONDS_MS = 2_000;

const audits: AuditEvent[] = [];

let world: World;
let clientId: string;
let anna: Visitor;
let basia: Visitor;

function setRole(organizationId: string, userId: string, role: string) {
  return prisma.member.updateMany({
    where: { organizationId, userId },
    data: { role },
  });
}

function name(ids: Record<string, string> = {}): void {
  nameIds({
    Anna: world.annaId,
    Basia: world.basiaId,
    Alfa: world.alfaId,
    Beta: world.betaId,
    Claude: clientId,
    ...ids,
  });
}

// WHY: tokens and consents carry whole seconds, so the clock stands still and moves only when a
// test says so. It starts from now, because the sessions of the test are open now.
function stopClock(): void {
  const second = Math.floor(Date.now() / 1000) * 1000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(second + LATE_IN_A_SECOND_MS);
}

function passTwoSeconds(): void {
  vi.setSystemTime(Date.now() + TWO_SECONDS_MS);
}

async function organizationOf({ access_token }: TokenAnswer): Promise<unknown> {
  const { structuredContent } = await toolAnswer(access_token, "mcp_whoami");
  return (structuredContent?.organization as { id: string } | undefined)?.id;
}

async function expectInvalidGrant(response: Response): Promise<void> {
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "invalid_grant" });
}

function textOf(code: string | undefined, locale: "en" | "pl"): unknown {
  const errors: Record<string, string> = MESSAGES[locale].mcp.errors;
  return errors[(code ?? "").replace(/^mcp\./, "")];
}

beforeAll(() => {
  watchDisconnections();
  (auditSinks as unknown[]).push(async (event: AuditEvent) => {
    audits.push(event);
  });
});

afterEach(() => {
  failingDatabase.model = null;
  clearDatabaseMoment();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("disconnecting an app that went through the whole OAuth flow", () => {
  beforeEach(async () => {
    world = await seedWorldOfTheEndpoint();
    await setRole(world.betaId, world.annaId, "admin");
    await setRole(world.alfaId, world.basiaId, "admin");
    clientId = await registeredClientId();
    name();
    anna = await signedIn(ANNA);
    basia = await signedIn(BASIA);
    await actIn(anna, world.alfaId);
    disconnections.length = 0;
    audits.length = 0;
  });

  it("ends its calls and its refresh at once, only for that user and organization", async () => {
    const inAlfa = await connectApp(anna, clientId, world.alfaId);
    const inBeta = await connectApp(anna, clientId, world.betaId);
    const ofBasia = await connectApp(basia, clientId, world.alfaId);
    expect(await organizationOf(inAlfa)).toBe(world.alfaId);

    expect(await disconnectWith(anna, { clientId })).toMatchObject({
      success: true,
    });

    await expectForbidden(await callMcp({ token: inAlfa.access_token }));
    await expectInvalidGrant(await refresh(clientId, inAlfa.refresh_token));
    const { consents, refreshTokens } = await storedGrants();
    expect([consents, refreshTokens]).toEqual([
      ["Anna Claude Beta", "Basia Claude Alfa"],
      ["Anna Claude Beta", "Basia Claude Alfa"],
    ]);
    expect(await organizationOf(inBeta)).toBe(world.betaId);
    expect(await organizationOf(ofBasia)).toBe(world.alfaId);
    expect((await refresh(clientId, inBeta.refresh_token)).status).toBe(200);
    expect((await refresh(clientId, ofBasia.refresh_token)).status).toBe(200);
  });

  it("keeps the old refresh token dead when the same app is connected again", async () => {
    const before = await connectApp(anna, clientId, world.alfaId);
    await disconnectWith(anna, { clientId });
    const after = await connectApp(anna, clientId, world.alfaId);

    await expectInvalidGrant(await refresh(clientId, before.refresh_token));
    expect(await organizationOf(after)).toBe(world.alfaId);
    expect((await refresh(clientId, after.refresh_token)).status).toBe(200);
  });

  it("keeps the old access token dead when the same app is connected again", async () => {
    stopClock();
    const before = await connectApp(anna, clientId, world.alfaId);
    expect(await organizationOf(before)).toBe(world.alfaId);
    await disconnectWith(anna, { clientId });
    passTwoSeconds();
    const after = await connectApp(anna, clientId, world.alfaId);

    await expectForbidden(await callMcp({ token: before.access_token }));
    expect(await organizationOf(after)).toBe(world.alfaId);
  });

  it("gives no token for a code from before the disconnect when the same app is connected again", async () => {
    stopClock();
    const oldCode = await allowApp(anna, clientId, world.alfaId);
    await disconnectWith(anna, { clientId });
    passTwoSeconds();
    const after = await connectApp(anna, clientId, world.alfaId);

    await expectInvalidGrant(await exchangeCode(clientId, oldCode));
    expect(await organizationOf(after)).toBe(world.alfaId);
    expect((await refresh(clientId, after.refresh_token)).status).toBe(200);
  });

  it("keeps a refresh token dead that was being issued during the disconnect", async () => {
    stopClock();
    const before = await connectApp(anna, clientId, world.alfaId);
    const during: unknown[] = [];
    atDatabaseMoment(
      {
        when: "before",
        matches: ({ model, operation }) =>
          model === "OauthRefreshToken" && operation.startsWith("create"),
      },
      async () => {
        during.push(await disconnectWith(anna, { clientId }));
      },
    );

    const answer = await refresh(clientId, before.refresh_token);
    expect(during).toMatchObject([{ success: true }]);
    const { refresh_token: late = "none" } =
      (await answer.json()) as Partial<TokenAnswer>;
    passTwoSeconds();
    const after = await connectApp(anna, clientId, world.alfaId);

    await expectInvalidGrant(await refresh(clientId, late));
    expect(await organizationOf(after)).toBe(world.alfaId);
  });

  it("is not caused by allowing more to a connected app: its older token keeps working", async () => {
    stopClock();
    const before = await connectApp(anna, clientId, world.alfaId, {
      consent: { scope: "mcp:read" },
    });
    const consentsBefore = await rowsOf("oauthConsent");
    expect(consentsBefore).toMatchObject([{ scopes: ["mcp:read"] }]);
    passTwoSeconds();
    await connectApp(anna, clientId, world.alfaId);

    expect(await rowsOf("oauthConsent")).toMatchObject([
      { id: consentsBefore[0]?.id, scopes: ["mcp:read", "offline_access"] },
    ]);
    expect(await organizationOf(before)).toBe(world.alfaId);
  });

  it("lets a new connection work in the very second of its consent", async () => {
    stopClock();
    const tokens = await connectApp(anna, clientId, world.alfaId);
    const ofBasia = {
      userId: world.basiaId,
      clientId,
      organizationId: world.alfaId,
    };
    await storeConsent(ofBasia);

    expect(await organizationOf(tokens)).toBe(world.alfaId);
    expect((await refresh(clientId, tokens.refresh_token)).status).toBe(200);
    expect((await callMcp({ token: await tokenFor(ofBasia) })).status).toBe(
      200,
    );
  });

  it("is audited once, like the connecting, in the active organization and without secrets", async () => {
    const registered = (await (
      await register({ token_endpoint_auth_method: "client_secret_post" })
    ).json()) as { client_id: string; client_secret: string };
    clientId = registered.client_id;
    const tokens = await connectApp(anna, clientId, world.alfaId, {
      exchange: { client_secret: registered.client_secret },
    });
    const [storedToken] = await rowsOf("oauthRefreshToken");

    await disconnectWith(anna, { clientId });

    expect(audits).toEqual([
      expect.objectContaining({
        organizationId: world.alfaId,
        actorUserId: world.annaId,
      }),
      expect.objectContaining({
        organizationId: world.alfaId,
        actorUserId: world.annaId,
      }),
    ]);
    const actions = audits.map(({ action }) => action);
    expect(new Set(actions).size).toBe(2);
    expect(mcpModule.auditActions?.map(({ action }) => action)).toEqual(
      expect.arrayContaining(actions),
    );
    for (const audit of audits) {
      expect(JSON.stringify(audit)).toContain(clientId);
    }
    const written = JSON.stringify(audits);
    for (const secret of [
      tokens.access_token,
      tokens.refresh_token,
      registered.client_secret,
      String(storedToken?.token),
    ]) {
      expect(secret.length).toBeGreaterThan(20);
      expect(written).not.toContain(secret);
    }
  });
});

describe("the command mcp.disconnect", () => {
  const STORED = ["Anna Claude Alfa", "Anna Claude Beta", "Basia Claude Alfa"];
  const LEFT_BY_ANNA = ["Anna Claude Beta", "Basia Claude Alfa"];

  beforeEach(async () => {
    world = await seedWorld();
    clientId = await registeredClientId();
    name();
    for (const [userId, organizationId] of [
      [world.annaId, world.alfaId],
      [world.annaId, world.betaId],
      [world.basiaId, world.alfaId],
    ] as const) {
      await storeGrant({ userId, clientId, organizationId });
    }
    anna = await signedIn(ANNA);
    await actIn(anna, world.alfaId);
    disconnections.length = 0;
    audits.length = 0;
  });

  async function expectNothingEnded(): Promise<void> {
    expect(await storedGrants()).toEqual(inEveryTable(STORED));
    expect(disconnections).toEqual([]);
    expect(audits).toEqual([]);
  }

  it("empties every table for one grant and emits one event", async () => {
    await disconnectWith(anna, { clientId });

    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_ANNA));
    expect(disconnections).toEqual([
      expect.objectContaining({
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "mcp.disconnected",
        scope: "organization",
        organizationId: world.alfaId,
        actorUserId: world.annaId,
        serviceMode: false,
        impersonatedBy: null,
        payload: expect.objectContaining({
          userId: world.annaId,
          clientId,
          reason: "user",
        }),
      }),
    ]);
  });

  it.each([
    ["its name", "Claude", "Claude"],
    ["a name without hidden characters", "Cla\u202eude", "Claude"],
    ["no name", undefined, null],
  ])(
    "leaves an audit entry with %s, like the one of the connecting",
    async (_label, sent, clientName) => {
      const named = await registeredClientId({ client_name: sent });
      await storeGrant({
        userId: world.annaId,
        clientId: named,
        organizationId: world.alfaId,
      });

      await disconnectWith(anna, { clientId: named });

      expect(audits).toEqual([
        expect.objectContaining({
          organizationId: world.alfaId,
          actorUserId: world.annaId,
          action: "mcp.disconnected",
          entityId: named,
          oldData: { userId: world.annaId, clientName, reason: "user" },
        }),
      ]);
    },
  );

  it("takes the user and the organization from the session, not from the input", async () => {
    await disconnectWith(anna, {
      clientId,
      userId: world.basiaId,
      organizationId: world.betaId,
    }).catch(() => null);

    const { consents } = await storedGrants();
    expect(consents).toEqual(
      expect.arrayContaining(["Anna Claude Beta", "Basia Claude Alfa"]),
    );
    expect(disconnectedGrants()).not.toContain("Basia Claude Alfa: user");
  });

  it("lets a member disconnect whose role may no longer connect apps", async () => {
    basia = await signedIn(BASIA);
    await actIn(basia, world.alfaId);

    expect(await disconnectWith(basia, { clientId })).toMatchObject({
      success: true,
    });
    expect(disconnectedGrants()).toEqual(["Basia Claude Alfa: user"]);
  });

  it("answers the same for an unknown app, one of another user and one of another organization", async () => {
    const ofBasia = await registeredClientId();
    const inBeta = await registeredClientId();
    await storeGrant({
      userId: world.basiaId,
      clientId: ofBasia,
      organizationId: world.alfaId,
    });
    await storeGrant({
      userId: world.annaId,
      clientId: inBeta,
      organizationId: world.betaId,
    });
    const before = await storedGrants();

    const answers = [
      await disconnectWith(anna, { clientId: "client-unknown" }),
      await disconnectWith(anna, { clientId: ofBasia }),
      await disconnectWith(anna, { clientId: inBeta }),
    ];

    const [{ code, error }] = answers as [(typeof answers)[number]];
    expect(code).toMatch(/^mcp\./);
    expect(error).toMatch(/\s/);
    expect(error).toBe(textOf(code, "en"));
    expect(answers).toEqual([
      { success: false, code, error },
      { success: false, code, error },
      { success: false, code, error },
    ]);
    expect(await storedGrants()).toEqual(before);
    expect(disconnections).toEqual([]);

    const inPolish = await disconnectWith(
      anna,
      { clientId: "client-unknown" },
      { locale: "pl" },
    );
    expect(inPolish.error).toMatch(/\s/);
    expect(inPolish.error).toBe(textOf(code, "pl"));
    expect(inPolish.error).not.toBe(error);
  });

  it.each([
    ["no input", undefined],
    ["no clientId", {}],
    ["an empty clientId", { clientId: "" }],
    ["a clientId that is a filter", { clientId: { not: "" } }],
    ["a list of clientIds", { clientId: ["client-1"] }],
  ])("refuses %s", async (_label, input) => {
    const answer = await disconnectWith(anna, input);

    expect(answer).toMatchObject({
      success: false,
      code: expect.stringMatching(/^mcp\./),
    });
    await expectNothingEnded();
  });

  it("does nothing without a session", async () => {
    const answer = await disconnectWith(visitorWithoutSession(), {
      clientId,
    }).catch(() => null);

    expect(answer?.success).not.toBe(true);
    await expectNothingEnded();
  });

  it("does nothing for a user who left the active organization", async () => {
    basia = await signedIn(BASIA);
    await actIn(basia, world.alfaId);
    await removeMember(world.alfaId, world.basiaId);

    expect(await disconnectWith(basia, { clientId })).toMatchObject({
      success: false,
    });
    await expectNothingEnded();
  });

  it("does nothing in an impersonated session", async () => {
    const visitor = await impersonated(world.annaId);
    await actIn(visitor, world.alfaId);

    expect(await disconnectWith(visitor, { clientId })).toMatchObject({
      success: false,
      code: "core.impersonation-blocked",
    });
    await expectNothingEnded();
  });

  it("changes nothing and names no detail when the database fails", async () => {
    failingDatabase.model = "OauthRefreshToken";
    const answer = await disconnectWith(anna, { clientId });
    failingDatabase.model = null;

    expect(answer).toMatchObject({
      success: false,
      code: expect.stringMatching(/^mcp\./),
    });
    expect(answer.error).toBe(textOf(answer.code, "en"));
    await expectNothingEnded();
  });

  it("lets one of two disconnects at the same time succeed, with one event", async () => {
    const answers = await Promise.all([
      disconnectWith(anna, { clientId }),
      disconnectWith(anna, { clientId }),
    ]);

    expect(answers.map(({ success }) => success).sort()).toEqual([false, true]);
    expect(disconnectedGrants()).toEqual(["Anna Claude Alfa: user"]);
  });

  describe("in service mode", () => {
    let root: Visitor;
    let rootId: string;

    beforeEach(async () => {
      rootId = await addGlobalUser("adam@example.com", "superadmin", []);
      name({ Root: rootId });
      await storeGrant({
        userId: rootId,
        clientId,
        organizationId: world.alfaId,
      });
      root = await signedIn("adam@example.com");
      await actIn(root, world.alfaId);
    });

    it("asks for a confirmation first", async () => {
      expect(await disconnectWith(root, { clientId })).toMatchObject({
        success: false,
        code: "core.service-mode-confirmation-required",
      });
      expect((await storedGrants()).consents).toContain("Root Claude Alfa");
      expect(disconnections).toEqual([]);
    });

    it("ends only the grant of the person who confirmed", async () => {
      const answer = await disconnectWith(
        root,
        { clientId },
        {
          confirmation: {
            serviceModeConfirmed: true,
            organizationId: world.alfaId,
          },
        },
      );

      expect(answer).toMatchObject({ success: true });
      expect(await storedGrants()).toEqual(inEveryTable(STORED));
      expect(disconnections).toMatchObject([
        { serviceMode: true, payload: { userId: rootId, reason: "user" } },
      ]);
    });
  });
});
