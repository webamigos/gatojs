import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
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
  gatoConfig: {},
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";

const ORIGIN = "http://localhost:3000";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("magic link without auth.magicLink", () => {
  it("POST /api/auth/sign-in/magic-link answers 404", async () => {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth/sign-in/magic-link`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ email: "known@example.com" }),
      }),
    );

    expect(response.status).toBe(404);
  });

  it("GET /api/auth/magic-link/verify answers 404", async () => {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth/magic-link/verify?token=x`, {
        method: "GET",
      }),
    );

    expect(response.status).toBe(404);
  });
});
