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
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const BOSS = "boss@example.com";
const PASSWORD = "Password-123";
const NEW_PASSWORD = "New-password-456";
const CODE_AT_NOW = "559145";
const WRONG_CODE = "829898";
const RESET_TOKEN = "fixture-reset-token";

const FROM_OTHERS = ["basia", "other admin as basia"];
const EVERYTHING = ["basia", "boss as basia", "other admin as basia"];

let bossId: string;
let boss: AuthBrowser;

async function storeSession(input: {
  token: string;
  userId: string;
  impersonatedBy: string | null;
}): Promise<void> {
  await prisma.session.create({
    data: { ...input, expiresAt: new Date("2027-01-15T10:30:00.000Z") },
  });
}

async function sessionsNotOfBoss(): Promise<string[]> {
  const sessions = await prisma.session.findMany({
    where: { userId: { not: bossId } },
    select: { token: true },
    orderBy: { token: "asc" },
  });
  return sessions.map(({ token }) => token);
}

function changePassword(body: Record<string, unknown>): Promise<Response> {
  return boss.post("/change-password", {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    ...body,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  await resetDatabase();
  bossId = (
    await createPasswordUser({
      email: BOSS,
      password: PASSWORD,
      factor: "unconfirmed",
      role: "admin",
    })
  ).id;
  const otherAdmin = await createPasswordUser({
    email: "other@example.com",
    password: PASSWORD,
    factor: "none",
    role: "admin",
  });
  const basia = await createPasswordUser({
    email: "basia@example.com",
    password: PASSWORD,
    factor: "none",
  });
  await storeSession({
    token: "basia",
    userId: basia.id,
    impersonatedBy: null,
  });
  await storeSession({
    token: "boss as basia",
    userId: basia.id,
    impersonatedBy: bossId,
  });
  await storeSession({
    token: "other admin as basia",
    userId: basia.id,
    impersonatedBy: otherAdmin.id,
  });
  boss = openAuthBrowser(auth.handler);
  await boss.post("/sign-in/email", { email: BOSS, password: PASSWORD });
  expect(await boss.signedInEmail()).toBe(BOSS);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("sessions in which an admin acts as another user", () => {
  it("end when the admin turns the factor on, and the current session stays", async () => {
    const response = await boss.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect(response.status).toBe(200);
    expect(await sessionsNotOfBoss()).toEqual(FROM_OTHERS);
    expect(await boss.signedInEmail()).toBe(BOSS);
    expect(await prisma.session.count({ where: { userId: bossId } })).toBe(1);
  });

  it("stay when the first code is wrong", async () => {
    const response = await boss.post("/two-factor/verify-totp", {
      code: WRONG_CODE,
    });

    expect(response.status).toBe(401);
    expect(await sessionsNotOfBoss()).toEqual(EVERYTHING);
  });

  it("end when the admin changes the password and ends the other sessions", async () => {
    const response = await changePassword({ revokeOtherSessions: true });

    expect(response.status).toBe(200);
    expect(await sessionsNotOfBoss()).toEqual(FROM_OTHERS);
    expect(await boss.signedInEmail()).toBe(BOSS);
  });

  it("stay when the admin changes the password and keeps the other sessions", async () => {
    const response = await changePassword({ revokeOtherSessions: false });

    expect(response.status).toBe(200);
    expect(await sessionsNotOfBoss()).toEqual(EVERYTHING);
  });

  it("stay when the password change is refused", async () => {
    const response = await changePassword({
      currentPassword: "Password-124",
      revokeOtherSessions: true,
    });

    expect(response.status).toBe(400);
    expect(await sessionsNotOfBoss()).toEqual(EVERYTHING);
  });

  it("end when the admin's password is reset", async () => {
    await prisma.verification.create({
      data: {
        identifier: `reset-password:${RESET_TOKEN}`,
        value: bossId,
        expiresAt: new Date("2027-01-15T11:00:00.000Z"),
      },
    });

    const response = await openAuthBrowser(auth.handler).post(
      "/reset-password",
      { token: RESET_TOKEN, newPassword: NEW_PASSWORD },
    );

    expect(response.status).toBe(200);
    expect(await sessionsNotOfBoss()).toEqual(FROM_OTHERS);
    expect(await boss.signedInEmail()).toBeNull();
  });
});
