import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { password: { minLength: 32 } } },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: settings,
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
  moduleSetups: [],
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import { adminCreate } from "../admin-create";

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

function createAdmin(password?: string) {
  return adminCreate({
    email: "root@example.com",
    password,
    yes: true,
    interactive: true,
    confirm: async () => true,
  });
}

function signIn(password: string): Promise<Response> {
  return auth.handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({ email: "root@example.com", password }),
    }),
  );
}

describe("admin:create without --password and auth.password.minLength 32", () => {
  it("generates a password of exactly 32 characters", async () => {
    const result = await createAdmin();

    expect(result.createdUser).toBe(true);
    expect(result.generatedPassword).toHaveLength(32);
  });

  it("lets the admin sign in with the generated password", async () => {
    const result = await createAdmin();

    const response = await signIn(result.generatedPassword ?? "");

    expect(response.status).toBe(200);
  });

  it("keeps a given password as it is and generates nothing", async () => {
    const result = await createAdmin("a-given-password-of-32-chars-ok!");

    expect(result.generatedPassword).toBeNull();
    expect((await signIn("a-given-password-of-32-chars-ok!")).status).toBe(200);
  });
});
