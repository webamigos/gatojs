import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { settings } = vi.hoisted(() => ({
  settings: { auth: { password: { minLength: 14 } } },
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

function createAdmin(password: string) {
  return adminCreate({
    email: "root@example.com",
    password,
    yes: true,
    interactive: true,
    confirm: async () => true,
  });
}

describe("admin:create --password and auth.password.minLength 14", () => {
  it("refuses 13 characters and leaves no user and no organization", async () => {
    await expect(createAdmin("thirteen-char")).rejects.toThrow(
      "The password must have at least 14 characters",
    );

    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.organization.count()).toBe(0);
  });

  it("creates the admin and the organization with 14 characters", async () => {
    const result = await createAdmin("fourteen-chars");

    expect(result.createdUser).toBe(true);
    expect(await prisma.user.count()).toBe(1);
    expect(await prisma.organization.count()).toBe(1);
  });
});
