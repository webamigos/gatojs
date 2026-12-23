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
    id: "stub-anna",
    email: "anna@example.com",
    name: "Anna",
    emailVerified: true,
  },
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
  authPlugins: [
    (
      await import("@/test/integration/stub-social-provider")
    ).stubSocialProvider({ id: "stub", profile: stubProfile }),
  ],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  atDatabaseMoment,
  clearDatabaseMoment,
  NEW_SESSION_STORED,
} from "@/test/integration/database-moment";
import { signInThroughStub } from "@/test/integration/stub-social-provider";
import { createPasswordUser } from "@/test/integration/two-factor-user";

const ANNA = "anna@example.com";
const PASSWORD = "Password-123";

let annaId: string;

async function signInWithProvider(): Promise<string | null> {
  const { callback } = await signInThroughStub(auth.handler, {
    provider: "stub",
  });
  const location = callback?.headers.get("location") ?? "";
  return new URL(location, "http://localhost:3000").searchParams.get("error");
}

function sessionsOfAnna(): Promise<number> {
  return prisma.session.count({ where: { userId: annaId } });
}

async function turnFactorOn(): Promise<void> {
  await prisma.user.update({
    where: { id: annaId },
    data: { twoFactorEnabled: true },
  });
}

async function createSessionInCode(): Promise<{ id: string }> {
  const { internalAdapter } = await auth.$context;
  return internalAdapter.createSession(annaId);
}

beforeEach(async () => {
  clearDatabaseMoment();
  mailCapture.clear();
  await resetDatabase();
  annaId = (
    await createPasswordUser({
      email: ANNA,
      password: PASSWORD,
      factor: "none",
    })
  ).id;
});

afterEach(() => {
  clearDatabaseMoment();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a sign-in with an account that was linked before the factor was turned on", () => {
  it("is refused before any session row is written", async () => {
    expect(await signInWithProvider()).toBeNull();
    expect(await sessionsOfAnna()).toBe(1);
    await prisma.session.deleteMany();
    await turnFactorOn();
    const written = vi.fn(async () => undefined);
    atDatabaseMoment(NEW_SESSION_STORED, written);

    expect(await signInWithProvider()).toBe("SECOND_FACTOR_REQUIRED");

    expect(written).not.toHaveBeenCalled();
    expect(await sessionsOfAnna()).toBe(0);
  });
});

describe("a session created by project code outside a request", () => {
  it("is stored for a user without the factor", async () => {
    const { id } = await createSessionInCode();

    expect(
      await prisma.session.findMany({ select: { id: true, userId: true } }),
    ).toEqual([{ id, userId: annaId }]);
  });

  it("is refused for a user with the factor on", async () => {
    await turnFactorOn();

    await expect(createSessionInCode()).rejects.toMatchObject({
      statusCode: 403,
      body: { code: "SECOND_FACTOR_REQUIRED" },
    });

    expect(await sessionsOfAnna()).toBe(0);
  });
});
