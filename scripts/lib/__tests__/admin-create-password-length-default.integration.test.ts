import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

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

describe("admin:create without --password and the default minimum length", () => {
  it("generates a password of exactly 20 characters that signs in", async () => {
    const result = await adminCreate({
      email: "root@example.com",
      yes: true,
      interactive: true,
      confirm: async () => true,
    });

    expect(result.generatedPassword).toHaveLength(20);
    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          email: "root@example.com",
          password: result.generatedPassword,
        }),
      }),
    );
    expect(response.status).toBe(200);
  });
});
