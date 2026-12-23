import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { magicLink: true } },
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

describe("HTTP password endpoints with magic link on and passwords left on", () => {
  it("POST /sign-in/email with a wrong password answers 401 INVALID_EMAIL_OR_PASSWORD", async () => {
    const response = await call("POST", "/sign-in/email", {
      email: "known@example.com",
      password: "Wrong-password-1",
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "INVALID_EMAIL_OR_PASSWORD",
    });
  });

  it("POST /sign-in/email with the right password signs in", async () => {
    const response = await call("POST", "/sign-in/email", {
      email: "known@example.com",
      password: "Password-123",
    });

    expect(response.status).toBe(200);
    expect(await prisma.session.count({ where: { userId: knownId } })).toBe(1);
  });

  it("POST /change-password by a signed-in user changes the stored password", async () => {
    const response = await call(
      "POST",
      "/change-password",
      { currentPassword: "Password-123", newPassword: "Password-456" },
      await knownCookie(),
    );

    expect(response.status).toBe(200);
    const account = await prisma.account.findFirstOrThrow({
      where: { userId: knownId, providerId: "credential" },
      select: { password: true },
    });
    expect(account.password).not.toBe(storedHash);
  });

  it("POST /verify-password by a signed-in user confirms the right password", async () => {
    const response = await call(
      "POST",
      "/verify-password",
      { password: "Password-123" },
      await knownCookie(),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: true });
  });

  it("POST /verify-password by a signed-in user answers 400 INVALID_PASSWORD for a wrong password", async () => {
    const response = await call(
      "POST",
      "/verify-password",
      { password: "Wrong-password-1" },
      await knownCookie(),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_PASSWORD" });
  });
});
