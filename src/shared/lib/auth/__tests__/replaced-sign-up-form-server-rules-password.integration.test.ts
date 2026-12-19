import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
});

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  moduleSubscribers: [],
}));
import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
});

function signUp(password: string): Promise<Response> {
  return auth.handler(
    new Request("http://localhost:3000/api/auth/sign-up/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
      },
      body: JSON.stringify({
        name: "Ann",
        email: "ann@example.com",
        password,
      }),
    }),
  );
}

describe("sign-up posted by a replaced form", () => {
  it("refuses a 7-character password with PASSWORD_TOO_SHORT and creates no user", async () => {
    const response = await signUp("abcdefg");

    expect(response.status).toBe(400);
    expect(((await response.json()) as { code?: string }).code).toBe(
      "PASSWORD_TOO_SHORT",
    );
    expect(await prisma.user.count()).toBe(0);
  });
});
