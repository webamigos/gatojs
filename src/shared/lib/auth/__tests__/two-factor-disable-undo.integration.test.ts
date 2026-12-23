import { inspect } from "node:util";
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

import { auth } from "@/shared/lib/auth";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { createSession, resetDatabase } from "@/test/integration/database";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
  NEW_SESSION_STORED,
  type DatabaseMoment,
} from "@/test/integration/database-moment";
import {
  BACKUP_CODE_1,
  createPasswordUser,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const CELINA = "celina@example.com";
const DAREK = "darek@example.com";
const CODE_AT_NOW = "559145";
const NEXT_CODE = "160649";

const FACTOR_PUT_BACK: DatabaseMoment = {
  when: "before",
  matches: ({ client, model, operation }) =>
    client === "app" && model === "TwoFactor" && operation.startsWith("create"),
};

let annaId: string;
let basiaId: string;
let celinaId: string;
let celinaSessionId: string;
let darekId: string;

async function passwordSignIn(email: string): Promise<{
  browser: AuthBrowser;
  asksForCode: boolean;
}> {
  const browser = openAuthBrowser(auth.handler);
  const response = await browser.post("/sign-in/email", {
    email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { twoFactorRedirect?: boolean };
  return { browser, asksForCode: body.twoFactorRedirect === true };
}

async function signedIn(email: string, code?: string): Promise<AuthBrowser> {
  const { browser } = await passwordSignIn(email);
  if (code !== undefined) {
    await browser.post("/two-factor/verify-totp", { code });
  }
  expect(await browser.signedInEmail()).toBe(email);
  return browser;
}

function turnOff(browser: AuthBrowser, password = PASSWORD): Promise<Response> {
  return browser.post("/two-factor/disable", { password });
}

function storedFactorOf(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { twoFactorEnabled: true, twoFactor: true },
  });
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

function silencedErrors() {
  return vi.spyOn(logger, "error").mockImplementation(() => undefined);
}

function refusedWrite(message: string) {
  return vi.fn(async () => {
    throw new Error(message);
  });
}

beforeEach(async () => {
  clearDatabaseMoment();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  await resetDatabase();
  const create = async (email: string, factor: "on" | "unconfirmed" | "none") =>
    (await createPasswordUser({ email, password: PASSWORD, factor })).id;
  annaId = await create(ANNA, "on");
  basiaId = await create(BASIA, "unconfirmed");
  celinaId = await create(CELINA, "on");
  darekId = await create(DAREK, "none");
  celinaSessionId = (
    await createSession({ userId: celinaId, activeOrganizationId: null })
  ).id;
});

afterEach(() => {
  clearDatabaseMoment();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("turning the factor off fails after it was removed", () => {
  async function failWhileTurningOff(browser: AuthBrowser): Promise<Response> {
    const failure = refusedWrite("session write refused");
    atDatabaseMoment(NEW_SESSION_STORED, failure);
    const response = await turnOff(browser);
    expect(failure).toHaveBeenCalledTimes(1);
    return response;
  }

  it("the same secret, backup codes and state are back, and the user's sessions end", async () => {
    const logged = silencedErrors();
    const browser = await signedIn(ANNA, CODE_AT_NOW);
    await createSession({ userId: annaId, activeOrganizationId: null });
    const before = await storedFactorOf(annaId);
    const celinaBefore = await storedFactorOf(celinaId);

    const response = await failWhileTurningOff(browser);

    expect(response.status).toBe(500);
    const after = await storedFactorOf(annaId);
    expect(after).toEqual(before);
    expect(after).toMatchObject({
      twoFactorEnabled: true,
      twoFactor: { userId: annaId, verified: true },
    });
    expect(await sessionsOf(annaId)).toBe(0);
    expect(await browser.signedInEmail()).toBeNull();
    expect(await storedFactorOf(celinaId)).toEqual(celinaBefore);
    expect(await prisma.session.count({ where: { id: celinaSessionId } })).toBe(
      1,
    );
    expect(
      logged.mock.calls.filter(([message]) => message.startsWith("[AUTH]")),
    ).toEqual([]);
  });

  it.each([
    ["the app", "/two-factor/verify-totp", NEXT_CODE],
    ["the backup codes", "/two-factor/verify-backup-code", BACKUP_CODE_1],
  ])(
    "the next sign-in asks for a code, and one from %s works",
    async (_source, path, code) => {
      silencedErrors();
      await failWhileTurningOff(await signedIn(ANNA, CODE_AT_NOW));

      const { browser, asksForCode } = await passwordSignIn(ANNA);

      expect(asksForCode).toBe(true);
      expect(await browser.signedInEmail()).toBeNull();
      expect((await browser.post(path, { code })).status).toBe(200);
      expect(await browser.signedInEmail()).toBe(ANNA);
    },
  );

  it("an enrolment that was never confirmed is back unconfirmed", async () => {
    silencedErrors();
    const browser = await signedIn(BASIA);
    const before = await storedFactorOf(basiaId);

    await failWhileTurningOff(browser);

    const after = await storedFactorOf(basiaId);
    expect(after).toEqual(before);
    expect(after).toMatchObject({
      twoFactorEnabled: false,
      twoFactor: { verified: false },
    });
    expect((await passwordSignIn(BASIA)).asksForCode).toBe(false);
  });

  it("a user who never had a factor gets none", async () => {
    const logged = silencedErrors();
    const browser = await signedIn(DAREK);

    await failWhileTurningOff(browser);

    expect(await storedFactorOf(darekId)).toEqual({
      twoFactorEnabled: false,
      twoFactor: null,
    });
    expect(await sessionsOf(darekId)).toBe(1);
    expect(
      logged.mock.calls.filter(([message]) => message.startsWith("[AUTH]")),
    ).toEqual([]);
  });

  it("a factor that cannot be put back is logged with the user and without its secret", async () => {
    const logged = silencedErrors();
    const browser = await signedIn(ANNA, CODE_AT_NOW);
    const { twoFactor } = await storedFactorOf(annaId);
    const restoreFailure = refusedWrite("factor write refused");
    atDatabaseMoment(NEW_SESSION_STORED, async () => {
      atDatabaseMoment(FACTOR_PUT_BACK, restoreFailure);
      throw new Error("session write refused");
    });

    const response = await turnOff(browser);

    expect(restoreFailure).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(500);
    expect(
      logged.mock.calls.filter(([message]) => message.startsWith("[AUTH]")),
    ).toEqual([
      [
        expect.any(String),
        {
          userId: annaId,
          error: expect.objectContaining({ message: "factor write refused" }),
        },
      ],
    ]);
    const written = inspect(logged.mock.calls, { depth: null });
    expect(twoFactor?.secret).toMatch(/\S{20}/);
    expect(written).not.toContain(twoFactor?.secret);
    expect(written).not.toContain(twoFactor?.backupCodes);
  });
});

describe("turning the factor off is refused before it was removed", () => {
  it("a wrong password leaves the factor and the session and logs no failed undo", async () => {
    const logged = silencedErrors();
    const browser = await signedIn(ANNA, CODE_AT_NOW);
    const before = await storedFactorOf(annaId);

    const response = await turnOff(browser, "Password-124");

    expect(response.status).toBe(400);
    expect(await storedFactorOf(annaId)).toEqual(before);
    expect(await browser.signedInEmail()).toBe(ANNA);
    expect(
      logged.mock.calls.filter(([message]) => message.startsWith("[AUTH]")),
    ).toEqual([]);
  });

  it("a session ended during the password check leaves the factor on, and the next sign-in asks for a code", async () => {
    const browser = await signedIn(ANNA, CODE_AT_NOW);
    const before = await storedFactorOf(annaId);
    const { password } = await auth.$context;
    const verify = password.verify;
    vi.spyOn(password, "verify").mockImplementationOnce(async (input) => {
      const valid = await verify(input);
      await prisma.session.deleteMany({ where: { userId: annaId } });
      return valid;
    });

    const response = await turnOff(browser);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "SESSION_EXPIRED" });
    expect(await storedFactorOf(annaId)).toEqual(before);
    expect(await sessionsOf(annaId)).toBe(0);
    expect((await passwordSignIn(ANNA)).asksForCode).toBe(true);
  });
});
