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
  BACKUP_CODE_1,
  createPasswordUser,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const CELINA = "celina@example.com";
const PASSWORD = "Password-123";
const NEW_PASSWORD = "New-password-456";
const CODE_AT_NOW = "559145";
const NEXT_CODE = "160649";
const RESET_TOKEN = "fixture-reset-token";

let annaId: string;
let celinaId: string;

async function waitingForCode(
  email: string,
  password = PASSWORD,
): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  const response = await browser.post("/sign-in/email", { email, password });
  expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
  return browser;
}

async function annaSignedIn(): Promise<AuthBrowser> {
  const browser = await waitingForCode(ANNA);
  await sendCode(browser, CODE_AT_NOW);
  expect(await browser.signedInEmail()).toBe(ANNA);
  return browser;
}

function sendCode(browser: AuthBrowser, code: string): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code });
}

async function resetPassword(token = RESET_TOKEN): Promise<Response> {
  await prisma.verification.create({
    data: {
      identifier: `reset-password:${RESET_TOKEN}`,
      value: annaId,
      expiresAt: new Date("2027-01-15T11:00:00.000Z"),
    },
  });
  return openAuthBrowser(auth.handler).post("/reset-password", {
    token,
    newPassword: NEW_PASSWORD,
  });
}

function changePassword(
  browser: AuthBrowser,
  body: Record<string, unknown> = {},
): Promise<Response> {
  return browser.post("/change-password", {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    ...body,
  });
}

function sessionsOf(userId: string): Promise<number> {
  return prisma.session.count({ where: { userId } });
}

async function expectNoLongerWaiting(response: Response): Promise<void> {
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({
    code: "INVALID_TWO_FACTOR_COOKIE",
  });
}

beforeEach(async () => {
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

describe("a sign-in that waits for a code while the password is reset", () => {
  it("gets no session for a valid app code", async () => {
    const waiting = await waitingForCode(ANNA);
    expect((await resetPassword()).status).toBe(200);

    await expectNoLongerWaiting(await sendCode(waiting, CODE_AT_NOW));

    expect(await sessionsOf(annaId)).toBe(0);
    expect(await waiting.signedInEmail()).toBeNull();
  });

  it("gets no session for a valid backup code", async () => {
    const waiting = await waitingForCode(ANNA);
    expect((await resetPassword()).status).toBe(200);

    await expectNoLongerWaiting(
      await waiting.post("/two-factor/verify-backup-code", {
        code: BACKUP_CODE_1,
      }),
    );

    expect(await sessionsOf(annaId)).toBe(0);
  });

  it("is ended in every browser", async () => {
    const first = await waitingForCode(ANNA);
    const second = await waitingForCode(ANNA);
    expect((await resetPassword()).status).toBe(200);

    await expectNoLongerWaiting(await sendCode(first, CODE_AT_NOW));
    await expectNoLongerWaiting(await sendCode(second, NEXT_CODE));

    expect(await sessionsOf(annaId)).toBe(0);
  });

  it("goes on when it belongs to another user", async () => {
    const waiting = await waitingForCode(CELINA);
    expect((await resetPassword()).status).toBe(200);

    expect((await sendCode(waiting, CODE_AT_NOW)).status).toBe(200);

    expect(await sessionsOf(celinaId)).toBe(1);
  });

  it("goes on when the reset is refused", async () => {
    const waiting = await waitingForCode(ANNA);
    expect((await resetPassword("another-token")).status).toBe(400);

    expect((await sendCode(waiting, CODE_AT_NOW)).status).toBe(200);

    expect(await sessionsOf(annaId)).toBe(1);
  });

  it("can start again with the new password and a code", async () => {
    await waitingForCode(ANNA);
    expect((await resetPassword()).status).toBe(200);

    const again = await waitingForCode(ANNA, NEW_PASSWORD);

    expect((await sendCode(again, CODE_AT_NOW)).status).toBe(200);
    expect(await again.signedInEmail()).toBe(ANNA);
  });
});

describe("a sign-in that waits for a code while the password is changed", () => {
  it.each([
    ["ends the other sessions", { revokeOtherSessions: true }],
    ["keeps the other sessions", { revokeOtherSessions: false }],
    ["does not say what happens to them", {}],
  ])(
    "gets no session for a valid code when the change %s",
    async (_case, body) => {
      const owner = await annaSignedIn();
      const waiting = await waitingForCode(ANNA);
      expect((await changePassword(owner, body)).status).toBe(200);

      await expectNoLongerWaiting(await sendCode(waiting, NEXT_CODE));

      expect(await sessionsOf(annaId)).toBe(1);
      expect(await owner.signedInEmail()).toBe(ANNA);
      expect(await waiting.signedInEmail()).toBeNull();
    },
  );

  it("goes on when it belongs to another user", async () => {
    const owner = await annaSignedIn();
    const waiting = await waitingForCode(CELINA);
    expect(
      (await changePassword(owner, { revokeOtherSessions: true })).status,
    ).toBe(200);

    expect((await sendCode(waiting, CODE_AT_NOW)).status).toBe(200);

    expect(await sessionsOf(celinaId)).toBe(1);
  });

  it("goes on when the change is refused", async () => {
    const owner = await annaSignedIn();
    const waiting = await waitingForCode(ANNA);
    expect(
      (await changePassword(owner, { currentPassword: "Password-124" })).status,
    ).toBe(400);

    expect((await sendCode(waiting, NEXT_CODE)).status).toBe(200);

    expect(await sessionsOf(annaId)).toBe(2);
  });
});
