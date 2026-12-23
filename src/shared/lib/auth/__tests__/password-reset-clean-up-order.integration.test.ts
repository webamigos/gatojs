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
import { openAuthBrowser } from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import {
  atDatabaseMoment,
  BEFORE_RESET_CLEAN_UP,
  BETWEEN_RESET_CLEAN_UPS,
  clearDatabaseMoment,
} from "@/test/integration/database-moment";
import {
  BACKUP_CODE_1,
  createPasswordUser,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const ANNA = "anna@example.com";
const NEW_PASSWORD = "New-password-456";
const CODE_AT_NOW = "559145";

let annaId: string;

beforeEach(async () => {
  clearDatabaseMoment();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  await resetDatabase();
  annaId = (
    await createPasswordUser({ email: ANNA, password: PASSWORD, factor: "on" })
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

describe("a valid code sent while a password reset ends the old sign-ins", () => {
  it.each([
    [
      "app code, before the first step",
      BEFORE_RESET_CLEAN_UP,
      "/two-factor/verify-totp",
      CODE_AT_NOW,
    ],
    [
      "app code, between the two steps",
      BETWEEN_RESET_CLEAN_UPS,
      "/two-factor/verify-totp",
      CODE_AT_NOW,
    ],
    [
      "backup code, before the first step",
      BEFORE_RESET_CLEAN_UP,
      "/two-factor/verify-backup-code",
      BACKUP_CODE_1,
    ],
    [
      "backup code, between the two steps",
      BETWEEN_RESET_CLEAN_UPS,
      "/two-factor/verify-backup-code",
      BACKUP_CODE_1,
    ],
  ])("%s: no session stays", async (_case, moment, path, code) => {
    const waiting = openAuthBrowser(auth.handler);
    const signIn = await waiting.post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
    });
    expect(await signIn.json()).toMatchObject({ twoFactorRedirect: true });
    await prisma.verification.create({
      data: {
        identifier: "reset-password:fixture-reset-token",
        value: annaId,
        expiresAt: new Date("2027-01-15T11:00:00.000Z"),
      },
    });
    const sendCode = vi.fn(async () => {
      await waiting.post(path, { code });
    });
    atDatabaseMoment(moment, sendCode);

    const response = await openAuthBrowser(auth.handler).post(
      "/reset-password",
      { token: "fixture-reset-token", newPassword: NEW_PASSWORD },
    );

    expect(response.status).toBe(200);
    expect(sendCode).toHaveBeenCalledTimes(1);
    expect(await prisma.session.count({ where: { userId: annaId } })).toBe(0);
    expect(await waiting.signedInEmail()).toBeNull();
  });
});
