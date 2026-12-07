import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { requestState, intlState } = vi.hoisted(() => ({
  requestState: { headers: new Headers() },
  intlState: {
    locale: "en" as "pl" | "en",
    failTranslations: false,
    translationCalls: 0,
  },
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => requestState.headers),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(intlState);
});
vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { acceptInvitationCommand } from "../commands/accept-invitation-command";

const ONE_HOUR_MS = 60 * 60 * 1000;

let world: {
  orgA: { id: string };
  validInvitation: { id: string };
  expiredInvitation: { id: string };
  otherEmailInvitation: { id: string };
  inviteeHeaders: Headers;
};

async function headersFor(sessionId: string): Promise<Headers> {
  const session = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { token: true },
  });
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    session.token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

beforeEach(async () => {
  await resetDatabase();
  intlState.locale = "en";
  const inviter = await createUser({ email: "inviter@a.example" });
  const invitee = await createUser({ email: "invitee@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: inviter.id, role: "owner" }],
  });
  const validInvitation = await createInvitation({
    organizationId: orgA.id,
    inviterId: inviter.id,
    email: "invitee@example.com",
    expiresAt: new Date(Date.now() + ONE_HOUR_MS),
  });
  const expiredInvitation = await createInvitation({
    organizationId: orgA.id,
    inviterId: inviter.id,
    email: "invitee@example.com",
    expiresAt: new Date(Date.now() - ONE_HOUR_MS),
  });
  const otherEmailInvitation = await createInvitation({
    organizationId: orgA.id,
    inviterId: inviter.id,
    email: "someone-else@example.com",
    expiresAt: new Date(Date.now() + ONE_HOUR_MS),
  });
  const session = await createSession({
    userId: invitee.id,
    activeOrganizationId: null,
  });
  world = {
    orgA,
    validInvitation,
    expiredInvitation,
    otherEmailInvitation,
    inviteeHeaders: await headersFor(session.id),
  };
  requestState.headers = world.inviteeHeaders;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("acceptInvitationCommand on real better-auth", () => {
  it("an expired invitation gets the invalid invitation code and creates no membership", async () => {
    const result = await acceptInvitationCommand({
      invitationId: world.expiredInvitation.id,
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.invitation-invalid",
      error: "Invalid invitation",
    });
    expect(
      await prisma.member.count({ where: { organizationId: world.orgA.id } }),
    ).toBe(1);
  });

  it("an invitation addressed to another email gets the invalid invitation code and creates no membership", async () => {
    const result = await acceptInvitationCommand({
      invitationId: world.otherEmailInvitation.id,
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.invitation-invalid",
      error: "Invalid invitation",
    });
    expect(
      await prisma.member.count({ where: { organizationId: world.orgA.id } }),
    ).toBe(1);
  });

  it("an unknown id gets the invalid invitation code in Polish when the locale is pl", async () => {
    intlState.locale = "pl";

    const result = await acceptInvitationCommand({
      invitationId: "does-not-exist",
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.invitation-invalid",
      error: "Nieprawidłowe zaproszenie",
    });
  });

  it("a valid invitation is accepted and returns the organization", async () => {
    const result = await acceptInvitationCommand({
      invitationId: world.validInvitation.id,
    });

    expect(result).toEqual({
      success: true,
      data: { organizationId: world.orgA.id },
    });
  });

  it("a request without a session gets the sign-in code", async () => {
    requestState.headers = new Headers();

    const result = await acceptInvitationCommand({
      invitationId: world.validInvitation.id,
    });

    expect(result).toEqual({
      success: false,
      code: "organizations.sign-in-required",
      error: "Sign in to accept the invitation",
    });
  });
});
