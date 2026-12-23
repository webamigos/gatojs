import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

const { settings, received } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  received: [] as AnyDomainEvent[],
}));

vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { databaseMomentExtension } =
    await import("@/test/integration/database-moment");
  const original = await importOriginal<typeof import("@/shared/lib/prisma")>();
  return {
    prisma: original.prisma.$extends(databaseMomentExtension("app")),
    authPrisma: original.authPrisma.$extends(databaseMomentExtension("auth")),
  };
});
vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: settings,
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "account.password-changed": {
          id: "probe.password-changed",
          run: async (event: AnyDomainEvent) => {
            received.push(event);
          },
        },
      },
    },
  ],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import {
  applyTwoFactorReset,
  purgeSessions,
} from "@/features/users/services/commands/account-write";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
  NEW_PASSWORD_STORED,
  NEW_SESSION_STORED,
} from "@/test/integration/database-moment";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const ANNA = "anna@example.com";
const NEW_PASSWORD = "New-password-456";
const CODE_AT_NOW = "559145";

let annaId: string;

async function annaSignedIn(): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
  await browser.post("/two-factor/verify-totp", { code: CODE_AT_NOW });
  expect(await browser.signedInEmail()).toBe(ANNA);
  return browser;
}

function changePassword(
  browser: AuthBrowser,
  body: Record<string, unknown> = {},
): Promise<Response> {
  return browser.post("/change-password", {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
    ...body,
  });
}

async function passwordWorks(password: string): Promise<boolean> {
  const response = await openAuthBrowser(auth.handler).post("/sign-in/email", {
    email: ANNA,
    password,
  });
  return response.status === 200;
}

function passwordChanged(otherSessionsRevoked: boolean) {
  return {
    id: EMITTED_EVENT_ID,
    occurredAt: EMITTED_OCCURRED_AT,
    name: "account.password-changed",
    scope: "user",
    organizationId: null,
    actorUserId: annaId,
    serviceMode: false,
    impersonatedBy: null,
    payload: { userId: annaId, method: "change", otherSessionsRevoked },
  };
}

async function resetFactor(): Promise<void> {
  await applyTwoFactorReset({ userId: annaId, actorIsSuperadmin: false });
}

beforeEach(async () => {
  clearDatabaseMoment();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  await resetDatabase();
  annaId = (
    await createPasswordUser({ email: ANNA, password: PASSWORD, factor: "on" })
  ).id;
  received.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a password change refused after the new password was stored", () => {
  it.each([
    [
      "the factor is reset before the new session",
      NEW_SESSION_STORED,
      resetFactor,
    ],
    [
      "the factor is reset as the password is stored",
      NEW_PASSWORD_STORED,
      resetFactor,
    ],
    [
      "the user is signed out everywhere before the new session",
      NEW_SESSION_STORED,
      () => purgeSessions(annaId),
    ],
  ])(
    "%s: one event that no other session was ended",
    async (_case, moment, end) => {
      const browser = await annaSignedIn();
      const change = vi.fn(end);
      atDatabaseMoment(moment, change);

      const response = await changePassword(browser);

      expect(change).toHaveBeenCalledTimes(1);
      expect(response.ok).toBe(false);
      expect(await passwordWorks(NEW_PASSWORD)).toBe(true);
      expect(received).toEqual([passwordChanged(false)]);
    },
  );
});

describe("a password change that succeeds", () => {
  it.each([
    [true, true],
    [false, false],
  ])(
    "with revokeOtherSessions %s: one event",
    async (revokeOtherSessions, otherSessionsRevoked) => {
      const browser = await annaSignedIn();

      expect(
        (await changePassword(browser, { revokeOtherSessions })).status,
      ).toBe(200);

      expect(received).toEqual([passwordChanged(otherSessionsRevoked)]);
    },
  );
});

describe("a password change refused before the new password was stored", () => {
  it("because the user was signed out during the hash: no event", async () => {
    const browser = await annaSignedIn();
    const { password } = await auth.$context;
    const hash = password.hash;
    vi.spyOn(password, "hash").mockImplementationOnce(async (value) => {
      const hashed = await hash(value);
      await purgeSessions(annaId);
      return hashed;
    });

    expect((await changePassword(browser)).status).toBe(401);

    expect(received).toEqual([]);
    expect(await passwordWorks(PASSWORD)).toBe(true);
  });

  it.each([
    ["the current password is wrong", { currentPassword: "Password-124" }],
    ["the new password is too short", { newPassword: "short" }],
  ])("because %s: no event", async (_case, body) => {
    const browser = await annaSignedIn();

    expect((await changePassword(browser, body)).status).toBe(400);

    expect(received).toEqual([]);
    expect(await passwordWorks(PASSWORD)).toBe(true);
  });
});
