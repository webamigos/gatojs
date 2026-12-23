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
import { cleanUpAfterPasswordReset } from "@/shared/lib/auth/password-change-cleanup";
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
} from "@/test/integration/database-moment";
import {
  storeVerifications,
  verificationIdentifiers,
} from "@/test/integration/two-factor-rows";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const PASSWORD = "Password-123";
const NEW_PASSWORD = "New-password-456";
const BASIA = "basia@example.com";
const CELINA = "celina@example.com";

let basiaId: string;
let celinaId: string;

async function basiaSignedIn(): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  await browser.post("/sign-in/email", { email: BASIA, password: PASSWORD });
  expect(await browser.signedInEmail()).toBe(BASIA);
  return browser;
}

function changePassword(browser: AuthBrowser): Promise<Response> {
  return browser.post("/change-password", {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });
}

async function storeRowsOfBoth(): Promise<void> {
  await storeVerifications([
    { identifier: "2fa-basia-waiting", value: basiaId },
    { identifier: "change-email-basia", value: basiaId },
    { identifier: "not-a-2fa-row", value: basiaId },
    { identifier: "2fa-celina-waiting", value: celinaId },
  ]);
}

const LEFT_AFTER_CLEAN_UP = [
  "2fa-celina-waiting",
  "change-email-basia",
  "not-a-2fa-row",
];

beforeEach(async () => {
  clearDatabaseMoment();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mailCapture.clear();
  await resetDatabase();
  basiaId = (
    await createPasswordUser({
      email: BASIA,
      password: PASSWORD,
      factor: "none",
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
  clearDatabaseMoment();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a password change", () => {
  it("ends a session opened with the old password while the new one was being stored", async () => {
    const browser = await basiaSignedIn();
    let intruderId = "";
    let celinaSessionId = "";
    atDatabaseMoment(NEW_SESSION_STORED, async () => {
      intruderId = (
        await createSession({ userId: basiaId, activeOrganizationId: null })
      ).id;
      celinaSessionId = (
        await createSession({ userId: celinaId, activeOrganizationId: null })
      ).id;
    });

    const response = await changePassword(browser);

    expect(response.status).toBe(200);
    expect(intruderId).not.toBe("");
    expect(await prisma.session.count({ where: { id: intruderId } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: basiaId } })).toBe(1);
    expect(await browser.signedInEmail()).toBe(BASIA);
    expect(await prisma.session.count({ where: { id: celinaSessionId } })).toBe(
      1,
    );
  });

  it("ends only the user's waiting sign-ins, not the user's other verifications", async () => {
    const browser = await basiaSignedIn();
    await storeRowsOfBoth();

    expect((await changePassword(browser)).status).toBe(200);

    expect(await verificationIdentifiers()).toEqual(LEFT_AFTER_CLEAN_UP);
  });
});

describe("the clean-up after a password reset", () => {
  beforeEach(async () => {
    await storeRowsOfBoth();
    await createSession({ userId: basiaId, activeOrganizationId: null });
    await createSession({ userId: celinaId, activeOrganizationId: null });
  });

  async function expectOnlyCelinaSignedIn(): Promise<void> {
    expect(await prisma.session.findMany({ select: { userId: true } })).toEqual(
      [{ userId: celinaId }],
    );
  }

  it("ends the user's sessions and waiting sign-ins only", async () => {
    await cleanUpAfterPasswordReset({ settingOn: true, userId: basiaId });

    expect(await verificationIdentifiers()).toEqual(LEFT_AFTER_CLEAN_UP);
    await expectOnlyCelinaSignedIn();
  });

  it("with the setting off ends the sessions and leaves the rows of the project's own plugin", async () => {
    await cleanUpAfterPasswordReset({ settingOn: false, userId: basiaId });

    expect(await verificationIdentifiers()).toEqual([
      "2fa-basia-waiting",
      "2fa-celina-waiting",
      "change-email-basia",
      "not-a-2fa-row",
    ]);
    await expectOnlyCelinaSignedIn();
  });
});
