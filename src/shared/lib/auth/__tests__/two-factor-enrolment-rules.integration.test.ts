import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings, stubProfile } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  stubProfile: {
    id: "stub-basia",
    email: "basia@example.com",
    name: "Basia",
    emailVerified: true,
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
  authPlugins: [
    (
      await import("@/test/integration/stub-social-provider")
    ).stubSocialProvider({ id: "stub", profile: stubProfile }),
  ],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { resetDatabase } from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";
import {
  createPasswordUser,
  storeKnownSecret,
  type FactorState,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const PASSWORD = "Password-123";
const CODE_AT_NOW = "559145";

let browser: AuthBrowser;

async function signInBasia(input: {
  factor: Exclude<FactorState, "on">;
  emailVerified: boolean;
}): Promise<{ id: string; passwordAccountId: string }> {
  const basia = await createPasswordUser({
    email: BASIA,
    password: PASSWORD,
    ...input,
  });
  await browser.post("/sign-in/email", { email: BASIA, password: PASSWORD });
  expect(await browser.signedInEmail()).toBe(BASIA);
  return basia;
}

function enable(): Promise<Response> {
  return browser.post("/two-factor/enable", { password: PASSWORD });
}

function sendFirstCode(): Promise<Response> {
  return browser.post("/two-factor/verify-totp", { code: CODE_AT_NOW });
}

async function answer(
  response: Response,
): Promise<{ status: number; code: string | undefined }> {
  const body = (await response.json()) as { code?: string };
  return { status: response.status, code: body.code };
}

async function setEmailVerified(
  userId: string,
  emailVerified: boolean,
): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { emailVerified } });
}

async function linkStub(userId: string, password: string | null = null) {
  await prisma.account.create({
    data: { userId, providerId: "stub", accountId: "stub-basia", password },
  });
}

async function factorOf(userId: string) {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactor: { select: { verified: true } },
    },
  });
}

function reservedCodes(): Promise<number> {
  return prisma.verification.count({
    where: { identifier: { startsWith: "two-factor-code:" } },
  });
}

async function failUserReads(): Promise<void> {
  const failure = new Error("database down");
  const { internalAdapter } = await auth.$context;
  vi.spyOn(internalAdapter, "findUserById").mockRejectedValue(failure);
  vi.spyOn(prisma.user, "findUnique").mockRejectedValue(failure);
  vi.spyOn(prisma.user, "findUniqueOrThrow").mockRejectedValue(failure);
  vi.spyOn(prisma.user, "findFirst").mockRejectedValue(failure);
  vi.spyOn(prisma.user, "findFirstOrThrow").mockRejectedValue(failure);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await resetDatabase();
  browser = openAuthBrowser(auth.handler);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("turning the factor on", () => {
  it("works with a password, a proven email and the first code", async () => {
    const basia = await signInBasia({ factor: "none", emailVerified: true });
    expect((await enable()).status).toBe(200);
    await storeKnownSecret(basia.id);

    expect((await sendFirstCode()).status).toBe(200);

    expect(await factorOf(basia.id)).toEqual({
      twoFactorEnabled: true,
      twoFactor: { verified: true },
    });
    expect(await browser.signedInEmail()).toBe(BASIA);
  });
});

describe("an email nobody has proven", () => {
  it("cannot start an enrolment, and can as soon as it is proven", async () => {
    const basia = await signInBasia({ factor: "none", emailVerified: false });

    expect(await answer(await enable())).toEqual({
      status: 403,
      code: "TWO_FACTOR_EMAIL_NOT_VERIFIED",
    });
    expect(await prisma.twoFactor.count()).toBe(0);

    await setEmailVerified(basia.id, true);
    expect((await enable()).status).toBe(200);
    expect(await prisma.twoFactor.count()).toBe(1);
  });

  it("cannot start an enrolment even when the session still says it is proven", async () => {
    const basia = await signInBasia({ factor: "none", emailVerified: true });
    await setEmailVerified(basia.id, false);

    expect(await answer(await enable())).toEqual({
      status: 403,
      code: "TWO_FACTOR_EMAIL_NOT_VERIFIED",
    });
    expect(await prisma.twoFactor.count()).toBe(0);
  });

  it("cannot confirm an enrolment, and the refused code is not used up", async () => {
    const basia = await signInBasia({
      factor: "unconfirmed",
      emailVerified: false,
    });

    expect(await answer(await sendFirstCode())).toEqual({
      status: 403,
      code: "TWO_FACTOR_EMAIL_NOT_VERIFIED",
    });
    expect(await factorOf(basia.id)).toEqual({
      twoFactorEnabled: false,
      twoFactor: { verified: false },
    });
    expect(await reservedCodes()).toBe(0);

    await setEmailVerified(basia.id, true);
    expect((await sendFirstCode()).status).toBe(200);
    expect((await factorOf(basia.id)).twoFactorEnabled).toBe(true);
  });

  it("cannot confirm an enrolment even when the session still says it is proven", async () => {
    const basia = await signInBasia({
      factor: "unconfirmed",
      emailVerified: true,
    });
    await setEmailVerified(basia.id, false);

    expect(await answer(await sendFirstCode())).toEqual({
      status: 403,
      code: "TWO_FACTOR_EMAIL_NOT_VERIFIED",
    });
    expect((await factorOf(basia.id)).twoFactorEnabled).toBe(false);
  });

  it("does not stop a sign-in of a user who already has the factor", async () => {
    await createPasswordUser({
      email: ANNA,
      password: PASSWORD,
      factor: "on",
      emailVerified: false,
    });
    await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });

    expect((await sendFirstCode()).status).toBe(200);
    expect(await browser.signedInEmail()).toBe(ANNA);
  });
});

describe("a user without a password cannot confirm an enrolment", () => {
  beforeEach(async () => {
    await createPasswordUser({
      email: ANNA,
      password: PASSWORD,
      factor: "none",
    });
  });

  async function expectRefusalAndSocialSignIn(userId: string): Promise<void> {
    expect(await answer(await sendFirstCode())).toEqual({
      status: 403,
      code: "TWO_FACTOR_PASSWORD_MISSING",
    });
    expect(await factorOf(userId)).toEqual({
      twoFactorEnabled: false,
      twoFactor: { verified: false },
    });
    const before = await prisma.session.count({ where: { userId } });
    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });
    expect(callback?.headers.get("location")).not.toContain("error=");
    expect(await prisma.session.count({ where: { userId } })).toBe(before + 1);
  }

  it("after removing it between the start and the first code", async () => {
    const basia = await signInBasia({ factor: "none", emailVerified: true });
    await linkStub(basia.id);
    expect((await enable()).status).toBe(200);
    await storeKnownSecret(basia.id);
    const unlinked = await browser.post("/unlink-account", {
      accountId: basia.passwordAccountId,
    });
    expect(unlinked.status).toBe(200);

    await expectRefusalAndSocialSignIn(basia.id);
  });

  it("with a password account that holds no password", async () => {
    const basia = await signInBasia({
      factor: "unconfirmed",
      emailVerified: true,
    });
    await linkStub(basia.id);
    await prisma.account.update({
      where: { id: basia.passwordAccountId },
      data: { password: null },
    });

    await expectRefusalAndSocialSignIn(basia.id);
  });

  it("with a password stored only on an account of another provider", async () => {
    const basia = await signInBasia({
      factor: "unconfirmed",
      emailVerified: true,
    });
    await linkStub(basia.id, "not-a-sign-in-password");
    await prisma.account.delete({ where: { id: basia.passwordAccountId } });

    await expectRefusalAndSocialSignIn(basia.id);
  });
});

describe("the database fails during the checks", () => {
  it("the password cannot be read: 500 and the factor stays off", async () => {
    const basia = await signInBasia({
      factor: "unconfirmed",
      emailVerified: true,
    });
    let status: number;
    await prisma.$executeRawUnsafe(
      "ALTER TABLE accounts RENAME TO accounts_unreadable",
    );
    try {
      status = (await sendFirstCode()).status;
    } finally {
      await prisma.$executeRawUnsafe(
        "ALTER TABLE accounts_unreadable RENAME TO accounts",
      );
    }

    expect(status).toBe(500);
    expect(await factorOf(basia.id)).toEqual({
      twoFactorEnabled: false,
      twoFactor: { verified: false },
    });
  });

  it("the user cannot be read at the first code: 500 and the factor stays off", async () => {
    const basia = await signInBasia({
      factor: "unconfirmed",
      emailVerified: true,
    });
    await failUserReads();

    const { status } = await sendFirstCode();

    vi.restoreAllMocks();
    expect(status).toBe(500);
    expect((await factorOf(basia.id)).twoFactorEnabled).toBe(false);
  });

  it("the user cannot be read at the start: 500 and no enrolment", async () => {
    await signInBasia({ factor: "none", emailVerified: true });
    await failUserReads();

    const { status } = await enable();

    vi.restoreAllMocks();
    expect(status).toBe(500);
    expect(await prisma.twoFactor.count()).toBe(0);
  });
});
