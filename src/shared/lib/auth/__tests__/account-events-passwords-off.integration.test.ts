import { hashPassword } from "better-auth/crypto";
import { serializeSignedCookie } from "better-call";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";

const { received, settings } = vi.hoisted(() => ({
  received: [] as AnyDomainEvent[],
  settings: { auth: { magicLink: true, password: { enabled: false } } },
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const run = (event: AnyDomainEvent) => {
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
          "account.profile-updated": { id: "probe.profile-updated", run },
          "account.password-changed": { id: "probe.password-changed", run },
        },
      },
    ],
  };
});

import { auth } from "@/shared/lib/auth";
import { createPasswordResetUrl } from "@/shared/lib/auth/password-reset-url";
import { prisma } from "@/shared/lib/prisma";
import {
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";

const ORIGIN = "http://localhost:3000";
const OLD_PASSWORD = "old-pass-1";
const NEW_PASSWORD = "new-pass-123";

let userId: string;
let cookie: string;

function post(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(async () => {
  await resetDatabase();
  received.length = 0;
  ({ id: userId } = await createUser({ email: "ann@a.example" }));
  await prisma.account.create({
    data: {
      userId,
      accountId: userId,
      providerId: "credential",
      password: await hashPassword(OLD_PASSWORD),
    },
  });
  const session = await createSession({ userId, activeOrganizationId: null });
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  cookie = signed.split(";")[0] ?? "";
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("account events with passwords turned off", () => {
  it("a refused password change emits nothing", async () => {
    const response = await post("/change-password", {
      currentPassword: OLD_PASSWORD,
      newPassword: NEW_PASSWORD,
      revokeOtherSessions: true,
    });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      code: "PASSWORD_SIGN_IN_DISABLED",
    });
    expect(received).toEqual([]);
  });

  it("a refused reset with a valid token emits nothing", async () => {
    const url = await createPasswordResetUrl(userId);
    const token = /\/reset-password\/([^?]+)\?/.exec(url)?.[1] ?? "";

    const response = await post("/reset-password", {
      newPassword: NEW_PASSWORD,
      token,
    });

    expect(response.status).toBe(403);
    expect(received).toEqual([]);
  });

  it("a rename still emits account.profile-updated", async () => {
    const result = await auth.api.updateUser({
      body: { name: "Anna" },
      headers: new Headers({ cookie }),
    });

    expect(result).toEqual({ status: true });
    expect(received).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "account.profile-updated",
        scope: "user",
        organizationId: null,
        actorUserId: userId,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId, fields: ["name"] },
      },
    ]);
  });
});
