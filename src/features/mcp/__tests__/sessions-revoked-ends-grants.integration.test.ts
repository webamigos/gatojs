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

vi.hoisted(() => {
  vi.stubEnv("MULTI_ORG", "true");
});

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      auth: { twoFactor: true },
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    (await import("./server-request-fixture")).serverRequest.headers,
}));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("./server-intl-fixture");
  return serverIntl({ locale: "en" });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("sent to the sign-in page");
  },
}));

import { revokeUserSessionsCommand } from "@/features/users/services/commands/revoke-user-sessions-command";
import { auth } from "@/shared/lib/auth";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";
import { prisma } from "@/shared/lib/prisma";
import {
  addGlobalUser,
  ANNA,
  impersonated,
  seedWorld,
  signedIn,
  visitorWithoutSession,
  type World,
} from "./consent-world-fixture";
import { actIn } from "./connected-app-fixture";
import {
  disconnectedGrants,
  disconnections,
  inEveryTable,
  nameIds,
  storedGrants,
  storeGrant,
  watchDisconnections,
} from "./grants-fixture";
import { registeredClientId } from "./oauth-flow-fixture";
import { serverRequest } from "./server-request-fixture";

const ROOT = "root@example.com";
const EVERY_GRANT = [
  "Anna Claude Alfa",
  "Anna Cursor Beta",
  "Basia Claude Alfa",
];
const LEFT_BY_ANNA = ["Basia Claude Alfa"];
const ANNA_LOST_HER_APPS = [
  "Anna Claude Alfa: credentials-changed",
  "Anna Cursor Beta: credentials-changed",
];

interface RecordedEvent {
  name: string;
  organizationId: string | null;
  actorUserId: string | null;
  impersonatedBy: string | null;
  payload: unknown;
}

const sessionsRevokedEvents: RecordedEvent[] = [];

let world: World;

async function expectNothingEnded(): Promise<void> {
  expect(await storedGrants()).toEqual(inEveryTable(EVERY_GRANT));
  expect(disconnections).toEqual([]);
  expect(sessionsRevokedEvents).toEqual([]);
}

beforeAll(() => {
  watchDisconnections();
});

beforeEach(async () => {
  world = await seedWorld();
  const claude = await registeredClientId();
  const cursor = await registeredClientId();
  nameIds({
    Anna: world.annaId,
    Basia: world.basiaId,
    Alfa: world.alfaId,
    Beta: world.betaId,
    Claude: claude,
    Cursor: cursor,
  });
  await storeGrant({
    userId: world.annaId,
    clientId: claude,
    organizationId: world.alfaId,
  });
  await storeGrant({
    userId: world.annaId,
    clientId: cursor,
    organizationId: world.betaId,
  });
  await storeGrant({
    userId: world.basiaId,
    clientId: claude,
    organizationId: world.alfaId,
  });
  disconnections.length = 0;
  sessionsRevokedEvents.length = 0;
  installDevtoolsSink(
    {
      record: (kind, data) => {
        const event = data as RecordedEvent;
        if (kind === "event" && event.name === "account.sessions-revoked") {
          const { name, organizationId, actorUserId, impersonatedBy, payload } =
            event;
          sessionsRevokedEvents.push({
            name,
            organizationId,
            actorUserId,
            impersonatedBy,
            payload,
          });
        }
      },
    },
    vi.fn(),
  );
});

afterEach(() => {
  removeDevtoolsSink();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
  vi.unstubAllEnvs();
});

describe("an administrator who ends every session of a person", () => {
  it("ends every app of that person in every organization", async () => {
    await addGlobalUser(ROOT, "admin", [world.alfaId]);
    const root = await signedIn(ROOT);
    await actIn(root, world.alfaId);
    serverRequest.headers = await root.requestHeaders();

    expect(await revokeUserSessionsCommand({ userId: world.annaId })).toEqual({
      success: true,
      data: { userId: world.annaId },
    });

    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_ANNA));
    expect(disconnectedGrants()).toEqual(ANNA_LOST_HER_APPS);
  });

  it("leaves one connection event in each organization of the person's apps", async () => {
    await addGlobalUser(ROOT, "admin", [world.alfaId]);
    const root = await signedIn(ROOT);
    await actIn(root, world.alfaId);
    serverRequest.headers = await root.requestHeaders();

    await revokeUserSessionsCommand({ userId: world.annaId });

    const ended = disconnections.map(({ organizationId, payload }) => ({
      organizationId,
      reason: (payload as { reason: string }).reason,
    }));
    expect(ended).toHaveLength(2);
    expect(ended).toEqual(
      expect.arrayContaining([
        { organizationId: world.alfaId, reason: "credentials-changed" },
        { organizationId: world.betaId, reason: "credentials-changed" },
      ]),
    );
  });

  it("keeps the consent and tokens of another person with the same app in the same organization", async () => {
    await addGlobalUser(ROOT, "admin", [world.alfaId]);
    const root = await signedIn(ROOT);
    await actIn(root, world.alfaId);
    serverRequest.headers = await root.requestHeaders();

    await revokeUserSessionsCommand({ userId: world.annaId });

    const ofBasia = { where: { userId: world.basiaId } };
    expect({
      consents: await prisma.oauthConsent.count(ofBasia),
      accessTokens: await prisma.oauthAccessToken.count(ofBasia),
      refreshTokens: await prisma.oauthRefreshToken.count(ofBasia),
    }).toEqual({ consents: 1, accessTokens: 2, refreshTokens: 1 });
  });
});

describe("a person who ends every own session", () => {
  it("ends every own app, keeps the apps of the others and tells who did it", async () => {
    const anna = await signedIn(ANNA);

    const response = await anna.browser.post("/revoke-sessions", {});

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_ANNA));
    expect(disconnectedGrants()).toEqual(ANNA_LOST_HER_APPS);
    expect(sessionsRevokedEvents).toEqual([
      {
        name: "account.sessions-revoked",
        organizationId: null,
        actorUserId: world.annaId,
        impersonatedBy: null,
        payload: { userId: world.annaId, currentSessionKept: false },
      },
    ]);
  });

  it("ends every own app when keeping the current session", async () => {
    await signedIn(ANNA);
    const anna = await signedIn(ANNA);

    const response = await anna.browser.post("/revoke-other-sessions", {});

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_ANNA));
    expect(disconnectedGrants()).toEqual(ANNA_LOST_HER_APPS);
    expect(sessionsRevokedEvents).toEqual([
      {
        name: "account.sessions-revoked",
        organizationId: null,
        actorUserId: world.annaId,
        impersonatedBy: null,
        payload: { userId: world.annaId, currentSessionKept: true },
      },
    ]);
    expect(
      await prisma.session.count({ where: { userId: world.annaId } }),
    ).toBe(1);
  });

  it("ends nothing when only one session is ended", async () => {
    await signedIn(ANNA);
    const anna = await signedIn(ANNA);
    const other = await prisma.session.findFirstOrThrow({
      where: { userId: world.annaId, id: { not: await anna.sessionId() } },
      select: { token: true },
    });

    const response = await anna.browser.post("/revoke-session", {
      token: other.token,
    });

    expect(response.status).toBe(200);
    await expectNothingEnded();
  });
});

describe("ending sessions that does not happen", () => {
  it("is refused while an administrator acts as the person, and ends no app", async () => {
    const visitor = await impersonated(world.annaId);

    const response = await visitor.browser.post("/revoke-sessions", {});

    expect(response.status).toBe(403);
    await expectNothingEnded();
  });

  it("is refused without a session, and ends no app", async () => {
    const response = await visitorWithoutSession().browser.post(
      "/revoke-sessions",
      {},
    );

    expect(response.status).toBe(401);
    await expectNothingEnded();
  });

  it("ends no app and tells nothing when the sessions could not be deleted", async () => {
    const anna = await signedIn(ANNA);
    const { internalAdapter } = await auth.$context;
    vi.spyOn(internalAdapter, "deleteUserSessions").mockRejectedValue(
      new Error("database down"),
    );

    const response = await anna.browser.post("/revoke-sessions", {});

    expect(response.status).toBe(500);
    await expectNothingEnded();
  });
});
