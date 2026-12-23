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
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
  CODE_RESERVED,
} from "@/test/integration/database-moment";
import { twoFactorStateOf } from "@/test/integration/two-factor-rows";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const CODE_AT_NOW = "559145";
const WRONG_CODE = "829898";

let annaId: string;
let basiaId: string;

function sendCode(browser: AuthBrowser, code: string): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code });
}

async function bothCookies(): Promise<{
  mixed: AuthBrowser;
  waiting: AuthBrowser;
}> {
  const mixed = openAuthBrowser(auth.handler);
  await mixed.post("/sign-in/email", { email: BASIA, password: PASSWORD });
  expect(await mixed.signedInEmail()).toBe(BASIA);
  const waiting = openAuthBrowser(auth.handler);
  const challenge = await waiting.post("/sign-in/email", {
    email: ANNA,
    password: PASSWORD,
  });
  const [pair = ""] = (
    challenge.headers
      .getSetCookie()
      .find((entry) => /^[^=]*two_factor=./.test(entry)) ?? ""
  ).split(";");
  const separator = pair.indexOf("=");
  expect(separator).toBeGreaterThan(0);
  mixed.setCookie(pair.slice(0, separator), pair.slice(separator + 1));
  return { mixed, waiting };
}

async function endBasiasSessions(): Promise<void> {
  await prisma.session.deleteMany({ where: { userId: basiaId } });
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
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a code sent with the session of one user and the challenge of another", () => {
  it("counts for nobody when the session ends after its user was picked", async () => {
    const { mixed, waiting } = await bothCookies();
    const change = vi.fn(endBasiasSessions);
    atDatabaseMoment(CODE_RESERVED, change);

    const response = await sendCode(mixed, CODE_AT_NOW);

    expect(change).toHaveBeenCalledTimes(1);
    expect(await twoFactorStateOf(annaId)).toEqual({
      twoFactorEnabled: true,
      factorRows: 1,
      sessions: 0,
    });
    expect(await twoFactorStateOf(basiaId)).toEqual({
      twoFactorEnabled: false,
      factorRows: 1,
      sessions: 0,
    });
    expect(await mixed.signedInEmail()).toBeNull();
    expect(response.status).toBe(401);
    expect((await sendCode(waiting, CODE_AT_NOW)).status).toBe(200);
    expect(await waiting.signedInEmail()).toBe(ANNA);
  });

  it("does not count a wrong code against the other user", async () => {
    const { mixed } = await bothCookies();
    const change = vi.fn(endBasiasSessions);
    atDatabaseMoment(CODE_RESERVED, change);

    const response = await sendCode(mixed, WRONG_CODE);

    expect(change).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(401);
    expect(
      await prisma.twoFactor.findUniqueOrThrow({
        where: { userId: annaId },
        select: { failedVerificationCount: true },
      }),
    ).toEqual({ failedVerificationCount: 0 });
  });

  it("belongs to the signed-in user, and the other one can still use the same code", async () => {
    const { mixed, waiting } = await bothCookies();

    expect((await sendCode(mixed, CODE_AT_NOW)).status).toBe(200);

    expect(await mixed.signedInEmail()).toBe(BASIA);
    expect(await twoFactorStateOf(basiaId)).toEqual({
      twoFactorEnabled: true,
      factorRows: 1,
      sessions: 1,
    });
    expect((await twoFactorStateOf(annaId)).sessions).toBe(0);
    expect((await sendCode(waiting, CODE_AT_NOW)).status).toBe(200);
    expect(await waiting.signedInEmail()).toBe(ANNA);
  });

  it("belongs to the waiting user when the session ended before the request", async () => {
    const { mixed } = await bothCookies();
    await endBasiasSessions();

    expect((await sendCode(mixed, CODE_AT_NOW)).status).toBe(200);

    expect(await mixed.signedInEmail()).toBe(ANNA);
    expect(await twoFactorStateOf(basiaId)).toEqual({
      twoFactorEnabled: false,
      factorRows: 1,
      sessions: 0,
    });
  });
});
