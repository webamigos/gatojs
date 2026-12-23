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
import { clearDatabaseMoment } from "@/test/integration/database-moment";
import { holdFactorRow } from "@/test/integration/held-factor-row";
import { pause } from "@/test/integration/pause";
import { twoFactorStateOf } from "@/test/integration/two-factor-rows";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const ANNA = "anna@example.com";
const CELINA = "celina@example.com";
const CODE_AT_NOW = "559145";
const NEXT_CODE = "160649";
const NO_ANSWER = "no answer while the other attempt runs" as const;
const TRY_AGAIN = { status: 429, code: "TWO_FACTOR_TRY_AGAIN" };

interface Answer {
  status: number;
  code: string | undefined;
}

let annaId: string;
let celinaId: string;

async function send(
  browser: AuthBrowser,
  path: string,
  body: Record<string, unknown>,
): Promise<Answer> {
  const response = await browser.post(path, body);
  const { code } = (await response.json()) as { code?: string };
  return { status: response.status, code };
}

function turnOff(browser: AuthBrowser, password = PASSWORD): Promise<Answer> {
  return send(browser, "/two-factor/disable", { password });
}

async function waitingForCode(email: string): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  const response = await browser.post("/sign-in/email", {
    email,
    password: PASSWORD,
  });
  expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
  return browser;
}

async function annaSignedIn(): Promise<AuthBrowser> {
  const browser = await waitingForCode(ANNA);
  await browser.post("/two-factor/verify-totp", { code: CODE_AT_NOW });
  expect(await browser.signedInEmail()).toBe(ANNA);
  return browser;
}

function whileInProgress(
  call: Promise<Answer>,
): Promise<Answer | typeof NO_ANSWER> {
  return Promise.race([call, pause(3_000).then(() => NO_ANSWER)]);
}

async function holdPasswordCheck() {
  const reached = Promise.withResolvers<void>();
  const resumed = Promise.withResolvers<void>();
  const { password } = await auth.$context;
  const verify = password.verify;
  vi.spyOn(password, "verify").mockImplementationOnce(async (input) => {
    const valid = await verify(input);
    reached.resolve();
    await resumed.promise;
    return valid;
  });
  return { reached: reached.promise, resume: resumed.resolve };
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

describe("turning the factor off while a code of the same user is being checked", () => {
  it.each([
    ["app code", "/two-factor/verify-totp", "000001"],
    ["backup code", "/two-factor/verify-backup-code", "wrong-00001"],
  ])(
    "%s: told to try again, nothing changes, and it works right after",
    async (_kind, path, wrongCode) => {
      const owner = await annaSignedIn();
      const waiting = await waitingForCode(ANNA);
      const hold = await holdFactorRow(annaId);
      const calls: Promise<Answer>[] = [];
      let answer: Answer | typeof NO_ANSWER;
      let stateMeanwhile: unknown;
      try {
        calls.push(send(waiting, path, { code: wrongCode }));
        await hold.waitForBlocked(1);
        const turningOff = turnOff(owner);
        calls.push(turningOff);
        answer = await whileInProgress(turningOff);
        stateMeanwhile = await twoFactorStateOf(annaId);
      } finally {
        await hold.release();
        await Promise.allSettled(calls);
      }

      expect(answer).toEqual(TRY_AGAIN);
      expect(stateMeanwhile).toEqual({
        twoFactorEnabled: true,
        factorRows: 1,
        sessions: 1,
      });
      expect((await calls[0])?.status).toBe(401);
      expect(await owner.signedInEmail()).toBe(ANNA);
      expect((await turnOff(owner)).status).toBe(200);
      expect(await twoFactorStateOf(annaId)).toEqual({
        twoFactorEnabled: false,
        factorRows: 0,
        sessions: 1,
      });
    },
    60_000,
  );

  it("of another user works", async () => {
    const owner = await annaSignedIn();
    const waiting = await waitingForCode(CELINA);
    const hold = await holdFactorRow(celinaId);
    let checking: Promise<Answer> | undefined;
    let answer: Answer | typeof NO_ANSWER;
    try {
      checking = send(waiting, "/two-factor/verify-totp", { code: "000001" });
      await hold.waitForBlocked(1);
      answer = await whileInProgress(turnOff(owner));
    } finally {
      await hold.release();
      await Promise.allSettled([checking]);
    }

    expect(answer).toEqual({ status: 200, code: undefined });
    expect(await twoFactorStateOf(annaId)).toEqual({
      twoFactorEnabled: false,
      factorRows: 0,
      sessions: 1,
    });
  }, 60_000);
});

describe("turning the factor off", () => {
  it("is an attempt itself: a right code sent meanwhile is told to try again", async () => {
    const owner = await annaSignedIn();
    const waiting = await waitingForCode(ANNA);
    const check = await holdPasswordCheck();
    const turningOff = turnOff(owner);
    let answer: Answer | typeof NO_ANSWER;
    try {
      await Promise.race([check.reached, turningOff]);
      answer = await whileInProgress(
        send(waiting, "/two-factor/verify-totp", { code: NEXT_CODE }),
      );
    } finally {
      check.resume();
      await Promise.allSettled([turningOff]);
    }

    expect(answer).toEqual(TRY_AGAIN);
    expect((await turningOff).status).toBe(200);
    expect(await twoFactorStateOf(annaId)).toEqual({
      twoFactorEnabled: false,
      factorRows: 0,
      sessions: 1,
    });
  }, 60_000);

  it("works right after a wrong password", async () => {
    const owner = await annaSignedIn();

    expect(await turnOff(owner, "Password-124")).toEqual({
      status: 400,
      code: "INVALID_PASSWORD",
    });
    expect(await turnOff(owner)).toEqual({ status: 200, code: undefined });

    expect(await twoFactorStateOf(annaId)).toEqual({
      twoFactorEnabled: false,
      factorRows: 0,
      sessions: 1,
    });
  });
});
