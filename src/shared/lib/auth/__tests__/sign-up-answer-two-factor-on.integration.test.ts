import { afterAll, describe, vi } from "vitest";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

const { settings, received } = vi.hoisted(() => {
  process.env.AUTH_PUBLIC_SIGNUP = "true";
  process.env.MULTI_ORG = "true";
  return {
    settings: { auth: { twoFactor: true } },
    received: [] as AnyDomainEvent[],
  };
});

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const run = async (event: AnyDomainEvent) => {
    received.push(event);
  };
  return {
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
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "auth.signed-up": { id: "probe.signed-up", run },
          "organizations.member-added": { id: "probe.member-added", run },
          "users.invitation-accepted": { id: "probe.accepted", run },
        },
      },
    ],
  };
});

import { prisma } from "@/shared/lib/prisma";
import { describeSignUpAnswer } from "./sign-up-answer-cases";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("sign-up with auth.twoFactor on", () => {
  describeSignUpAnswer({
    received,
    userKeys: [
      "name",
      "email",
      "emailVerified",
      "image",
      "createdAt",
      "updatedAt",
      "role",
      "banned",
      "banReason",
      "banExpires",
      "twoFactorEnabled",
      "id",
    ],
    fixedValues: {
      emailVerified: false,
      role: "user",
      banned: false,
      banReason: null,
      banExpires: null,
      twoFactorEnabled: false,
    },
  });
});
