import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { AUTH_SETTINGS, joins } = vi.hoisted(() => ({
  AUTH_SETTINGS: { auth: { emailVerification: "required" } },
  joins: [] as string[],
}));

vi.mock("@/gato.config", () => ({
  default: { ...AUTH_SETTINGS, security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "@/features/organizations/services/commands/member-commands",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/features/organizations/services/commands/member-commands")
      >();
    const { prisma } = await import("@/shared/lib/prisma");
    return {
      ...original,
      joinOrganizationCommand: async (
        input: Parameters<typeof original.joinOrganizationCommand>[0],
      ) => {
        joins.push(input.userId);
        await prisma.invitation.update({
          where: {
            id: input.invitationId,
            organizationId: input.organizationId,
          },
          data: { status: "canceled" },
        });
        return original.joinOrganizationCommand(input);
      },
    };
  },
);
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: AUTH_SETTINGS,
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { createInvitationLinkValue } from "@/shared/lib/auth/invitation-link";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

const ORIGIN = "http://localhost:3000";
const ANNA = "anna@example.com";
const PASSWORD = "password-123456";

function post(path: string, body: unknown): Promise<Response> {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(async () => {
  joins.length = 0;
  mailCapture.clear();
  await resetDatabase();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("a sign-up with required email verification and an invitation that is no longer pending", () => {
  it("answers INVITATION_INVALID and undoes the whole sign-up", async () => {
    const owner = await createUser({ email: "owner@example.com" });
    const organization = await createOrganization({
      name: "Org A",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId: owner.id, role: "owner" }],
    });
    const { id } = await createInvitation({
      organizationId: organization.id,
      inviterId: owner.id,
      email: ANNA,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    const response = await post("/sign-up/email", {
      name: "Anna",
      email: ANNA,
      password: PASSWORD,
      invitationId: createInvitationLinkValue({ id, email: ANNA }),
    });

    expect(joins).toHaveLength(1);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "INVITATION_INVALID" });
    expect(await prisma.user.findMany({ select: { email: true } })).toEqual([
      { email: "owner@example.com" },
    ]);
    expect(await prisma.account.count()).toBe(0);
    const signIn = await post("/sign-in/email", {
      email: ANNA,
      password: PASSWORD,
    });
    expect(signIn.status).toBe(401);
    expect(await prisma.session.count()).toBe(0);
  });
});
