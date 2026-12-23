import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
  process.env.MULTI_ORG = "true";
  return { settings: { auth: { twoFactor: true } } };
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
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sign-up with auth.twoFactor on", () => {
  it("ignores twoFactorEnabled in the body", async () => {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth/sign-up/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          name: "Nowa",
          email: "nowa@example.com",
          password: "Password-123",
          twoFactorEnabled: true,
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(
      await prisma.user.findMany({
        select: { email: true, twoFactorEnabled: true },
      }),
    ).toEqual([{ email: "nowa@example.com", twoFactorEnabled: false }]);
    expect(await prisma.twoFactor.count()).toBe(0);
  });
});
