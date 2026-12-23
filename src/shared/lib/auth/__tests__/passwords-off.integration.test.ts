import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { magicLink: true, password: { enabled: false } } },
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
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

let knownId: string;
let storedHash: string;

function call(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
  cookie = "NEXT_LOCALE=en",
): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method,
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
}

async function knownCookie(): Promise<string> {
  const session = await createSession({
    userId: knownId,
    activeOrganizationId: null,
  });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

beforeEach(async () => {
  mailCapture.clear();
  await resetDatabase();
  const known = await createUser({ email: "known@example.com" });
  knownId = known.id;
  storedHash = await hashPassword("Password-123");
  await prisma.account.create({
    data: {
      userId: known.id,
      accountId: known.id,
      providerId: "credential",
      password: storedHash,
    },
  });
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

async function expectRefused(response: Response): Promise<void> {
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    code: "PASSWORD_SIGN_IN_DISABLED",
    message: "Password sign-in is turned off",
  });
}

async function knownPassword(): Promise<string | null> {
  const account = await prisma.account.findFirstOrThrow({
    where: { userId: knownId, providerId: "credential" },
    select: { password: true },
  });
  return account.password;
}

async function insertResetToken(token: string): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier: `reset-password:${token}`,
      value: knownId,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });
}

describe("HTTP password endpoints with passwords turned off", () => {
  it("POST /sign-in/email with the right password is refused and opens no session", async () => {
    await expectRefused(
      await call("POST", "/sign-in/email", {
        email: "known@example.com",
        password: "Password-123",
      }),
    );
    expect(await prisma.session.count()).toBe(0);
  });

  it("POST /sign-up/email is refused and creates no user", async () => {
    await expectRefused(
      await call("POST", "/sign-up/email", {
        name: "Eve",
        email: "eve@example.com",
        password: "Password-123",
      }),
    );
    expect(
      await prisma.user.count({ where: { email: "eve@example.com" } }),
    ).toBe(0);
  });

  it("POST /request-password-reset is refused, stores no token and sends no mail", async () => {
    await expectRefused(
      await call("POST", "/request-password-reset", {
        email: "known@example.com",
        redirectTo: "/reset-password",
      }),
    );
    expect(await prisma.verification.count()).toBe(0);
    expect(mailCapture.sent).toEqual([]);
  });

  it("POST /reset-password with a live token is refused and keeps the stored password", async () => {
    await insertResetToken("live-token");

    await expectRefused(
      await call("POST", "/reset-password", {
        token: "live-token",
        newPassword: "Password-456",
      }),
    );
    expect(await knownPassword()).toBe(storedHash);
  });

  it("POST /change-password by a signed-in user is refused and keeps the stored password", async () => {
    await expectRefused(
      await call(
        "POST",
        "/change-password",
        { currentPassword: "Password-123", newPassword: "Password-456" },
        await knownCookie(),
      ),
    );
    expect(await knownPassword()).toBe(storedHash);
  });

  it.each([
    ["the right password", "Password-123"],
    ["a wrong password", "Wrong-password-1"],
  ])(
    "POST /verify-password by a signed-in user with %s gets the same refusal",
    async (_label, password) => {
      await expectRefused(
        await call(
          "POST",
          "/verify-password",
          { password },
          await knownCookie(),
        ),
      );
    },
  );

  it("POST /send-verification-email is refused and sends no mail", async () => {
    await expectRefused(
      await call("POST", "/send-verification-email", {
        email: "known@example.com",
      }),
    );
    expect(mailCapture.sent).toEqual([]);
  });

  it("GET /reset-password/<token> is refused for an unknown token", async () => {
    await expectRefused(await call("GET", "/reset-password/abc"));
  });

  it("GET /reset-password/<token> is refused for a live token with a callback", async () => {
    await insertResetToken("live-token");

    await expectRefused(
      await call(
        "GET",
        "/reset-password/live-token?callbackURL=%2Fset-password",
      ),
    );
  });
});

describe("other endpoints with passwords turned off", () => {
  it("POST /sign-in/magic-link answers 200 { status: true }", async () => {
    const response = await call("POST", "/sign-in/magic-link", {
      email: "known@example.com",
      callbackURL: "/dashboard",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
    await vi.waitFor(
      () =>
        expect(mailCapture.sent.map((entry) => entry.templateId)).toEqual([
          "auth.magic-link",
        ]),
      { timeout: 4000 },
    );
  });

  it("POST /sign-out ends the session", async () => {
    const cookie = await knownCookie();

    const response = await call("POST", "/sign-out", {}, cookie);

    expect(response.status).toBe(200);
    expect(await prisma.session.count()).toBe(0);
  });
});
