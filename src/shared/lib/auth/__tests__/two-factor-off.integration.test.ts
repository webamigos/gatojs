import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => ({ settings: {} }));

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

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";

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

let basiaId: string;
let cookie: string;

beforeEach(async () => {
  await resetDatabase();
  basiaId = await createPerson("basia@example.com", PASSWORD);
  cookie = await signedInCookie("basia@example.com", PASSWORD);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("two-factor without auth.twoFactor", () => {
  it.each([
    "/two-factor/enable",
    "/two-factor/disable",
    "/two-factor/verify-totp",
    "/two-factor/verify-backup-code",
    "/two-factor/generate-backup-codes",
    "/two-factor/get-totp-uri",
    "/two-factor/send-otp",
    "/two-factor/verify-otp",
  ])("POST %s by a signed-in user answers 404", async (path) => {
    const response = await post(
      path,
      { password: PASSWORD, code: "287082" },
      cookie,
    );

    expect(response.status).toBe(404);
  });

  it("signs in with the password alone and hides a factor left in the database", async () => {
    await prisma.user.update({
      where: { id: basiaId },
      data: { twoFactorEnabled: true },
    });
    await prisma.session.deleteMany();

    const signIn = await post("/sign-in/email", {
      email: "basia@example.com",
      password: PASSWORD,
    });
    const signInBody = await signIn.clone().json();

    expect(signIn.status).toBe(200);
    expect(signInBody).not.toHaveProperty("twoFactorRedirect");
    expect(signInBody.user.email).toBe("basia@example.com");
    expect(signInBody.user).not.toHaveProperty("twoFactorEnabled");
    expect(await prisma.session.count({ where: { userId: basiaId } })).toBe(1);

    const current = await auth.handler(
      new Request(`${ORIGIN}/api/auth/get-session`, {
        headers: { cookie: cookiesOf(signIn) },
      }),
    );
    const currentBody = await current.json();

    expect(currentBody.user.email).toBe("basia@example.com");
    expect(currentBody.user).not.toHaveProperty("twoFactorEnabled");
  });
});
