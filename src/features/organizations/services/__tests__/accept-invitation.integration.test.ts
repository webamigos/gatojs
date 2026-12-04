import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

vi.mock("@/shared/lib/mailer", () => ({
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
  sendPasswordResetEmail: vi.fn(async () => undefined),
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import {
  createInvitation,
  createOrganization,
  createSession,
  createUser,
  readActiveOrganizationId,
  resetDatabase,
} from "@/test/integration/database";

const ONE_HOUR_MS = 60 * 60 * 1000;

let world: {
  inviter: { id: string };
  otherOwner: { id: string };
  invitee: { id: string };
  stranger: { id: string };
  orgA: { id: string };
  orgB: { id: string };
  invitationA: { id: string };
  invitationB: { id: string };
  inviteeSessionId: string;
  inviteeHeaders: Headers;
  strangerHeaders: Headers;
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

function membershipsOf(userId: string) {
  return prisma.member.findMany({
    where: { userId },
    select: { organizationId: true, role: true },
  });
}

function memberCountOf(organizationId: string) {
  return prisma.member.count({ where: { organizationId } });
}

beforeEach(async () => {
  await resetDatabase();
  const inviter = await createUser({ email: "inviter@a.example" });
  const otherOwner = await createUser({ email: "owner@b.example" });
  const invitee = await createUser({ email: "invitee@example.com" });
  const stranger = await createUser({ email: "stranger@example.com" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: inviter.id, role: "owner" }],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: otherOwner.id, role: "owner" }],
  });
  const invitationA = await createInvitation({
    organizationId: orgA.id,
    inviterId: inviter.id,
    email: "invitee@example.com",
    expiresAt: new Date(Date.now() + ONE_HOUR_MS),
  });
  const invitationB = await createInvitation({
    organizationId: orgB.id,
    inviterId: otherOwner.id,
    email: "invitee@example.com",
    expiresAt: new Date(Date.now() + ONE_HOUR_MS),
  });
  const inviteeSession = await createSession({
    userId: invitee.id,
    activeOrganizationId: null,
  });
  const strangerSession = await createSession({
    userId: stranger.id,
    activeOrganizationId: null,
  });
  world = {
    inviter,
    otherOwner,
    invitee,
    stranger,
    orgA,
    orgB,
    invitationA,
    invitationB,
    inviteeSessionId: inviteeSession.id,
    inviteeHeaders: await headersFor(inviteeSession.id),
    strangerHeaders: await headersFor(strangerSession.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("accepting an invitation on real better-auth", () => {
  it("makes the invitee a member of the invited organization only", async () => {
    await auth.api.acceptInvitation({
      headers: world.inviteeHeaders,
      body: { invitationId: world.invitationA.id },
    });

    expect(await membershipsOf(world.invitee.id)).toEqual([
      { organizationId: world.orgA.id, role: "member" },
    ]);
  });

  it("leaves the other organization and its pending invitation untouched", async () => {
    await auth.api.acceptInvitation({
      headers: world.inviteeHeaders,
      body: { invitationId: world.invitationA.id },
    });

    expect(await memberCountOf(world.orgB.id)).toBe(1);
    expect(await memberCountOf(world.orgA.id)).toBe(2);
    const invitationB = await prisma.invitation.findUniqueOrThrow({
      where: { id: world.invitationB.id },
    });
    expect(invitationB.status).toBe("pending");
    const invitationA = await prisma.invitation.findUniqueOrThrow({
      where: { id: world.invitationA.id },
    });
    expect(invitationA.status).toBe("accepted");
  });

  it("returns the organization id of the accepted invitation", async () => {
    const result = await auth.api.acceptInvitation({
      headers: world.inviteeHeaders,
      body: { invitationId: world.invitationA.id },
    });

    expect(result?.invitation.organizationId).toBe(world.orgA.id);
  });

  it("activates the accepted organization for the invitee session", async () => {
    await auth.api.acceptInvitation({
      headers: world.inviteeHeaders,
      body: { invitationId: world.invitationA.id },
    });
    await auth.api.setActiveOrganization({
      headers: world.inviteeHeaders,
      body: { organizationId: world.orgA.id },
    });

    expect(await readActiveOrganizationId(world.inviteeSessionId)).toBe(
      world.orgA.id,
    );
  });

  it("rejects a user with another e-mail address and creates no membership", async () => {
    await expect(
      auth.api.acceptInvitation({
        headers: world.strangerHeaders,
        body: { invitationId: world.invitationA.id },
      }),
    ).rejects.toThrow();

    expect(await membershipsOf(world.stranger.id)).toEqual([]);
    expect(await memberCountOf(world.orgA.id)).toBe(1);
    const invitationA = await prisma.invitation.findUniqueOrThrow({
      where: { id: world.invitationA.id },
    });
    expect(invitationA.status).toBe("pending");
  });

  it("rejects a second acceptance of the same invitation and keeps one membership", async () => {
    await auth.api.acceptInvitation({
      headers: world.inviteeHeaders,
      body: { invitationId: world.invitationA.id },
    });

    await expect(
      auth.api.acceptInvitation({
        headers: world.inviteeHeaders,
        body: { invitationId: world.invitationA.id },
      }),
    ).rejects.toThrow();

    expect(await membershipsOf(world.invitee.id)).toEqual([
      { organizationId: world.orgA.id, role: "member" },
    ]);
    expect(await memberCountOf(world.orgA.id)).toBe(2);
  });

  it("rejects an expired invitation and creates no membership", async () => {
    const expired = await createInvitation({
      organizationId: world.orgB.id,
      inviterId: world.otherOwner.id,
      email: "invitee@example.com",
      expiresAt: new Date(Date.now() - ONE_HOUR_MS),
    });
    await prisma.invitation.delete({ where: { id: world.invitationB.id } });

    await expect(
      auth.api.acceptInvitation({
        headers: world.inviteeHeaders,
        body: { invitationId: expired.id },
      }),
    ).rejects.toThrow();

    expect(await membershipsOf(world.invitee.id)).toEqual([]);
    expect(await memberCountOf(world.orgB.id)).toBe(1);
  });

  it("rejects an unknown invitation id and creates no membership", async () => {
    await expect(
      auth.api.acceptInvitation({
        headers: world.inviteeHeaders,
        body: { invitationId: "does-not-exist" },
      }),
    ).rejects.toThrow();

    expect(await membershipsOf(world.invitee.id)).toEqual([]);
  });

  it("rejects a request without a session", async () => {
    await expect(
      auth.api.acceptInvitation({
        headers: new Headers(),
        body: { invitationId: world.invitationA.id },
      }),
    ).rejects.toThrow();

    expect(await memberCountOf(world.orgA.id)).toBe(1);
  });
});
