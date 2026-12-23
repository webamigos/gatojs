import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings, project, sentCodes } = vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
  process.env.MULTI_ORG = "true";
  return {
    settings: { auth: { twoFactor: true, magicLink: true } },
    project: { hookSetsFlag: false },
    sentCodes: [] as string[],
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
    ).stubSocialProvider({
      id: "stub",
      profile: {
        id: "stub-account-1",
        email: "nowa@example.com",
        name: "Nowa",
        emailVerified: true,
      },
    }),
    (await import("better-auth/plugins")).emailOTP({
      sendVerificationOTP: async ({ otp }) => {
        sentCodes.push(otp);
      },
    }),
    {
      id: "project-user-hook",
      init: () => ({
        options: {
          databaseHooks: {
            user: {
              create: {
                before: async () =>
                  project.hookSetsFlag
                    ? { data: { twoFactorEnabled: true } }
                    : undefined,
              },
            },
          },
        },
      }),
    },
  ],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { withInviteSignup } from "@/shared/lib/auth/invite-signup-scope";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Password-123";

function post(
  path: string,
  body: Record<string, unknown>,
  cookie = "",
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
}

async function createPerson(email: string, password: string): Promise<string> {
  const { id } = await createUser({ email });
  await prisma.account.create({
    data: {
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await hashPassword(password),
    },
  });
  return id;
}

function cookiesOf(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function signedInCookie(
  email: string,
  password: string,
): Promise<string> {
  const response = await post("/sign-in/email", { email, password });
  expect(response.status).toBe(200);
  return cookiesOf(response);
}

const NEW_EMAIL = "nowa@example.com";

let adminId: string;
let adminCookie: string;

async function storedFlag(): Promise<boolean | null> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { email: NEW_EMAIL },
    select: { twoFactorEnabled: true },
  });
  return user.twoFactorEnabled;
}

beforeEach(async () => {
  project.hookSetsFlag = false;
  sentCodes.length = 0;
  mailCapture.clear();
  await resetDatabase();
  adminId = await createPerson("admin@example.com", PASSWORD);
  await prisma.user.update({
    where: { id: adminId },
    data: { role: "admin" },
  });
  adminCookie = await signedInCookie("admin@example.com", PASSWORD);
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("an admin creates a user with twoFactorEnabled in data", () => {
  it("over HTTP the user has no factor, keeps the other data and signs in with the password", async () => {
    const response = await post(
      "/admin/create-user",
      {
        email: NEW_EMAIL,
        name: "Nowa",
        password: PASSWORD,
        data: { twoFactorEnabled: true, emailVerified: true },
      },
      adminCookie,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: {
        email: NEW_EMAIL,
        name: "Nowa",
        emailVerified: true,
        twoFactorEnabled: false,
      },
    });
    expect(await storedFlag()).toBe(false);

    const signIn = await post("/sign-in/email", {
      email: NEW_EMAIL,
      password: PASSWORD,
    });
    expect(signIn.status).toBe(200);
    expect(await signIn.json()).not.toHaveProperty("twoFactorRedirect");
  });

  it("from the server without a session the user has no factor", async () => {
    await auth.api.createUser({
      body: {
        email: NEW_EMAIL,
        name: "Nowa",
        password: PASSWORD,
        data: { twoFactorEnabled: true },
      },
    });

    expect(await storedFlag()).toBe(false);
  });
});

describe("a project hook sets twoFactorEnabled on a new user", () => {
  beforeEach(() => {
    project.hookSetsFlag = true;
  });

  it("an admin creates the user without the flag", async () => {
    const response = await post(
      "/admin/create-user",
      { email: NEW_EMAIL, name: "Nowa", password: PASSWORD },
      adminCookie,
    );

    expect(response.status).toBe(200);
    expect(await storedFlag()).toBe(false);
  });

  it("sign-up with a password creates the user without the flag", async () => {
    const response = await post("/sign-up/email", {
      email: NEW_EMAIL,
      name: "Nowa",
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await storedFlag()).toBe(false);
  });

  it("an invited user is created verified and without the flag", async () => {
    const organization = await createOrganization({
      name: "Acme",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: adminId, role: "owner" }],
    });
    const invitation = await createInvitation({
      organizationId: organization.id,
      inviterId: adminId,
      email: NEW_EMAIL,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    await withInviteSignup(() =>
      auth.api.signUpEmail({
        body: {
          email: NEW_EMAIL,
          name: "Nowa",
          password: PASSWORD,
          invitationId: invitation.id,
        } as { email: string; name: string; password: string },
      }),
    );

    expect(
      await prisma.user.findUniqueOrThrow({
        where: { email: NEW_EMAIL },
        select: { emailVerified: true, twoFactorEnabled: true },
      }),
    ).toEqual({ emailVerified: true, twoFactorEnabled: false });
  });

  it("a social callback creates the user without the flag", async () => {
    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback?.status).toBe(302);
    expect(await storedFlag()).toBe(false);
  });

  it("a magic link creates the user without the flag", async () => {
    const requested = await post("/sign-in/magic-link", {
      email: NEW_EMAIL,
      callbackURL: "/settings",
    });
    expect(requested.status).toBe(200);
    await vi.waitFor(() => expect(mailCapture.sent).toHaveLength(1), {
      timeout: 4000,
    });
    const token = /token=([A-Za-z]{32})/.exec(
      JSON.stringify(mailCapture.sent),
    )?.[1];

    const opened = await auth.handler(
      new Request(`${ORIGIN}/api/auth/magic-link/verify?token=${token}`),
    );

    expect(opened.status).toBeLessThan(400);
    expect(await storedFlag()).toBe(false);
  });

  it("a code by email creates the user without the flag", async () => {
    const requested = await post("/email-otp/send-verification-otp", {
      email: NEW_EMAIL,
      type: "sign-in",
    });
    expect(requested.status).toBe(200);
    expect(sentCodes).toHaveLength(1);

    const response = await post("/sign-in/email-otp", {
      email: NEW_EMAIL,
      otp: sentCodes[0],
      name: "Nowa",
    });

    expect(response.status).toBe(200);
    expect(await storedFlag()).toBe(false);
  });
});
