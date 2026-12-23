import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings, stubProfile } = vi.hoisted(() => ({
  settings: {},
  stubProfile: {
    id: "stub-anna",
    email: "anna@example.com",
    name: "Anna",
    emailVerified: true,
  },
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
  authPlugins: [
    (
      await import("@/test/integration/stub-social-provider")
    ).stubSocialProvider({ id: "stub", profile: stubProfile }),
  ],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";
import { signInThroughStub } from "@/test/integration/stub-social-provider";

beforeEach(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a social sign-in with the two-factor setting off", () => {
  it("links the account of a user whose factor was on before", async () => {
    const { id } = await createUser({ email: "anna@example.com" });
    await prisma.user.update({
      where: { id },
      data: { twoFactorEnabled: true },
    });

    const { callback } = await signInThroughStub(auth.handler, {
      provider: "stub",
    });

    expect(callback?.headers.get("location")).toBe("/dashboard");
    expect(
      await prisma.account.findMany({
        where: { userId: id },
        select: { providerId: true, accountId: true },
      }),
    ).toEqual([{ providerId: "stub", accountId: "stub-anna" }]);
    expect(await prisma.session.count({ where: { userId: id } })).toBe(1);
  });
});
