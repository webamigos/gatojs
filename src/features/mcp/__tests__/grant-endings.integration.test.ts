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

import { auditSinks } from "@/server-registry.generated";
import type { AuditEvent } from "@/shared/lib/audit";
import type {
  EventName,
  EventPayload,
  OriginOf,
} from "@/shared/lib/events/define-events";
import { emitEvent } from "@/shared/lib/events/emit-event";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import {
  addMember,
  ANNA,
  seedWorld,
  signedIn,
  type World,
} from "./consent-world-fixture";
import {
  disconnectedGrants,
  disconnections,
  inEveryTable,
  nameIds,
  storedGrants,
  storeGrant,
  watchDisconnections,
} from "./grants-fixture";
import {
  PASSWORD,
  registeredClientId,
  storeConsent,
} from "./oauth-flow-fixture";

const CELINA = "celina@example.com";
const NOW = new Date("2027-01-15T10:00:00.000Z");
const CODE_AT_NOW = "559145";
const WRONG_CODE = "000000";
const NEW_PASSWORD = "New-password-456";

const EVERY_GRANT = [
  "Anna Claude Alfa",
  "Anna Claude Beta",
  "Celina Claude Alfa",
  "Celina Claude Beta",
  "Celina Cursor Alfa",
];
const LEFT_BY_CELINA = ["Anna Claude Alfa", "Anna Claude Beta"];
const CELINA_LOST_HER_CREDENTIALS = [
  "Celina Claude Alfa: credentials-changed",
  "Celina Claude Beta: credentials-changed",
  "Celina Cursor Alfa: credentials-changed",
];

const endedConnections: AuditEvent[] = [];

let world: World;
let celinaId: string;
let logs: LogCapture | undefined;

function emitFromUser<N extends EventName>(
  name: N,
  payload: EventPayload<N>,
): Promise<unknown> {
  const origin = { organizationId: null, actorUserId: world.annaId };
  return emitEvent(origin as OriginOf<N>, name, payload);
}

function errorsInLogs(): string[] {
  return (logs?.records ?? [])
    .filter(({ level }) => level === "error")
    .map(({ message }) => message);
}

async function expectNothingEnded(): Promise<void> {
  expect(await storedGrants()).toEqual(inEveryTable(EVERY_GRANT));
  expect(disconnections).toEqual([]);
}

beforeAll(() => {
  watchDisconnections();
  (auditSinks as unknown[]).push(async (event: AuditEvent) => {
    if (event.action === "mcp.disconnected") {
      endedConnections.push(event);
    }
  });
});

beforeEach(async () => {
  world = await seedWorld();
  ({ id: celinaId } = await createPasswordUser({
    email: CELINA,
    password: PASSWORD,
    factor: "unconfirmed",
  }));
  await addMember(world.alfaId, celinaId, "member");
  await addMember(world.betaId, celinaId, "member");
  const claude = await registeredClientId();
  const cursor = await registeredClientId();
  nameIds({
    Anna: world.annaId,
    Celina: celinaId,
    Alfa: world.alfaId,
    Beta: world.betaId,
    Claude: claude,
    Cursor: cursor,
  });
  for (const [userId, clientId, organizationId] of [
    [world.annaId, claude, world.alfaId],
    [world.annaId, claude, world.betaId],
    [celinaId, claude, world.alfaId],
    [celinaId, claude, world.betaId],
    [celinaId, cursor, world.alfaId],
  ] as const) {
    await storeGrant({ userId, clientId, organizationId });
  }
  disconnections.length = 0;
  endedConnections.length = 0;
  logs = captureLogs();
});

afterEach(() => {
  logs?.restore();
  logs = undefined;
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
  vi.unstubAllEnvs();
});

describe("a member removed from an organization", () => {
  it("loses every app there, and keeps those of the other organization", async () => {
    const { browser } = await signedIn(ANNA);

    const response = await browser.post("/organization/remove-member", {
      memberIdOrEmail: CELINA,
      organizationId: world.alfaId,
    });

    expect(response.status).toBe(200);
    expect(await storedGrants()).toEqual(
      inEveryTable([
        "Anna Claude Alfa",
        "Anna Claude Beta",
        "Celina Claude Beta",
      ]),
    );
    expect(disconnectedGrants()).toEqual([
      "Celina Claude Alfa: member-removed",
      "Celina Cursor Alfa: member-removed",
    ]);
  });
});

describe("a deleted organization", () => {
  it("takes every app of its members with it, without an error, an event or a change in another one", async () => {
    const { browser } = await signedIn(ANNA);

    const response = await browser.post("/organization/delete", {
      organizationId: world.alfaId,
    });

    expect(response.status).toBe(200);
    expect(
      await prisma.organization.count({ where: { id: world.alfaId } }),
    ).toBe(0);
    expect(await storedGrants()).toEqual(
      inEveryTable(["Anna Claude Beta", "Celina Claude Beta"]),
    );
    expect(errorsInLogs()).toEqual([]);
    expect(disconnections).toEqual([]);
  });
});

describe("a removed user", () => {
  it("leaves no row in any table, and the grants of the others stay", async () => {
    await prisma.user.delete({ where: { id: celinaId } });
    await emitFromUser("users.removed", { userId: celinaId });

    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_CELINA));
    expect(errorsInLogs()).toEqual([]);
  });
});

describe("credentials that somebody else may know", () => {
  it.each<[string, () => Promise<unknown>]>([
    [
      "a password reset",
      () =>
        emitFromUser("account.password-changed", {
          userId: celinaId,
          method: "reset",
          otherSessionsRevoked: true,
        }),
    ],
    [
      "a password change",
      () =>
        emitFromUser("account.password-changed", {
          userId: celinaId,
          method: "change",
          otherSessionsRevoked: true,
        }),
    ],
    [
      "a password change that keeps the other sessions",
      () =>
        emitFromUser("account.password-changed", {
          userId: celinaId,
          method: "change",
          otherSessionsRevoked: false,
        }),
    ],
    [
      "a suspension",
      () =>
        emitFromUser("users.banned", {
          userId: celinaId,
          reason: "left the company",
          expiresAt: null,
        }),
    ],
    [
      "a second factor reset by an administrator",
      () => emitFromUser("users.two-factor-reset", { userId: celinaId }),
    ],
  ])(
    "end every app of the user in every organization after %s",
    async (_label, change) => {
      await change();

      expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_CELINA));
      expect(disconnectedGrants()).toEqual(CELINA_LOST_HER_CREDENTIALS);
    },
  );

  it.each(["reset", "change"] as const)(
    "leave an audit entry for every app that a password %s ended",
    async (method) => {
      await emitFromUser("account.password-changed", {
        userId: celinaId,
        method,
        otherSessionsRevoked: true,
      });

      const entry = (organizationId: string) =>
        expect.objectContaining({
          organizationId,
          action: "mcp.disconnected",
          entityType: "mcp_connection",
          oldData: expect.objectContaining({
            userId: celinaId,
            reason: "credentials-changed",
          }),
        });
      expect(endedConnections).toHaveLength(3);
      expect(endedConnections).toEqual(
        expect.arrayContaining([entry(world.alfaId), entry(world.betaId)]),
      );
      expect(
        endedConnections.filter(
          ({ organizationId }) => organizationId === world.alfaId,
        ),
      ).toHaveLength(2);
    },
  );

  it("end every app when the user changes the password, and none after a wrong current one", async () => {
    const { browser } = await signedIn(CELINA);
    const change = (currentPassword: string) =>
      browser.post("/change-password", {
        currentPassword,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      });

    expect((await change("Wrong-password-1")).status).toBe(400);
    await expectNothingEnded();

    expect((await change(PASSWORD)).status).toBe(200);
    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_CELINA));
    expect(disconnectedGrants()).toEqual(CELINA_LOST_HER_CREDENTIALS);
  });

  it("end a consent without an organization too, without an event for it", async () => {
    const clientId = await registeredClientId();
    await storeConsent({ userId: celinaId, clientId, organizationId: null });

    await emitFromUser("users.two-factor-reset", { userId: celinaId });

    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_CELINA));
    expect(disconnectedGrants()).toEqual(CELINA_LOST_HER_CREDENTIALS);
    expect(errorsInLogs()).toEqual([]);
  });

  it("end every app when the user turns the second factor on, and none after a wrong code", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const { browser } = await signedIn(CELINA);

    const wrong = await browser.post("/two-factor/verify-totp", {
      code: WRONG_CODE,
    });
    expect(wrong.status).toBe(401);
    await expectNothingEnded();

    const right = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });
    expect(right.status).toBe(200);
    expect(await storedGrants()).toEqual(inEveryTable(LEFT_BY_CELINA));
    expect(disconnectedGrants()).toEqual(CELINA_LOST_HER_CREDENTIALS);
  });
});

describe("a change that shows the user still has control", () => {
  it("ends no app after a second factor turned off", async () => {
    await emitFromUser("account.two-factor-disabled", { userId: celinaId });

    await expectNothingEnded();
  });
});
