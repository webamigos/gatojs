import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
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
  moduleSubscribers: [],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import {
  applyTwoFactorReset,
  purgeSessions,
} from "@/features/users/services/commands/account-write";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { createSession, resetDatabase } from "@/test/integration/database";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
  FACTOR_CONFIRMED,
  FACTOR_READ,
  NEW_PASSWORD_STORED,
  NEW_SESSION_STORED,
  type DatabaseMoment,
} from "@/test/integration/database-moment";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const CELINA = "celina@example.com";
const NEW_PASSWORD = "New-password-456";
const CODE_AT_NOW = "559145";
const USABLE_FACTORS = ["off", "on and confirmed"];

let annaId: string;
let basiaId: string;
let celinaId: string;

type PauseAt = (change: () => Promise<void>) => Promise<void>;

function at(moment: DatabaseMoment): PauseAt {
  return async (change) => atDatabaseMoment(moment, change);
}

const atPasswordCheck: PauseAt = async (change) => {
  const { password } = await auth.$context;
  const verify = password.verify;
  vi.spyOn(password, "verify").mockImplementationOnce(async (input) => {
    const valid = await verify(input);
    await change();
    return valid;
  });
};

async function signedIn(email: string, code?: string): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  await browser.post("/sign-in/email", { email, password: PASSWORD });
  if (code !== undefined) {
    await browser.post("/two-factor/verify-totp", { code });
  }
  expect(await browser.signedInEmail()).toBe(email);
  return browser;
}

function turnOff(browser: AuthBrowser): Promise<Response> {
  return browser.post("/two-factor/disable", { password: PASSWORD });
}

function sendFirstCode(browser: AuthBrowser): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code: CODE_AT_NOW });
}

function changePassword(browser: AuthBrowser): Promise<Response> {
  return browser.post("/change-password", {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });
}

async function resetPasswordByMail(userId: string): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier: "reset-password:fixture-reset-token",
      value: userId,
      expiresAt: new Date("2027-01-15T11:00:00.000Z"),
    },
  });
  const response = await openAuthBrowser(auth.handler).post("/reset-password", {
    token: "fixture-reset-token",
    newPassword: NEW_PASSWORD,
  });
  expect(response.status).toBe(200);
}

async function sessionIdsOf(userId: string): Promise<string[]> {
  const sessions = await prisma.session.findMany({
    where: { userId },
    select: { id: true },
  });
  return sessions.map(({ id }) => id);
}

async function factorOf(userId: string): Promise<string> {
  const { twoFactorEnabled, twoFactor } = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactor: { select: { verified: true } },
    },
  });
  if (twoFactorEnabled !== true) {
    return "off";
  }
  return twoFactor?.verified === true
    ? "on and confirmed"
    : "on without a confirmed row";
}

function sessionCookies(response: Response): string[] {
  return response.headers
    .getSetCookie()
    .filter((entry) => /^[^=]*session_(token|data)[^=]*=[^;]/.test(entry));
}

async function expectEnded(
  userId: string,
  browser: AuthBrowser,
  response: Response,
): Promise<void> {
  expect(await sessionIdsOf(userId)).toEqual([]);
  expect(await browser.signedInEmail()).toBeNull();
  expect(sessionCookies(response)).toEqual([]);
  expect(response.ok).toBe(false);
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
  basiaId = (
    await createPasswordUser({
      email: BASIA,
      password: PASSWORD,
      factor: "unconfirmed",
    })
  ).id;
  celinaId = (
    await createPasswordUser({
      email: CELINA,
      password: PASSWORD,
      factor: "on",
    })
  ).id;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

const ENDINGS = [
  { ending: "the password is reset by mail", end: resetPasswordByMail },
  {
    ending: "an admin signs the user out everywhere",
    end: (userId: string) => purgeSessions(userId),
  },
];

describe.each(ENDINGS)("$ending", ({ end }) => {
  it.each([
    ["while the password is being checked", atPasswordCheck],
    ["just before the new session is stored", at(NEW_SESSION_STORED)],
  ])("%s to turn the factor off: no session", async (_moment, pauseAt) => {
    const browser = await signedIn(ANNA, CODE_AT_NOW);
    const change = vi.fn(() => end(annaId));
    await pauseAt(change);

    const response = await turnOff(browser);

    expect(change).toHaveBeenCalledTimes(1);
    await expectEnded(annaId, browser, response);
    expect(USABLE_FACTORS).toContain(await factorOf(annaId));
  });

  it.each([
    ["while the first code is being checked", at(FACTOR_READ)],
    ["just before the new session is stored", at(NEW_SESSION_STORED)],
  ])("%s to turn the factor on: no session", async (_moment, pauseAt) => {
    const browser = await signedIn(BASIA);
    const change = vi.fn(() => end(basiaId));
    await pauseAt(change);

    const response = await sendFirstCode(browser);

    expect(change).toHaveBeenCalledTimes(1);
    await expectEnded(basiaId, browser, response);
    expect(USABLE_FACTORS).toContain(await factorOf(basiaId));
  });
});

describe("an admin signs the user out everywhere during a password change", () => {
  it.each([
    [
      "with the factor, as the new password is stored",
      ANNA,
      NEW_PASSWORD_STORED,
    ],
    [
      "with the factor, before the new session is stored",
      ANNA,
      NEW_SESSION_STORED,
    ],
    [
      "without the factor, as the new password is stored",
      BASIA,
      NEW_PASSWORD_STORED,
    ],
    [
      "without the factor, before the new session is stored",
      BASIA,
      NEW_SESSION_STORED,
    ],
  ])("%s: no session", async (_case, email, moment) => {
    const [userId, code] =
      email === ANNA ? [annaId, CODE_AT_NOW] : [basiaId, undefined];
    const browser = await signedIn(email, code);
    const change = vi.fn(() => purgeSessions(userId));
    atDatabaseMoment(moment, change);

    const response = await changePassword(browser);

    expect(change).toHaveBeenCalledTimes(1);
    await expectEnded(userId, browser, response);
  });
});

describe("an admin resets the factor while the first code is being confirmed", () => {
  it.each([
    ["after the code's row was read", FACTOR_READ],
    ["just before the new session is stored", NEW_SESSION_STORED],
    ["just before the row is marked as confirmed", FACTOR_CONFIRMED],
  ])(
    "%s: the factor is off and the password is enough",
    async (_moment, moment) => {
      const browser = await signedIn(BASIA);
      let outcome = "";
      atDatabaseMoment(moment, async () => {
        outcome = await applyTwoFactorReset({
          userId: basiaId,
          actorIsSuperadmin: false,
        });
      });

      const response = await sendFirstCode(browser);

      expect(outcome).toBe("applied");
      expect(await factorOf(basiaId)).toBe("off");
      expect(await prisma.twoFactor.count({ where: { userId: basiaId } })).toBe(
        0,
      );
      await expectEnded(basiaId, browser, response);
      await signedIn(BASIA);
    },
  );
});

describe("a request whose own session was not ended", () => {
  it.each([
    {
      request: "turning the factor off, at the password check",
      email: ANNA,
      pauseAt: atPasswordCheck,
      send: turnOff,
      factor: "off",
    },
    {
      request: "turning the factor off, before the new session",
      email: ANNA,
      pauseAt: at(NEW_SESSION_STORED),
      send: turnOff,
      factor: "off",
    },
    {
      request: "the first code, while it is checked",
      email: BASIA,
      pauseAt: at(FACTOR_READ),
      send: sendFirstCode,
      factor: "on and confirmed",
    },
    {
      request: "the first code, before the new session",
      email: BASIA,
      pauseAt: at(NEW_SESSION_STORED),
      send: sendFirstCode,
      factor: "on and confirmed",
    },
    {
      request: "a password change, as the password is stored",
      email: ANNA,
      pauseAt: at(NEW_PASSWORD_STORED),
      send: changePassword,
      factor: "on and confirmed",
    },
    {
      request: "a password change, before the new session",
      email: ANNA,
      pauseAt: at(NEW_SESSION_STORED),
      send: changePassword,
      factor: "on and confirmed",
    },
  ])(
    "$request: 200 and one new session, although another session and another user's factor end",
    async ({ email, pauseAt, send, factor }) => {
      const [userId, code] =
        email === ANNA ? [annaId, CODE_AT_NOW] : [basiaId, undefined];
      const browser = await signedIn(email, code);
      const [ownSession] = await sessionIdsOf(userId);
      const other = await createSession({ userId, activeOrganizationId: null });
      const change = vi.fn(async () => {
        await prisma.session.deleteMany({ where: { id: other.id } });
        await applyTwoFactorReset({
          userId: celinaId,
          actorIsSuperadmin: false,
        });
      });
      await pauseAt(change);

      const response = await send(browser);

      expect(change).toHaveBeenCalledTimes(1);
      expect(response.status).toBe(200);
      const left = await sessionIdsOf(userId);
      expect(left).toHaveLength(1);
      expect(left).not.toContain(ownSession);
      expect(await browser.signedInEmail()).toBe(email);
      expect(await factorOf(userId)).toBe(factor);
    },
  );
});
