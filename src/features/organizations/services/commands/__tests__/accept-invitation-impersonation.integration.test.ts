import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { currentHeaders } = vi.hoisted(() => ({
  currentHeaders: { value: new Headers() },
}));

vi.mock("@/server-registry.generated", async () => ({
  signupFieldDefinitions: [],
  signupHandlers: [],
  gatoConfig: {},
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  moduleCommandHooks: [],
  moduleEvents: [],
  auditSinks: [],
  moduleSubscribers: [],
}));
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => currentHeaders.value),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { prisma } from "@/shared/lib/prisma";
import { acceptInvitationCommand } from "../accept-invitation-command";
import {
  createInvitation,
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let world: {
  superadminId: string;
  inviteeId: string;
  organizationId: string;
  invitationId: string;
};

async function cookieFor(token: string): Promise<string> {
  const signed = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return signed.split(";")[0] ?? "";
}

async function sessionHeaders(impersonatedBy: string | null): Promise<Headers> {
  const token = `token-accept-${impersonatedBy ?? "own"}`;
  await prisma.session.create({
    data: {
      userId: world.inviteeId,
      token,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      impersonatedBy,
    },
  });
  return new Headers({ cookie: await cookieFor(token) });
}

beforeEach(async () => {
  await resetDatabase();
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const owner = await createUser({ email: "owner@a.example" });
  const invitee = await createUser({ email: "invitee@a.example" });
  const organization = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: owner.id, role: "owner" }],
  });
  const invitation = await createInvitation({
    organizationId: organization.id,
    inviterId: owner.id,
    email: "invitee@a.example",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  world = {
    superadminId: superadmin.id,
    inviteeId: invitee.id,
    organizationId: organization.id,
    invitationId: invitation.id,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("acceptInvitationCommand while impersonating", () => {
  it("is refused and the invitation stays pending with no membership", async () => {
    currentHeaders.value = await sessionHeaders(world.superadminId);

    const result = await acceptInvitationCommand({
      invitationId: world.invitationId,
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.invitation-invalid",
      error: "Invalid invitation",
    });
    expect(
      await prisma.invitation.findUniqueOrThrow({
        where: { id: world.invitationId },
        select: { status: true },
      }),
    ).toEqual({ status: "pending" });
    expect(
      await prisma.member.count({ where: { userId: world.inviteeId } }),
    ).toBe(0);
  });

  it("accepts the same invitation from the user's own session", async () => {
    currentHeaders.value = await sessionHeaders(null);

    const result = await acceptInvitationCommand({
      invitationId: world.invitationId,
    });

    expect(result).toEqual({
      success: true,
      data: { organizationId: world.organizationId },
    });
    expect(
      await prisma.member.count({ where: { userId: world.inviteeId } }),
    ).toBe(1);
  });
});
