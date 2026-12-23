import { inspect } from "node:util";
import { symmetricEncrypt } from "better-auth/crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings, request } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  request: { cookie: "" },
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: request.cookie }),
}));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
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
import { createOrganization, resetDatabase } from "@/test/integration/database";
import {
  createPasswordUser,
  storeKnownSecret,
} from "@/test/integration/two-factor-user";
import { captureLogs } from "@/test/logs";
import { getTwoFactorStateQuery } from "../two-factor-state-query";

const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const PASSWORD = "Password-123";

let anna: { id: string; passwordAccountId: string };
let basia: { id: string; passwordAccountId: string };

function openPage(): AuthBrowser {
  return openAuthBrowser((incoming) => {
    request.cookie = incoming.headers.get("cookie") ?? "";
    return auth.handler(incoming);
  });
}

async function signInBasia(): Promise<AuthBrowser> {
  const browser = openPage();
  await browser.post("/sign-in/email", { email: BASIA, password: PASSWORD });
  expect(await browser.signedInEmail()).toBe(BASIA);
  return browser;
}

async function signInAnna(): Promise<AuthBrowser> {
  const browser = openPage();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-15T10:00:00Z") });
  await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
  await browser.post("/two-factor/verify-totp", { code: "559145" });
  expect(await browser.signedInEmail()).toBe(ANNA);
  return browser;
}

async function storeCodes(userId: string, codes: string): Promise<void> {
  const key = (await auth.$context).secretConfig;
  await prisma.twoFactor.update({
    where: { userId },
    data: { backupCodes: await symmetricEncrypt({ key, data: codes }) },
  });
}

async function totpAddress(response: Response): Promise<string> {
  const { totpURI } = (await response.json()) as { totpURI: string };
  expect(totpURI).toMatch(/^otpauth:\/\/totp\//);
  return totpURI;
}

beforeEach(async () => {
  vi.useRealTimers();
  await resetDatabase();
  request.cookie = "";
  anna = await createPasswordUser({
    email: ANNA,
    password: PASSWORD,
    factor: "on",
  });
  basia = await createPasswordUser({
    email: BASIA,
    password: PASSWORD,
    factor: "none",
  });
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: anna.id, role: "owner" },
      { userId: basia.id, role: "member" },
    ],
  });
});

afterAll(async () => {
  vi.useRealTimers();
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("getTwoFactorStateQuery reads only the signed-in user", () => {
  it("is off for Basia and on for Anna in the same organization", async () => {
    await signInBasia();
    expect(await getTwoFactorStateQuery()).toStrictEqual({ status: "off" });

    await signInAnna();
    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "on",
      remainingBackupCodes: 2,
    });
  });

  it("counts the codes of the signed-in user, not of the other one", async () => {
    const browser = await signInBasia();
    await browser.post("/two-factor/enable", { password: PASSWORD });
    await prisma.twoFactor.update({
      where: { userId: basia.id },
      data: { verified: true },
    });
    await prisma.user.update({
      where: { id: basia.id },
      data: { twoFactorEnabled: true },
    });
    await storeCodes(
      basia.id,
      '["Aa1Bb-Cc2Dd","Ee3Ff-Gg4Hh","Ii5Jj-Kk6Ll","Mm7Nn-Oo8Pp","Qq9Rr-Ss0Tt","Uu1Vv-Ww2Xx","Yy3Zz-Ab4Cd"]',
    );

    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "on",
      remainingBackupCodes: 7,
    });
  });

  it("does not take the password of another user for an own one", async () => {
    await signInBasia();
    await prisma.account.delete({ where: { id: basia.passwordAccountId } });

    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "needs-password",
    });
  });

  it("shows the state of the user an administrator acts as, not of the administrator", async () => {
    await signInBasia();
    await prisma.session.updateMany({
      where: { userId: basia.id },
      data: { impersonatedBy: anna.id },
    });

    expect(await getTwoFactorStateQuery()).toStrictEqual({ status: "off" });
  });

  it("takes no argument that could name another user", () => {
    expect(getTwoFactorStateQuery).toHaveLength(0);
  });
});

describe("getTwoFactorStateQuery without a password", () => {
  it("needs a password when the only account is a social one", async () => {
    await signInBasia();
    await prisma.account.update({
      where: { id: basia.passwordAccountId },
      data: { providerId: "github", accountId: "gh-1", password: null },
    });

    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "needs-password",
    });
  });

  it("needs a password when the password account holds none", async () => {
    await signInBasia();
    await prisma.account.update({
      where: { id: basia.passwordAccountId },
      data: { password: null },
    });

    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "needs-password",
    });
  });

  it("does not count a value stored on a social account as a password", async () => {
    await signInBasia();
    await prisma.account.update({
      where: { id: basia.passwordAccountId },
      data: { providerId: "github", accountId: "gh-1" },
    });

    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "needs-password",
    });
  });

  it("is off when a social account stands next to the password", async () => {
    await signInBasia();
    await prisma.account.create({
      data: { userId: basia.id, providerId: "github", accountId: "gh-1" },
    });

    expect(await getTwoFactorStateQuery()).toStrictEqual({ status: "off" });
  });
});

describe("getTwoFactorStateQuery through an enrolment", () => {
  it("stays off until the first code, and starting again gives a new key", async () => {
    const browser = await signInBasia();
    const first = await totpAddress(
      await browser.post("/two-factor/enable", { password: PASSWORD }),
    );
    expect(await getTwoFactorStateQuery()).toStrictEqual({ status: "off" });

    const second = await totpAddress(
      await browser.post("/two-factor/enable", { password: PASSWORD }),
    );

    expect(second).not.toBe(first);
    expect(await getTwoFactorStateQuery()).toStrictEqual({ status: "off" });
  });

  it("is on with ten codes after the first code and off after turning off", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2027-01-15T10:00:00Z"),
    });
    const browser = await signInBasia();
    await browser.post("/two-factor/enable", { password: PASSWORD });
    await storeKnownSecret(basia.id);
    await browser.post("/two-factor/verify-totp", { code: "559145" });
    await browser.signedInEmail();

    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "on",
      remainingBackupCodes: 10,
    });

    await browser.post("/two-factor/disable", { password: PASSWORD });
    await browser.signedInEmail();
    expect(await getTwoFactorStateQuery()).toStrictEqual({ status: "off" });
  });

  it("is still on when every backup code is used", async () => {
    await signInAnna();
    await storeCodes(anna.id, "[]");

    expect(await getTwoFactorStateQuery()).toStrictEqual({
      status: "on",
      remainingBackupCodes: 0,
    });
  });
});

describe("getTwoFactorStateQuery with unreadable backup codes", () => {
  async function stateWithLogs(backupCodes: string) {
    await signInAnna();
    await prisma.twoFactor.update({
      where: { userId: anna.id },
      data: { backupCodes },
    });
    const logs = captureLogs({ level: "warn" });
    try {
      return { state: await getTwoFactorStateQuery(), records: logs.records };
    } finally {
      logs.restore();
    }
  }

  it("is on with no codes left after the secret has changed, and logs the failure without the stored value", async () => {
    const stored = await symmetricEncrypt({
      key: "another-secret-of-at-least-32-characters",
      data: '["aB3dE-fG7hJ","Kx9Lm-2PqRs"]',
    });

    const { state, records } = await stateWithLogs(stored);

    expect(state).toStrictEqual({ status: "on", remainingBackupCodes: 0 });
    expect(records).toMatchObject([
      {
        message: expect.stringMatching(/^\[AUTH\] \S/),
        attributes: { userId: anna.id, "error.type": expect.any(String) },
      },
    ]);
    const logged = inspect(records, { depth: null, maxStringLength: null });
    expect(logged).not.toContain(stored);
    expect(logged).not.toContain("aB3dE");
    expect(logged).not.toContain("Kx9Lm");
  });

  it("is on with no codes left when the decrypted value is not a list, and logs no code", async () => {
    const stored = await symmetricEncrypt({
      key: (await auth.$context).secretConfig,
      data: "aB3dE-fG7hJ",
    });

    const { state, records } = await stateWithLogs(stored);

    expect(state).toStrictEqual({ status: "on", remainingBackupCodes: 0 });
    expect(records).toMatchObject([
      {
        message: expect.stringMatching(/^\[AUTH\] \S/),
        attributes: { userId: anna.id, "error.type": expect.any(String) },
      },
    ]);
    const logged = inspect(records, { depth: null, maxStringLength: null });
    expect(logged).not.toContain(stored);
    expect(logged).not.toContain("aB3dE");
  });
});

describe("getTwoFactorStateQuery with a flag that has no factor behind it", () => {
  it("is on with no codes left and logs nothing", async () => {
    await signInAnna();
    await prisma.twoFactor.delete({ where: { userId: anna.id } });
    const logs = captureLogs({ level: "warn" });
    try {
      expect(await getTwoFactorStateQuery()).toStrictEqual({
        status: "on",
        remainingBackupCodes: 0,
      });
    } finally {
      logs.restore();
    }

    expect(logs.records).toEqual([]);
  });
});

describe("getTwoFactorStateQuery without a context", () => {
  it("throws without a session", async () => {
    await expect(getTwoFactorStateQuery()).rejects.toThrow("NEXT_REDIRECT");
  });

  it("throws without an active organization, as every query does", async () => {
    await signInBasia();
    await prisma.session.updateMany({
      where: { userId: basia.id },
      data: { activeOrganizationId: null },
    });

    await expect(getTwoFactorStateQuery()).rejects.toMatchObject({
      name: "NoOrganizationError",
    });
  });
});
